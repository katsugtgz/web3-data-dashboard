import { createHash } from 'node:crypto';
import { describe, expect, test } from 'bun:test';
import { audit, type Read } from './audit';
import { duplicateFeedCandidates } from './feed-duplicates';
import { repairPlan } from './repair-plan';
import { publicDropItems } from '../shared/publicDrops';
import type { FeedItem } from '../shared/types';
import rows from '../shared/test-fixtures/feed-duplicate-candidates-2027-01-02.json';
const [a,b,c,d]=rows as FeedItem[];
const now=Date.UTC(2027,0,2,1);
const feed=(items:FeedItem[],split=false):Read=>async url=>{
  if(!url.pathname.endsWith('/feed.json'))throw new Error('fixture feed only');
  const paged=split&&url.hostname.endsWith('workers.dev');
  const value=paged&&!url.searchParams.has('cursor')?{generatedAt:now-1,items:items.slice(0,1),cursor:'next'}:{generatedAt:now-1,items:paged?items.slice(1):items};
  const bytes=Buffer.from(JSON.stringify(value));
  return {value,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
};
const candidates=async(items:FeedItem[],split=false)=>(await audit(feed(items,split),now)).findings.filter(f=>f.rule==='duplicate_feed_project_review');
describe('same project duplicate candidates',()=>{
  test('exact historical roundup and QMS are review candidates on all surfaces, including across pages', async()=>{
    const findings=await candidates([a,b,c,d],true);
    expect(findings).toHaveLength(6);
    for(const surface of ['live:feed:new','live:feed:score','snapshot:feed']){
      const got=findings.filter(f=>f.surface===surface);
      expect(got.map(f=>f.evidence.basis).sort()).toEqual(['exact_crosspost','same_message_deadline']);
      expect(got.every(f=>f.severity==='review')).toBe(true);
      expect(got.map(f=>f.evidence.cluster_ids).sort()).toEqual([[a.id,b.id].sort(),[c.id,d.id].sort()].sort());
    }
    expect(publicDropItems([a,b,c,d]).map(i=>i.id)).toEqual([a,b,c,d].map(i=>i.id));
    expect((await candidates([d,c,b,a])).map(f=>f.fingerprint)).toEqual(findings.map(f=>f.fingerprint));
    const report=await audit(feed([a,b,c,d]),now,'a'.repeat(40));
    const plan=repairPlan(report);
    expect(plan.actions).toEqual([]);
    expect(plan.incidents.filter(i=>i.rule==='duplicate_feed_project_review').map(i=>i.status)).toEqual(['requires_source_review','requires_source_review']);
  });
  test('oversized surface still inspects the bounded sample', () => {
    const filler = Array.from({length:1999},(_,i)=>({...a,id:'fill-'+i,project:'Different '+i}));
    expect(duplicateFeedCandidates([a,b,...filler]).map(x=>x.cluster_ids)).toEqual([[a.id,b.id].sort()]);
  });
  test('same project, generic Discord, different deadlines, different qualification and older crosspost not sufficient',async()=>{
    for(const pair of [
      [a,{...b,summary:b.summary+' Different eligibility.'}],
      [a,{...b,steps:['Different registration condition.']}],
      [a,{...b,cost:'$10'}],
      [{...a,summary:a.summary+'…'},{...b,summary:b.summary+'…'}],
      [a,{...b,sources:[{...b.sources[0],postedAt:a.sources[0].postedAt+86400000}]}],
      [a,{...b,id:a.id}],
      [c,{...d,deadlineAt:d.deadlineAt!+86400000}],
      [c,{...d,project:'Different project'}],
      [c,{...d,links:[{url:'https://discord.com/channels/1537025615616811059/1542222465194008616',known:false}]}],
      [{...c,links:[{url:'https://discord.gg/example',known:false}]},{...d,links:[{url:'https://discord.gg/example',known:false}]}],
    ])expect(await candidates(pair)).toHaveLength(0);
  });
});

import { expect, test } from 'bun:test';
import { publicDropItems } from '../../shared/publicDrops';
import { isPublicDropNoise } from '../../shared/dropNoise';
import fixture from './fixtures/reviewed-mixed-recap-20261231.json';
import type { FeedItem } from '../../shared/types';

const items=fixture.items as FeedItem[];
test('four historically captured mixed recap representations never publish as individual actionable opportunities',()=>{
  expect(items).toHaveLength(4);
  expect(publicDropItems(items)).toEqual([]);
  expect(items.every(isPublicDropNoise)).toBe(true);
  // The source capture remains untouched and independently inspectable.
  expect(items.find(i=>i.project==='Airdrop Roundup'&&i.rewardPool)?.rewardPool).toBe('100,000 $SEAS');
});
test('exact reviewed suppression cannot remove unrelated or changed-evidence opportunities',()=>{
  const controls=items.flatMap((i)=>[
    {...i,id:i.id+'different'},
    {...i,sources:i.sources.slice(0,-1)},
    {...i,sources:i.sources.map(s=>({...s,postedAt:s.postedAt+1000}))},
    {...i,links:[{url:'https://nova.xyz/waitlist',known:true}]},
    {...i,project:'Nova',domain:'nova.xyz',summary:'Nova testnet waitlist opens today',links:[{url:'https://nova.xyz/waitlist',known:true}]},
    {...i,summary:'A single independently attributable Nova testnet campaign'},
  ]);
  expect(controls.every(i=>!isPublicDropNoise(i))).toBe(true);
});

test('forced fallback selection retains eligible sibling and suppresses exact historical parent cards',async()=>{
  const {selectFeedOutput}=await import('../../scripts/snapshot.mts');
  const good={...items[0],id:'independent-control',summary:'Nova testnet waitlist opens today',project:'Nova'};
  const prior={generatedAt:fixture.generatedAt,items:[...items,good]};
  expect((await selectFeedOutput({generatedAt:fixture.generatedAt,items:[]},0,async()=>prior)).items).toEqual(publicDropItems([good]));
});

for (const mode of ['fresh stored','cold render']) test(mode+' read model applies exact mixed-recap suppression across latest, score and risk filters',async()=>{
  const {createTestD1}=await import('./helpers');
  const {default:worker}=await import('../src/index');
  const {db,sqlite}=createTestD1();
  const good={...items[0],id:'independent-control',project:'Nova',summary:'Nova testnet waitlist opens today'};
  const risky:FeedItem={...good,id:'risk-control',risk:{level:'risk',reasons:['Unverified domain']}};
  try {
    for (const it of [...items,good,risky]){
      sqlite.query(`INSERT INTO clusters (id,project,chains,task_types,summary,summary_source,risk_level,risk_reasons,score,source_count,first_seen,last_seen,is_drop)
         VALUES (?,?,?,?,?,'rule',?,?,75,?,?,?,1)`).run(it.id,it.project,JSON.stringify(it.chains),JSON.stringify(it.taskTypes),it.summary,it.risk.level,JSON.stringify(it.risk.reasons),it.sourceCount,it.firstSeen,it.lastSeen);
      for(const [index,src] of it.sources.entries()){
        const sourceId=src.platform+':'+src.handle;
        sqlite.query("INSERT OR IGNORE INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?,?,?,'en',.8,1)").run(sourceId,src.platform,src.handle);
        sqlite.query("INSERT INTO posts (id,source_id,cluster_id,post_url,posted_at,text,urls,created_at) VALUES (?,?,?,?,?,?,'[]',?)").run(it.id+':'+index,sourceId,it.id,src.postUrl,src.postedAt,it.summary,src.postedAt);
      }
      if(mode==='fresh stored') sqlite.query("UPDATE feed_items SET rev='known-rev', item=? WHERE cluster_id=?").run(JSON.stringify(it),it.id);
    }
    for(const sort of ['new','score']) for(const risk of ['include','exclude']){
      const r=await worker.fetch(new Request(`https://radar.test/feed.json?sort=${sort}&risk=${risk}`),{DB:db,CF_VERSION_METADATA:{id:'known-rev'}},{waitUntil(){}} as unknown as ExecutionContext);
      expect(r.status).toBe(200);
      expect((await r.json() as {items:FeedItem[]}).items.map(i=>i.id).sort()).toEqual(risk==='include'?[good.id,risky.id].sort():[good.id]);
    }
    expect((sqlite.query('SELECT COUNT(*) as n FROM clusters').get() as {n:number}).n).toBe(6);
  } finally {sqlite.close();}
});

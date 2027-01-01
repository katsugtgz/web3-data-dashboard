import { describe, expect, test } from 'bun:test';
import { audit, markdown, readPublic, MAX_PAGES, type Read } from './audit';
import pack from '../shared/test-fixtures/pack-paid-draw-2026-12-31.json';
import { MARKET_SECTIONS_ORDER } from '../shared/constants';
const now=1798788000000;
const good={...pack,id:'good',project:'Learning network',summary:'Complete a free testnet quest. No payment required.',steps:[],cost:'Free',firstSeen:now-1000,lastSeen:now-1000};
type Overrides=(url:URL)=>unknown;
const mock=(override?:Overrides):Read=>async(url,format)=>{
  const v=override?.(url);
  let value:unknown=v;
  if(v===undefined){
    if(url.pathname.endsWith('/health'))value={ok:true,ready:true,snapshots:Object.fromEntries(['airdrops',...MARKET_SECTIONS_ORDER.map(id=>'markets:'+id)].map(id=>[id,{ok:true,status:'fresh',fetchedAt:now-60_000}]))};
    else if(url.pathname.endsWith('/feed.json'))value={generatedAt:now-60_000,items:[good]};
    else if(url.pathname.endsWith('/airdrops.json'))value={cards:[{r:1,n:'Learning network',id:'good',best:{n:'Testnet faucet'},b:[]}],tge:[],counts:{active:1,preToken:1},fetchedAt:now-60_000};
    else if(url.pathname.endsWith('/markets.json'))value={generatedAt:now-60_000,sections:MARKET_SECTIONS_ORDER.map(id=>({id,title:id,blurb:'market data',source:'source',sourceUrl:'https://example.org',cols:['Name'],rows:[{id:'valid',cells:['Project']}],fetchedAt:now-60_000,stale:false}))};
    else if(url.pathname.endsWith('/sources.json'))value=[{id:'source:1',status:'ok',lastOkAt:now-60_000}];
    else if(url.pathname.endsWith('/radar-origin.json'))value={apiBase:'https://web3-radar.naufalmahdi0902.workers.dev'};
    else if(format==='html')value='<div id="root"></div><script type="module"></script>';
    else throw new Error('unexpected url');
  }
  return {value,bytes:50,sha256:'fixture'};
};
describe('read-only watchdog',()=>{
  test('public reader rejects unrelated targets and credential-bearing URLs before fetch',async()=>{
    await expect(readPublic(new URL('https://example.org/feed.json'),'json')).rejects.toThrow('not an allowed');
    await expect(readPublic(new URL('https://user:pass@web3-radar.naufalmahdi0902.workers.dev/health'),'json')).rejects.toThrow('not an allowed');
    await expect(readPublic(new URL('https://web3-radar.naufalmahdi0902.workers.dev/admin'),'json')).rejects.toThrow('not an allowed');
  });
  test('healthy feed with free task passes and verifies all 12 surfaces',async()=>{
    const r=await audit(mock(),now,'test');expect(r.status).toBe('pass');expect(r.findings).toHaveLength(0);expect(r.checks).toHaveLength(12);expect(r.metrics['live:sources']?.source_ok).toBe(1);
  });
  test('Pack fixture fails on both live sorts and fallback while health still passes',async()=>{
    const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-500,items:[good,pack]}:undefined),now);
    expect(r.status).toBe('fail');expect(r.findings.filter(f=>f.rule==='excluded_content').map(f=>f.surface).sort()).toEqual(['live:feed:new','live:feed:score','snapshot:feed']);
    expect(r.checks.find(c=>c.surface==='live:health')?.status).toBe('observed');
  });
  test('variant of paid draw without historical ID is detected; explicit free control retained',async()=>{
    const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[good,{...good,id:'variant',summary:'Complete a draw on the $4.44 collector pack to qualify.'}]}:undefined),now);
    expect(r.findings.filter(f=>f.rule==='excluded_content').map(f=>f.key)).toEqual(['variant','variant','variant']);
  });
  test('live transport error is incomplete despite healthy fallback',async()=>{
    const r=await audit(mock(u=>{if(u.hostname.endsWith('workers.dev')&&u.pathname==='/feed.json')throw new Error('timeout');}),now);
    expect(r.status).toBe('incomplete');expect(r.checks.find(c=>c.surface==='snapshot:feed')?.status).toBe('observed');
  });
  test('stale live and daily snapshot distinguished',async()=>{
    const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-29*3600_000,items:[good]}:undefined),now);
    expect(r.findings.filter(f=>f.rule==='stale_data').map(f=>f.surface).sort()).toEqual(['live:feed:new','live:feed:score']);
  });
  test('old continuation pages are not a stale feed when the first page is fresh',async()=>{
    const r=await audit(mock(u=>u.hostname.endsWith('workers.dev')&&u.pathname==='/feed.json'?(u.searchParams.has('cursor')?{generatedAt:now-3*86400_000,items:[{...good,id:'old'}]}:{generatedAt:now-1,items:[good],cursor:'next'}):undefined),now);
    expect(r.findings.some(f=>f.rule==='stale_data')).toBe(false);
  });
  test('multiple posts or cross-posts by the same publisher are not count mismatches',async()=>{
    const posts=[{platform:'telegram',handle:'airdrops_io',postUrl:'https://t.me/airdrops_io/1',postedAt:now-1000},{platform:'x',handle:'airdrops_io',postUrl:'https://x.com/airdrops_io/status/2',postedAt:now-1000}];
    const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[{...good,sources:posts,sourceCount:1}]}:undefined),now);
    expect(r.findings.some(f=>f.rule==='publisher_count_inconsistent')).toBe(false);
  });
  test('explicit fee contradiction is review only; reward amount alone is not a fee',async()=>{
    const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[{...good,id:'fee',summary:'Entry fee: $5'},{...good,id:'reward',summary:'Reward pool: $50,000'}]}:undefined),now);
    expect(r.findings.filter(f=>f.rule==='free_fee_conflict').every(f=>f.key==='fee'&&f.severity==='review')).toBe(true);
    expect(r.findings.filter(f=>f.rule==='free_fee_conflict')).toHaveLength(3);
  });
  test('missing health key fails even when ready flag is true',async()=>{
    const r=await audit(mock(u=>u.pathname==='/health'?{ok:true,ready:true,snapshots:{airdrops:{ok:true,status:'fresh',fetchedAt:now-1000}}}:undefined),now);
    expect(r.findings.some(f=>f.rule==='missing_health_snapshot')).toBe(true);
  });
  test('cursor loops fail observation and budget limits scans',async()=>{
    let calls=0;
    const capped=await audit(mock(u=>u.hostname.endsWith('workers.dev')&&u.pathname==='/feed.json'?{generatedAt:now-1,items:[{...good,id:'id'+calls}],cursor:'cursor'+(++calls)}:undefined),now);
    expect(calls).toBe(MAX_PAGES*2);expect(capped.checks.filter(c=>c.surface.startsWith('live:feed:')).every(c=>c.complete===false&&c.pages===MAX_PAGES)).toBe(true);
    const loop=await audit(mock(u=>u.hostname.endsWith('workers.dev')&&u.pathname==='/feed.json'?{generatedAt:now-1,items:[good],cursor:'loop'}:undefined),now);
    expect(loop.status).toBe('incomplete');
  });
  test('UI origin mismatch and malformed feed are not hidden',async()=>{
    const r=await audit(mock(u=>u.pathname.endsWith('radar-origin.json')?{apiBase:'https://wrong.example'}:u.pathname.endsWith('/data/feed.json')?{items:[null]}:undefined),now);
    expect(r.findings.some(f=>f.rule==='ui_origin_mismatch')).toBe(true);expect(r.findings.some(f=>f.surface==='snapshot:feed'&&f.severity==='unavailable')).toBe(true);
  });
  test('JSON evidence is untrusted, no source content enters Markdown, fingerprint stable',async()=>{
    const make=()=>audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[{...pack,summary:pack.summary+' @everyone <script>UNTRUSTED</script>'}]}:undefined),now);
    const a=await make(),b=await make();expect(a.findings.map(f=>f.fingerprint)).toEqual(b.findings.map(f=>f.fingerprint));expect(markdown(a)).not.toContain('UNTRUSTED');expect(a.findings.some(f=>f.evidence.untrusted_source_text===true)).toBe(true);
  });
});

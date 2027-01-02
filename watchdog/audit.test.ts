import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import reportSchema from './report.schema.json';
import { audit, markdown, readPublic, MAX_PAGES, type Read } from './audit';
import pack from '../shared/test-fixtures/pack-paid-draw-2026-12-31.json';
import { MARKET_SECTIONS_ORDER } from '../shared/constants';
const now=1798788000000;
const good={...pack,id:'good',project:'Learning network',summary:'Complete a free testnet quest. No payment required.',steps:[],cost:'Free',firstSeen:now-1000,lastSeen:now-1000};
const goodCard={r:1,n:'Learning network',id:'good',t:null,g:'A',b:[],f:'—',tk:'1/1',h:10,u:'today',fit:[],best:{n:'Testnet faucet',ty:'testnet',c:'Free',m:'1 min'},sc:80,sub:[1,2,null],url:null};
type Overrides=(url:URL)=>unknown;
const mock=(override?:Overrides):Read=>async(url,format)=>{
  const v=override?.(url);
  let value:unknown=v;
  if(v===undefined){
    if(url.pathname.endsWith('/health'))value={ok:true,ready:true,snapshots:Object.fromEntries(['airdrops',...MARKET_SECTIONS_ORDER.map(id=>'markets:'+id)].map(id=>[id,{ok:true,status:'fresh',fetchedAt:now-60_000}]))};
    else if(url.pathname.endsWith('/feed.json'))value={generatedAt:now-60_000,items:[good]};
    else if(url.pathname.endsWith('/airdrops.json'))value={cards:[goodCard],tge:[],counts:{active:1,preToken:1},fetchedAt:now-60_000};
    else if(url.pathname.endsWith('/markets.json'))value={generatedAt:now-60_000,sections:MARKET_SECTIONS_ORDER.map(id=>({id,title:id,blurb:'market data',source:'source',sourceUrl:'https://example.org',cols:['Name'],rows:[{id:'valid',cells:['Project']}],fetchedAt:now-60_000,stale:false}))};
    else if(url.pathname.endsWith('/sources.json'))value=[{id:'source:1',platform:'telegram',handle:'example',status:'ok',lastOkAt:now-60_000}];
    else if(url.pathname.endsWith('/radar-origin.json'))value={apiBase:'https://web3-radar.naufalmahdi0902.workers.dev'};
    else if(format==='html')value='<div id="root"></div><script type="module"></script>';
    else throw new Error('unexpected url');
  }
  const bytes=Buffer.from(JSON.stringify(value));
  return {value,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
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

  test('market rows reject non-string cells even when column count is correct',async()=>{
    // Empty strings are valid display cells; numbers, null and objects aren't.
    const markets={sections:MARKET_SECTIONS_ORDER.map(id=>({id,title:id,blurb:'market data',source:'source',sourceUrl:'https://example.org',cols:['Name'],rows:[{id:'empty-cell',cells:['']},...([7,null,{name:'Project'}].map((cell,i)=>({id:'invalid-cell-'+i,cells:[cell]})))],fetchedAt:now-60_000,stale:false}))};
    const a=await audit(mock(u=>u.pathname.endsWith('/markets.json')?markets:undefined),now);
    expect(a.status).toBe('fail');
    for(const surface of ['live:markets','snapshot:markets']){
      const findings=a.findings.filter(f=>f.rule==='invalid_market_cells'&&f.surface===surface);
      expect(findings).toHaveLength(MARKET_SECTIONS_ORDER.length*3);
      expect(findings.every(f=>f.key.includes('invalid-cell-')&&f.severity==='fail')).toBe(true);
    }
    // A stable row identifier survives reorderings, and surfaces stay distinct.
    for(const sec of markets.sections)sec.rows.reverse();
    const b=await audit(mock(u=>u.pathname.endsWith('/markets.json')?markets:undefined),now);
    expect(b.findings.filter(f=>f.rule==='invalid_market_cells').map(f=>f.fingerprint)).toEqual(a.findings.filter(f=>f.rule==='invalid_market_cells').map(f=>f.fingerprint));
  });
  test('invalid rows without IDs retain fingerprints across array reordering',async()=>{
    const markets={sections:MARKET_SECTIONS_ORDER.map(id=>({id,title:id,blurb:'market data',source:'source',sourceUrl:'https://example.org',cols:['Name'],rows:[{cells:['valid']},{cells:[42]},{cells:['extra column','mismatch']}],fetchedAt:now-60_000,stale:false}))};
    const observed=()=>audit(mock(u=>u.pathname.endsWith('/markets.json')?markets:undefined),now);
    const a=await observed();
    for(const sec of markets.sections)sec.rows.reverse();
    const b=await observed();
    const select=(r:Awaited<ReturnType<typeof audit>>)=>r.findings.filter(f=>['invalid_market_cells','market_column_mismatch'].includes(f.rule)).map(f=>f.fingerprint);
    expect(select(a)).toHaveLength(MARKET_SECTIONS_ORDER.length*4);
    expect(select(b)).toEqual(select(a));
  });
  test('identical anonymous malformed market rows keep one stable finding and count every occurrence',async()=>{
    const bad={cells:[17,null]};
    const markets={sections:MARKET_SECTIONS_ORDER.map(id=>({id,title:id,blurb:'market data',source:'source',sourceUrl:'https://example.org',cols:['Name'],rows:[bad,bad,{cells:['valid']}],fetchedAt:now-60_000,stale:false}))};
    const observed=()=>audit(mock(u=>u.pathname.endsWith('/markets.json')?markets:undefined),now);
    const a=await observed();
    const findings=a.findings.filter(f=>['invalid_market_cells','market_column_mismatch'].includes(f.rule));
    expect(findings).toHaveLength(MARKET_SECTIONS_ORDER.length*4);
    expect(findings.every(f=>f.evidence.occurrences===2)).toBe(true);
    for(const sec of markets.sections)sec.rows.splice(1,1);
    const b=await observed();
    const remaining=b.findings.filter(f=>['invalid_market_cells','market_column_mismatch'].includes(f.rule));
    expect(remaining.map(f=>f.fingerprint)).toEqual(findings.map(f=>f.fingerprint));
    expect(remaining.every(f=>f.evidence.occurrences===1)).toBe(true);
  });
  test('missing, blank, or non-string source registry identities cannot pass',async()=>{
    const source={id:'source:1',platform:'telegram',handle:'example',status:'ok',lastOkAt:now-60_000};
    for(const entry of [{...source,platform:undefined},{...source,handle:undefined},{...source,platform:' '},{...source,handle:7}]){
      const r=await audit(mock(u=>u.pathname.endsWith('/sources.json')?[entry]:undefined),now);
      expect(r.status).toBe('incomplete');
      expect(r.checks.filter(c=>c.surface.endsWith(':sources')).map(c=>c.status)).toEqual(['unavailable','unavailable']);
    }
  });
  test('reports a sustained live platform outage despite healthy snapshot readiness, with snapshot-only review',async()=>{
    const sources=[{id:'x:one',platform:'x',handle:'one',status:'down',lastOkAt:now-25*3600_000},
      {id:'x:two',platform:'x',handle:'two',status:'degraded',lastOkAt:now-7*3600_000},
      {id:'tg:one',platform:'telegram',handle:'tg',status:'ok',lastOkAt:now-1000}];
    const r=await audit(mock(u=>u.pathname.endsWith('/sources.json')?sources:undefined),now);
    expect(r.status).toBe('fail');
    expect(r.findings.filter(f=>f.rule==='source_platform_stalled').sort((a,b)=>a.surface.localeCompare(b.surface))).toEqual([
      expect.objectContaining({surface:'live:sources',key:'x',severity:'fail',evidence:expect.objectContaining({total:2,ok:0,degraded:1,down:1})}),
      expect.objectContaining({surface:'snapshot:sources',key:'x',severity:'review'}),
    ]);
    expect(r.metrics['live:sources']).toMatchObject({'platform:x:total':2,'platform:x:ok':0,'platform:x:stalled':true,'platform:telegram:ok':1});
    expect(r.metrics['live:health']).toMatchObject({ready:true,ok:true});
    for(const replacement of [{status:'ok',lastOkAt:now-10_000},{status:'degraded',lastOkAt:now-10_000}]){
      const r=await audit(mock(u=>u.pathname.endsWith('/sources.json')?[sources[0],{...sources[1],...replacement},sources[2]]:undefined),now);
      expect(r.findings.some(f=>f.rule==='source_platform_stalled')).toBe(false);
    }
  });
  test('conflicting duplicate source evidence cannot certify an outage for that platform',async()=>{
    const x={id:'x:one',platform:'x',handle:'one',status:'down',lastOkAt:now-48*3600_000};
    const recent={...x,status:'ok',lastOkAt:now-1000};
    for(const sources of [[x,recent],[recent,x]]) {
      const r=await audit(mock(u=>u.pathname.endsWith('/sources.json')?sources:undefined),now);
      expect(r.findings.some(f=>f.rule==='duplicate_source')).toBe(true);
      expect(r.findings.some(f=>f.rule==='source_platform_stalled')).toBe(false);
    }
  });
  test('report schema requires a complete lowercase SHA-256 digest for response checks',async()=>{
    const contract=reportSchema.properties.checks.items.properties.sha256 as {type:string;pattern?:string;minLength?:number;maxLength?:number};
    expect(contract.type).toBe('string');
    expect(contract.pattern).toBeDefined();
    const matches=(s:string)=>s.length>=(contract.minLength??0)&&s.length<=(contract.maxLength??Infinity)&&new RegExp(contract.pattern??'').test(s);
    const r=await audit(mock(),now);
    expect(r.checks.every(c=>c.sha256&&matches(c.sha256))).toBe(true);
    for(const invalid of ['fixture','a'.repeat(63),'A'.repeat(64),'z'.repeat(64),'a'.repeat(64)+'\n','a'.repeat(65)])expect(matches(invalid)).toBe(false);
  });

  test('required public feed fields and nested source/link/risk records cannot be missing or malformed',async()=>{
    for(const bad of [{...good,risk:undefined},{...good,risk:{level:'not-a-level',reasons:[]}},{...good,chains:undefined},{...good,taskTypes:[123]},
      {...good,links:[{url:'https://example.org',known:'yes'}]},{...good,sources:[{platform:'telegram',handle:'test',postedAt:now-1000}]},
      {...good,sources:[{platform:'telegram',handle:7,postUrl:'https://example.org',postedAt:now-1000}]}]){
      const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1000,items:[bad]}:undefined),now);
      expect(r.status).toBe('incomplete');expect(r.checks.filter(c=>c.surface.includes(':feed')).every(c=>c.status==='unavailable')).toBe(true);
    }
  });
  test('missing required airdrop card fields and malformed nested tasks cannot report observed',async()=>{
    for(const card of [{...goodCard,best:undefined},{...goodCard,best:{n:'test'}},{...goodCard,b:undefined},{...goodCard,g:undefined},
      {...goodCard,sc:undefined},{...goodCard,url:undefined},{...goodCard,tasks:[{title:'test'}]}]){
      const r=await audit(mock(u=>u.pathname.endsWith('/airdrops.json')?{cards:[card],tge:[],counts:{active:1,preToken:1},fetchedAt:now-1000}:undefined),now);
      expect(r.status).toBe('incomplete');expect(r.checks.filter(c=>c.surface.endsWith(':airdrops')).every(c=>c.status==='unavailable')).toBe(true);
    }
  });
  test('down and degraded registry states prompt review even before six hours old',async()=>{
    const source={id:'source:1',platform:'x',handle:'example',lastOkAt:now-2*3600_000};
    const r=await audit(mock(u=>u.pathname.endsWith('/sources.json')?[{...source,status:'down'},{...source,id:'source:2',status:'degraded'}]:undefined),now);
    expect(r.status).toBe('review');expect(r.findings.filter(f=>f.rule==='source_review_required')).toHaveLength(2);
    expect(r.findings.filter(f=>f.rule==='source_degraded')).toHaveLength(2);
  });
  test('observed check schema conditionally requires sha256 while unavailable check can omit it',()=>{
    const shape=reportSchema.properties.checks.items as unknown as {allOf?:Array<{if:{properties:{status:{const:string}}};then:{required:string[]}}>};
    expect(shape.allOf?.some(x=>x.if.properties.status.const==='observed'&&x.then.required.includes('sha256'))).toBe(true);
  });
});

test('MMIX legacy truncation and explicit visible step count are review candidates, not a source completeness claim',async()=>{
  const mmix=(await import('./fixtures/mmix-2027-01-01.json')).default;
  const observed={...mmix,firstSeen:now-2000,lastSeen:now-1000};
  const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[observed]}:undefined),now);
  expect(r.findings.filter(f=>f.rule==='feed_fidelity_review')).toHaveLength(3);
  expect(r.findings.find(f=>f.rule==='feed_fidelity_review')?.evidence).toMatchObject({visible_ordered_steps:7,extracted_steps:4,source_coverage:'unknown',issues:['summary_tail_ellipsis','summary_ordered_step_gap']});
  expect(r.metrics['live:feed:score']).toMatchObject({source_detail_unknown:1,legacy_four_step_rows:1,visible_step_gap_rows:1,summary_ellipsis_rows:1});
  expect(r.status).toBe('review');
  expect(r.checks).toHaveLength(12);
});
test('same ID differing material terms across sorts is review-only and excluded from shadow context',async()=>{
  const {collectDashboardContext}=await import('./dashboard-context');
  for(const inverted of [false,true]){
    const ctx=collectDashboardContext();
    const r=await audit(mock(u=>{
      if(!u.pathname.endsWith('/feed.json'))return undefined;
      const isNew=u.searchParams.get('sort')==='new';
      const row=(isNew!==inverted)?{...good,cost:'Required deposit $5'}:good;
      return {generatedAt:now-1,items:[row,{...good,id:'unaffected',score:isNew?0.2:0.8}]};
    }),now,'test',ctx.observe);
    const conflicts=r.findings.filter(f=>f.rule==='cross_sort_material_conflict');
    expect(conflicts).toEqual([expect.objectContaining({surface:'live:feed:cross-sort',key:'good',severity:'review',evidence:expect.objectContaining({fields:['cost']})})]);
    expect(JSON.stringify(conflicts)).not.toContain('Required deposit $5');
    expect(ctx.finish(r).cards.map(x=>x.id)).toEqual(['unaffected']);
    expect(r.metrics['live:feed:cross-sort']).toMatchObject({score_unique:2,new_unique:2,overlap:2,agree:1,material_conflicts:1,comparison_coverage:'complete'});
    expect(r.status).toBe('review');
  }
});
test('when one sort is unavailable, unpaired rows are explicitly unknown rather than discrepant or agreed',async()=>{
  const r=await audit(mock(u=>{
    if(u.searchParams.get('sort')==='new')throw new Error('timeout');
    return undefined;
  }),now);
  expect(r.status).toBe('incomplete');
  expect(r.metrics['live:feed:cross-sort']).toMatchObject({overlap:0,agree:0,material_conflicts:0,score_only:null,new_only:null,comparison_coverage:'unavailable'});
  expect(r.findings.some(f=>f.rule==='cross_sort_material_conflict')).toBe(false);
});
test('known public-drop noise predicate recurrence is a review candidate, not an automated data action',async()=>{
  const noise={...good,id:'noise',project:'Fixture',summary:'Unrelated, reviewed chatter',links:[],sources:[{platform:'telegram',handle:'airdropfind',postUrl:'https://t.me/airdropfind/130117',postedAt:now-1}],sourceCount:1};
  const r=await audit(mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[good,noise]}:undefined),now);
  expect(r.findings.filter(f=>f.rule==='public_drop_noise_candidate')).toHaveLength(3);
  expect(r.findings.filter(f=>f.rule==='public_drop_noise_candidate').every(f=>f.key==='noise'&&f.severity==='review')).toBe(true);
});

test('optional exact displayed-source evidence is audited without new requests, raw source exposure or source actions',async()=>{
  const ref={platform:'telegram',handle:'fixture',postUrl:'https://t.me/fixture/7',postedAt:now-1000};
  const candidate={...good,id:'detail-gap',summary:'A testnet registration is open.',sources:[ref],sourceCount:1,steps:['Open Website','Connect your X']};
  const details={schemaVersion:1,id:candidate.id,scope:'displayed-public-references',sources:[{
    ...ref,status:'captured',text:'1. Open Website\n2. Connect your X\n3. Complete the survey\n4. Submit an address',steps:['Open Website','Connect your X'],stepsTruncated:false,
  }]};
  const priorRead=mock(u=>u.pathname.endsWith('/feed.json')?{generatedAt:now-1,items:[candidate]}:undefined);
  const paths:string[]=[];
  const r=await audit((url,format)=>{paths.push(url.pathname);return priorRead(url,format);},now,'test',undefined,new Map([[candidate.id,details]]));
  expect(paths).toHaveLength(12);
  expect(paths.some(path=>path.includes('/drops/'))).toBe(false);
  expect(r.findings.filter(f=>f.rule==='feed_fidelity_review')).toHaveLength(3);
  const f=r.findings.find(f=>f.rule==='feed_fidelity_review');
  expect(f?.evidence).toMatchObject({source_coverage:'captured_displayed_refs',issues:['captured_ordered_step_gap'],
    source_counts:[expect.objectContaining({ordered_steps:4,extracted_steps:2})]});
  expect(JSON.stringify(f)).not.toContain('Submit an address');
  expect(JSON.stringify(f)).not.toContain(ref.postUrl);
});

test('fidelity counters accumulate across rows and cursor pages and render their stable underscore keys',async()=>{
  const one={...good,id:'one',summary:'Join this testnet…'};
  const two={...good,id:'two',summary:'Claim this testnet quest…'};
  const three={...good,id:'three'};
  const r=await audit(mock(u=>{
    if(!u.pathname.endsWith('/feed.json'))return undefined;
    if(u.hostname.endsWith('workers.dev'))return u.searchParams.has('cursor')?{items:[three],generatedAt:now-1}:{items:[one,two],generatedAt:now-1,cursor:'next'};
    return {items:[one,two,three],generatedAt:now-1};
  }),now);
  for(const s of ['live:feed:score','live:feed:new','snapshot:feed'])
    expect(r.metrics[s]).toMatchObject({fidelity_observations:3,summary_ellipsis_rows:2,source_detail_unknown:3,visible_step_gap_rows:0});
  const md=markdown(r);
  expect(md).toContain('live:feed:score: 3 observed; 2 summary ellipsis');
  expect(md).toContain('3 source completeness unknown.');
  expect(md).toContain('Cross-sort (complete): 3 observed overlap; 3 materially agreed; 0 conflicts');
});

test('bounded sort scans report unmatched counterpart counts as unknown, not proof of absence',async()=>{
  const r=await audit(mock(u=>{
    if(!u.pathname.endsWith('/feed.json')||!u.hostname.endsWith('workers.dev'))return undefined;
    const id=u.searchParams.get('sort')==='new'?'new':'score';
    const i=Number(u.searchParams.get('cursor')??'0');
    return {items:[{...good,id:id+i}],generatedAt:now-1,cursor:String(i+1)};
  }),now);
  expect(r.metrics['live:feed:cross-sort']).toMatchObject({score_unique:MAX_PAGES,new_unique:MAX_PAGES,overlap:0,
    agree:0,material_conflicts:0,score_only:null,new_only:null,comparison_coverage:'bounded'});
  expect(r.findings.some(f=>f.rule==='cross_sort_material_conflict')).toBe(false);
});

test('historical Arc update and future deBridge/Canton Token live dates are review-only, not rewritten',async()=>{
  const cards=[
    {...goodCard,id:'asso7878:arc',n:'Arc',u:'today',source:'ASSO7878',updatedTs:Date.UTC(2027,2,4)/1000},
    {...goodCard,id:'past',updatedTs:Date.UTC(2026,11,31)/1000},
    {...goodCard,id:'same-day',updatedTs:Date.UTC(2027,0,1)/1000},
    {...goodCard,id:'clock-skew',updatedTs:Math.floor(now/1000)+30},
    {...goodCard,id:'unknown-unit',updatedTs:Date.UTC(2027,2,4)},
    {...goodCard,id:'unknown-type',updatedTs:'2027-03-04'},
    {...goodCard,id:'absent'},
  ];
  const tge=[
    {n:'deBridge',t:'DBR',s:'Token live',d:'2027-05-20',source:'ASSO7878'},
    {n:'Canton Network',t:'',s:'Token live',d:'2027-02',source:'ASSO7878'},
    {n:'Announced Future Event',t:'',s:'Upcoming',d:'2027-01-05',source:'AirdropAlert'},
    {n:'Historical Launch',t:'',s:'Token live',d:'2026-05-20',source:'ASSO7878'},
    {n:'This month',t:'',s:'Token live',d:'2027-01'},
    {n:'Invalid day',t:'',s:'Token live',d:'2027-02-30'},
    {n:'Unknown format',t:'',s:'Token live',d:'May 2027'},
    {n:'Year only',t:'',s:'Token live',d:'2028'},
    {n:'Upcoming ambiguous',t:'',s:'Token live soon',d:'2028-01'},
  ];
  const body={cards,tge,counts:{active:cards.length,preToken:cards.length},fetchedAt:now-60_000};
  const before=JSON.stringify(body);
  const r=await audit(mock(u=>u.pathname.endsWith('/airdrops.json')?body:undefined),now);
  expect(JSON.stringify(body)).toBe(before);
  const updates=r.findings.filter(f=>f.rule==='future_historical_update');
  expect(updates).toHaveLength(2);
  expect(updates.every(f=>f.key==='asso7878:arc'&&f.severity==='review')).toBe(true);
  const launches=r.findings.filter(f=>f.rule==='future_token_live_date');
  expect(launches).toHaveLength(4);
  expect(launches.every(f=>f.severity==='review')).toBe(true);
  expect(new Set(launches.map(f=>f.evidence.project))).toEqual(new Set(['deBridge','Canton Network']));
  for(const surface of ['live:airdrops','snapshot:airdrops'])
    expect(r.metrics[surface]).toMatchObject({future_historical_updates:1,historical_update_unknown:3,future_token_live_dates:2,token_live_date_unknown:3});
  expect(r.status).toBe('review');
  expect(r.checks).toHaveLength(12);
});


test('distinct conflicting future Token live dates from the same publisher remain separate review findings',async()=>{
  const tge=[
    {n:'deBridge',t:'DBR',s:'Token live',d:'2027-05-20',source:'ASSO7878'},
    {n:'deBridge',t:'DBR',s:'Token live',d:'2027-06-20',source:'ASSO7878'},
  ];
  const body={cards:[goodCard],tge,counts:{active:1,preToken:1},fetchedAt:now-60_000};
  const r=await audit(mock(u=>u.pathname.endsWith('/airdrops.json')?body:undefined),now);
  for(const surface of ['live:airdrops','snapshot:airdrops']){
    const findings=r.findings.filter(f=>f.rule==='future_token_live_date'&&f.surface===surface);
    expect(findings).toHaveLength(2);
    expect(new Set(findings.map(f=>f.evidence.reported_date))).toEqual(new Set(['2027-05-20','2027-06-20']));
    expect(findings.every(f=>f.severity==='review')).toBe(true);
  }
});

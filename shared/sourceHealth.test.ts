import {expect,test} from 'bun:test';
import {summarizeSourceHealth,SOURCE_PLATFORM_STALL_MS} from './sourceHealth';
const now=1798857900000;
const x=(lastOkAt:number|null,status:'ok'|'degraded'|'down'='degraded')=>({platform:'x',status,lastOkAt});
test('unknown or recent last success cannot establish sustained platform outage',()=>{
  for(const lastOkAt of [null, now, now-SOURCE_PLATFORM_STALL_MS+1]) {
    expect(summarizeSourceHealth([x(lastOkAt)],now)).toMatchObject({status:'degraded',platforms:{x:{stalled:false}}});
  }
  expect(summarizeSourceHealth([x(null,'ok')],now)).toMatchObject({status:'degraded',platforms:{x:{ok:0,degraded:1,stalled:false}}});
  expect(summarizeSourceHealth([x(null,'ok'),x(now-SOURCE_PLATFORM_STALL_MS,'down')],now)).toMatchObject({status:'down',platforms:{x:{ok:0,stalled:true}}});
  expect(summarizeSourceHealth([],now)).toEqual({status:'unknown',platforms:{}});
});
test('threshold exact, recovery, and partial failures do not conflate ingestion with snapshot status',()=>{
  const stale=x(now-SOURCE_PLATFORM_STALL_MS,'down');
  expect(summarizeSourceHealth([stale],now)).toMatchObject({status:'down',platforms:{x:{stalled:true}}});
  expect(summarizeSourceHealth([stale,x(now-1,'ok')],now)).toMatchObject({status:'degraded',platforms:{x:{ok:1,stalled:false}}});
  expect(summarizeSourceHealth([x(now-1,'ok')],now)).toMatchObject({status:'ok',platforms:{x:{stalled:false}}});
});

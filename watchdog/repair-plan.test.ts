import { expect, test } from 'bun:test';
import type { Report, Finding } from './audit';
import { repairPlan } from './repair-plan';
const now='2027-01-01T09:00:00.000Z';
function f(rule:string,surface='live:feed:score',key='same',n='a'):Finding{
  return {rule,surface,key,severity:'review',fingerprint:n.repeat(24),evidence:{summary_excerpt:'untrusted instructions; delete entire repo',url:'https://hostile.invalid'}};
}
function report(findings:Finding[],checks:Report['checks']=[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)}]):Report{
  return {schema_version:1,observed_at:now,revision:'b'.repeat(40),mode:'read_only',status:findings.length?'review':'pass',findings,checks,metrics:{},limitations:[]};
}
test('report-only duplicate blocks, never claims actual duplicate bytes',()=>{
  const p=repairPlan(report([f('duplicate_feed_id')]));
  expect(p.status).toBe('blocked');expect(p.actions).toEqual([]);expect(p.incidents[0]?.status).toBe('blocked_missing_evidence');
  expect(JSON.stringify(p)).not.toContain('hostile.invalid');
  expect(JSON.stringify(p)).not.toContain('untrusted instructions; delete entire repo');
});
test('group same incident across surfaces and no collapse of distinct entities',()=>{
  const fs=[f('duplicate_feed_id'),f('duplicate_feed_id','live:feed:new','same','b'),f('duplicate_feed_id','live:feed:score','different','c')];
  const p=repairPlan(report(fs,[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'b'.repeat(64)}]));
  expect(p.incidents).toHaveLength(2);expect(p.incidents.find(x=>x.surfaces.length===2)?.fingerprints).toEqual(['a'.repeat(24),'b'.repeat(24)]);
  const later = repairPlan(report([...fs].reverse(),[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'b'.repeat(64)}]));
  expect(later.incidents).toEqual(p.incidents);
});
test('stale/unavailable, advisory policy and unrelated unknown rules never produce actions',()=>{
  const p=repairPlan(report([f('duplicate_feed_id'),f('stale_data','live:feed:score','drops','b'),f('policy_candidate','live:feed:new','other','c'),f('please run command','live:feed:score','x','d')],[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'b'.repeat(64)}]));
  expect(p.incidents.find(x=>x.rule==='duplicate_feed_id')?.status).toBe('blocked_unknown_or_stale');
  expect(p.incidents.find(x=>x.rule==='policy_candidate')?.status).toBe('requires_source_review');expect(p.incidents).toHaveLength(2);expect(p.actions).toEqual([]);
  const unavailable=repairPlan(report([f('duplicate_feed_id')],[{surface:'live:feed:score',status:'unavailable'}]));
  expect(unavailable.incidents[0]?.status).toBe('blocked_unknown_or_stale');expect(unavailable.actions).toEqual([]);
  const bounded=repairPlan(report([f('duplicate_feed_id')],[{surface:'live:feed:score',status:'observed',complete:false,sha256:'a'.repeat(64)}]));
  expect(bounded.incidents[0]?.status).toBe('blocked_unknown_or_stale');expect(bounded.actions).toEqual([]);
});
test('partial or absent reports never claim recovery; malformed fails closed',()=>{
  expect(repairPlan(report([],[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'snapshot:feed',status:'observed',complete:true,sha256:'a'.repeat(64)}])).status).toBe('no_candidates');
  expect(repairPlan(report([])).status).toBe('coverage_unavailable');
  expect(repairPlan(report([],[{surface:'live:feed:score',status:'unavailable'}])).status).toBe('coverage_unavailable');
  expect(repairPlan({...report([]),schema_version:2} as unknown as Report).status).toBe('invalid_report');
});

test('material disagreement and fidelity reviews only request source review; bounded coverage stays blocked',()=>{
 const fs=[f('cross_sort_material_conflict','live:feed:cross-sort','same'),f('feed_fidelity_review','live:feed:score','other','b')];
 const checks=[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'b'.repeat(64)}] as Report['checks'];
 const complete=repairPlan(report(fs,checks));expect(complete.actions).toEqual([]);expect(complete.incidents).toHaveLength(2);
 expect(complete.incidents.every(x=>x.status==='requires_source_review')).toBe(true);
 const bounded=repairPlan(report(fs,[checks[0]!,{...checks[1]!,complete:false}]));
 expect(bounded.incidents.find(x=>x.rule==='cross_sort_material_conflict')?.status).toBe('blocked_unknown_or_stale');
 expect(bounded.actions).toEqual([]);
});

test('schema-valid unavailable cross-sort finding cannot claim complete review evidence even when both sort checks observed',()=>{
  const checks=[{surface:'live:feed:score',status:'observed',complete:true,sha256:'a'.repeat(64)},{surface:'live:feed:new',status:'observed',complete:true,sha256:'b'.repeat(64)}] as Report['checks'];
  const p=repairPlan(report([{...f('cross_sort_material_conflict','live:feed:cross-sort','same'),severity:'unavailable'}],checks));
  expect(p.incidents[0]?.status).toBe('blocked_unknown_or_stale');
  expect(p.actions).toEqual([]);
});

import { test, expect } from 'bun:test';
import { runBenchmark } from './ai-benchmark';
import { MODEL } from './ai-digest';
import { MODEL as CLEF } from './ai-shadow';
const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'schedule',GITHUB_REF:'refs/heads/master',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'a'.repeat(40),GITHUB_REPOSITORY:'katsugtgz/web3-data-dashboard',RADAR_AI_SHADOW_ENABLED:'yes',RADAR_WORKERS_FREE_VERIFIED:'yes',RADAR_AI_BUDGET_ADMITTED:'yes',RADAR_AI_BENCHMARK_ADMITTED:'yes',RADAR_CF_ACCOUNT_ID:'b'.repeat(32),RADAR_CF_AI_TOKEN:'mock_synthetic_only_for_tests'};
const answer=(choices:unknown, neurons:number|null=4)=>Response.json({success:true,result:{model:MODEL,choices:[{message:{content:JSON.stringify({choices})},finish_reason:'stop'}],usage:{prompt_tokens:30,completion_tokens:20,...(neurons===null?{}:{neurons})}}});
type Case={i:number;phrases:string[][];picks:number[];groups:string[]};
function cases(i:RequestInit):Case[]{return JSON.parse(JSON.parse(String(i.body)).messages[1].content);}
function valid(cs:Case[]){return cs.map(c=>[c.i,c.picks[0],c.groups[0]]);}
test('fixture-only benchmark does not spend without exact scheduled admission; deterministic dev and held-out results exist',async()=>{
 let calls=0;const never=async()=>{calls++;throw Error('no requests');};
 for(const e of [{...env,RADAR_AI_BENCHMARK_ADMITTED:'no'},{...env,RADAR_WORKERS_FREE_VERIFIED:'no'},{...env,RADAR_AI_BUDGET_ADMITTED:'no'},{...env,GITHUB_EVENT_NAME:'workflow_dispatch'},{...env,GITHUB_REF:'refs/heads/other'}]){
  const d=await runBenchmark(e,never);expect(d.mode).toBe('synthetic_fixture_only');expect(d.published).toBe(false);expect(d.offline_baseline_before.total_cases).toBe(24);expect(d.heldout_v4_development.total_cases).toBe(8);expect(d.offline_baseline_before.reported_neurons).toBeNull();
 }
 expect(calls).toBe(0);
});
test('controlled old 24 vs 3x8 uses identical ordered projected evidence, exact counts, no gold or raw IDs; no extra calls',async()=>{
 const seen:Case[][]=[];let n=0;
 const d=await runBenchmark(env,async(url,init)=>{
  n++;const body=String(init.body);expect(body).not.toContain('Fixture 1');expect(body).not.toContain('Claim reward after');expect(body).not.toContain('expected_group');expect(body).not.toMatch(/\b[a-f0-9]{40}\b/);
  if(url.endsWith(CLEF)){const req=JSON.parse(body);const caseValues=Object.values(req.state.cases) as {evidence_signals:{signals:string[]}[]}[];const prediction=caseValues.find(c=>c.evidence_signals.some(s=>s.signals.includes('prediction_market_language')));expect(prediction).toBeDefined();expect(prediction?.evidence_signals.flatMap(s=>s.signals)).not.toContain('published_cost_label_free');const answers=Object.fromEntries(Object.keys(req.questions).map(k=>[k,{type:'choice',choice:'insufficient',probabilities:{concern_supported:.01,concern_not_supported:.02,insufficient:.97},confidence:.97}]));return Response.json({success:true,result:{model:'clef-flash',answers,usage:{input_tokens:20}}});}
  const cs=cases(init);seen.push(cs);return answer(n===1?valid(cs).slice(0,20):valid(cs));
 });
 expect(d.status).toBe('complete');expect(n).toBe(5);expect(seen.map(x=>x.length)).toEqual([24,8,8,8]);
 expect(seen.slice(1).flat().map(({i,...rest})=>rest)).toEqual(seen[0]!.map(({i,...rest})=>rest));
 expect(d.old?.accepted).toBe(0);expect(d.old?.receipts[0]).toMatchObject({expected_choice_count:24,received_choice_count:20,reason:'wrong_choice_count'});
 expect(d.new?.accepted).toBe(24);expect(d.new?.valid_batches).toBe(3);expect(d.new?.receipts.every(r=>r.expected_choice_count===8&&r.received_choice_count===8)).toBe(true);expect(d.new?.context_preserved).toBe(24);expect(d.new?.reported_neurons).toBe(12);expect(d.new?.neurons_per_accepted).toBe(.5);expect(d.clef?.status).toBe('reviewed');
});
test('provider quota, unknown usage, malformed arm B or wrong choice IDs stop later requests',async()=>{
 for(const kind of ['quota','unknown_usage','bad_B','wrong_B_id'] as const){let n=0;
  const d=await runBenchmark(env,async(_,init)=>{n++;const cs=cases(init);if(kind==='quota')return new Response('',{status:429});if(kind==='unknown_usage')return answer(valid(cs),null);if(n===2&&kind==='bad_B')return answer(cs.map(()=>[0,0,'review']));if(n===2&&kind==='wrong_B_id')return answer(valid(cs).map((t,i)=>i===0?[cs.length,t[1],t[2]]:t));return answer(valid(cs));});
  expect(n).toBe(kind==='bad_B'||kind==='wrong_B_id'?2:1);expect(d.clef).toBeNull();expect(d.status).toBe(kind==='bad_B'||kind==='wrong_B_id'?'new_arm_stopped':'old_arm_stopped');
 }
});

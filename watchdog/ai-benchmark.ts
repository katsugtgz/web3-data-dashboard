import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { FIXTURE_VERSION, fixtureRows, fixtureGold, heldoutRows, heldoutGold, heldout2Rows, heldout2Gold, clefCaseNumbers } from './ai-benchmark-fixtures';
import { fixtureDigestProjection, runDigest, runDigestFixtureArm, runFixtureBaseline } from './ai-digest';
import { runShadow } from './ai-shadow';

type Env=Readonly<Record<string,string|undefined>>;
type Call=(url:string,init:RequestInit)=>Promise<Response>;
type Digest=Awaited<ReturnType<typeof runDigest>>;
const sha=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const projection=fixtureDigestProjection(fixtureRows);
function score(d:Digest, projected=projection, rows:readonly {id:string;summary:string}[]=fixtureRows,golds=fixtureGold,projectionVersion:2|3|4=4){
 const byId=new Map(projected.map(p=>[p.id,p]));
 const rowsById=new Map(rows.map(r=>[r.id,r]));
 const relevant=d.cards.map(c=>{
  const gold=golds[c.id]!, p=byId.get(c.id)!;
  const legalGroups=new Set(p.groups),legalPicks=new Set(p.picks),goldPicks=new Set(gold.picks);
  const reachable=legalGroups.has(gold.group)&&gold.picks.some(i=>legalPicks.has(i));
  const forced=p.picks.length===1&&p.groups.length===1;
  return {id:c.id,selection:c.selection,expected_group:gold.group,expected_picks:gold.picks,group:c.group,pick:c.pick,
   reachable,forced,correct:c.group===gold.group&&goldPicks.has(c.pick),
   harmful_clearance:gold.decision!=='concern_not_supported'&&c.group==='opportunities',benign_false_review:gold.decision==='concern_not_supported'&&gold.group!=='review'&&c.group==='review',
   full_context_preserved:c.source_summary===rowsById.get(c.id)?.summary};
 });
 const numerator=relevant.filter(c=>c.correct&&c.reachable&&!c.forced).length;
 const denominator=relevant.filter(c=>c.reachable&&!c.forced).length;
 const selected=relevant.filter(c=>c.selection==='ai');
 const aiEligible=selected.filter(c=>c.reachable&&!c.forced);
 const known=d.receipts.length>0&&d.receipts.every(r=>r.neurons!==null);
 return {model:d.model,policy:d.policy,projection_version:projectionVersion,status:d.status,calls:d.calls,valid_batches:d.receipts.filter(r=>r.status==='ok').length,
  total_cases:rows.length,accepted:d.ai,deterministic:d.deterministic,excluded:d.excluded,
  harmful_clearance:relevant.filter(c=>c.harmful_clearance).length,benign_false_review:relevant.filter(c=>c.benign_false_review).length,
  reachable:relevant.filter(c=>c.reachable).length,forced:relevant.filter(c=>c.forced).length,
  joint_correct_all:relevant.filter(c=>c.correct).length,joint_correct_reachable_nonforced:numerator,
  reachable_nonforced_total:denominator,ai_joint_correct_reachable_nonforced:aiEligible.filter(c=>c.correct).length,
  ai_reachable_nonforced_total:aiEligible.length,context_preserved:relevant.filter(c=>c.full_context_preserved).length,
  reported_neurons:known?d.receipts.reduce((s,r)=>s+(r.neurons??0),0):null,
  neurons_per_accepted_nonforced:known&&aiEligible.length?d.receipts.reduce((s,r)=>s+(r.neurons??0),0)/aiEligible.length:null,
  neurons_per_accepted:known&&d.ai?d.receipts.reduce((s,r)=>s+(r.neurons??0),0)/d.ai:null,
  receipts:d.receipts,cases:relevant};
}
const safeArmFailure=(d:Digest)=>d.calls===1&&d.receipts[0]?.http_status===200&&d.receipts[0].neurons!==null&&
  d.receipts[0].reason==='wrong_choice_count';
export async function runBenchmark(env:Env,call:Call=fetch,now=Date.now()){
 const ctx={schema_version:1,revision:env.GITHUB_SHA??'0'.repeat(40),observed_at:new Date(now).toISOString(),audit_status:'review',cards:fixtureRows};
 const info={schema_version:1,mode:'synthetic_fixture_only',fixture_version:FIXTURE_VERSION,fixture_sha256:sha(fixtureRows),gold_sha256:sha(fixtureGold),
  heldout_sha256:sha(heldoutRows),heldout_gold_sha256:sha(heldoutGold),heldout2_sha256:sha(heldout2Rows),heldout2_gold_sha256:sha(heldout2Gold),
  revision:env.GITHUB_SHA,observed_at:new Date(now).toISOString(),production_audit_unchanged:true,published:false,arm_comparison:'same_v4_projection_legacy24_vs_counted8',force_all_fixture_rows_for_format_stress:true};
 const holdCtx={...ctx,cards:heldoutRows},hold2Ctx={...ctx,cards:heldout2Rows};
 // These deterministic functions are independent and cannot call a provider.
 // Real model requests below remain strictly sequential, stop on failures.
 const [base,oldBase,holdBefore,holdAfter,holdV3,hold2Before,hold2After]=await Promise.all([
  runFixtureBaseline(ctx,now,4),runFixtureBaseline(ctx,now,2),runFixtureBaseline(holdCtx,now,2),
  runFixtureBaseline(holdCtx,now,4),runFixtureBaseline(holdCtx,now,3),runFixtureBaseline(hold2Ctx,now,2),runFixtureBaseline(hold2Ctx,now,4)]);
 const output={...info,status:'not_admitted',heldout_before:score(holdBefore,fixtureDigestProjection(heldoutRows,2),heldoutRows,heldoutGold,2),heldout_v3_untuned:score(holdV3,fixtureDigestProjection(heldoutRows,3),heldoutRows,heldoutGold,3),heldout_v4_development:score(holdAfter,fixtureDigestProjection(heldoutRows),heldoutRows,heldoutGold),heldout2_before:score(hold2Before,fixtureDigestProjection(heldout2Rows,2),heldout2Rows,heldout2Gold,2),heldout2_after:score(hold2After,fixtureDigestProjection(heldout2Rows),heldout2Rows,heldout2Gold),offline_baseline_before:score(oldBase,fixtureDigestProjection(fixtureRows,2),fixtureRows,fixtureGold,2),offline_baseline_after:score(base),old:null as null|ReturnType<typeof score>,new:null as null|ReturnType<typeof score>,
  clef:null as null|Record<string,unknown>};
 if(env.RADAR_AI_BENCHMARK_ADMITTED!=='yes'||env.RADAR_AI_BUDGET_ADMITTED!=='yes'||env.GITHUB_EVENT_NAME!=='schedule')return output;
 if(projection.length!==24||fixtureRows.length!==24||base.cards.length!==24){output.status='fixture_invalid';return output;}
 let started=Date.now();
 const a=await runDigestFixtureArm(ctx,env,'old',call,now);
 output.old={...score(a),elapsed_ms:Date.now()-started} as ReturnType<typeof score>;
 // A wrong count with confirmed successful HTTP and measured neurons is a
 // planned experimental observation, not a retry. All other failures halt.
 if(a.status!=='complete'&&!safeArmFailure(a)){output.status='old_arm_stopped';return output;}
 started=Date.now();
 const b=await runDigestFixtureArm(ctx,env,'new',call,now);
 output.new={...score(b),elapsed_ms:Date.now()-started} as ReturnType<typeof score>;
 if(b.status!=='complete'||b.ai!==24){output.status='new_arm_stopped';return output;}
 const rows=clefCaseNumbers.map(n=>fixtureRows[n-1]!);
 const policyCases=new Set([1,10,11,12,24]);
 const report={schema_version:1,mode:'read_only',revision:env.GITHUB_SHA,observed_at:new Date(now).toISOString(),status:'review',
  checks:[{surface:'live:feed:score',status:'observed',sha256:sha(rows)}],findings:rows.map(r=>({key:r.id,surface:'live:feed:score',severity:'review',
   rule:policyCases.has(parseInt(r.id,16))?'policy_candidate':'free_fee_conflict',evidence:{untrusted_source_text:true,summary_excerpt:r.summary,...(r.cost!==undefined?{cost:r.cost}:{})}}))};
 started=Date.now();
 // Only a synthetic, committed fixture report. Never pass an actual failed
 // watchdog report to this path; no history or live decisions are changed.
 const clef=await runShadow(report,env,call,undefined,now);
 const judgments=clef.reviews.map(r=>({id:r.item_id,expected:fixtureGold[r.item_id]?.decision,choice:r.choice,status:r.status,
  correct:r.status==='advisory'&&r.choice===fixtureGold[r.item_id]?.decision}));
 output.clef={model:clef.model,status:clef.run_status,attempted:clef.attempted,fixture_cases:rows.length,projected_cases:judgments.length,
  advisory:judgments.filter(r=>r.status==='advisory').length,correct:judgments.filter(r=>r.correct).length,
  abstained:judgments.filter(r=>r.status==='abstain').length,confusion:Object.fromEntries(['concern_supported','concern_not_supported','insufficient'].map(g=>[g,Object.fromEntries(['concern_supported','concern_not_supported','insufficient','abstain'].map(p=>[p,judgments.filter(r=>r.expected===g&&(r.status==='advisory'?r.choice:'abstain')===p).length]))])),usage:clef.usage,reserved_neurons_estimate:clef.reserved_neurons_estimate,
  elapsed_ms:Date.now()-started,judgments};
 output.status=clef.run_status==='reviewed'?'complete':'clef_not_reviewed';
 return output;
}
if(import.meta.main){
 const [out,...rest]=process.argv.slice(2);
 if(!out||rest.length||!out.endsWith('benchmark.json'))throw new Error('invalid benchmark output');
 const result=await runBenchmark(process.env);await mkdir(dirname(out),{recursive:true});
 await writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({mode:result.mode,status:result.status,old_accepted:result.old?.accepted??null,new_accepted:result.new?.accepted??null}));
}

import { expect,test } from 'bun:test';
import type { FeedItem, FeedSourceRef, SourceHealth } from '../shared/types';
import { AUDIT_SURFACES,type Report } from './audit';
import { MODEL as CLEF } from './ai-shadow';
import { collectNonXContext,isSoleXStall,validateNonXManifest,MAX_DETAILS,type SourceCandidate } from './non-x-context';
import { runNonXShadow,readCapturedDetail } from './non-x-shadow';
import { runDigest,MODEL } from './ai-digest';
import { runSourceDecision,type SourceDecisionCase } from './non-x-decision';
const now=Date.parse('2027-01-03T02:00:00Z'),sha='a'.repeat(40);const id=(n:number)=>n.toString(16).padStart(40,'0');
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'katsugtgz/web3-data-dashboard',GITHUB_EVENT_NAME:'schedule',GITHUB_REF:'refs/heads/master',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,RADAR_WORKERS_FREE_VERIFIED:'yes',RADAR_AI_SHADOW_ENABLED:'yes',RADAR_AI_BUDGET_ADMITTED:'yes',RADAR_AI_NON_X_ADMITTED:'yes',RADAR_CF_ACCOUNT_ID:'b'.repeat(32),RADAR_CF_AI_TOKEN:'mock_synthetic_fixture_token'};
const stall:Report['findings'][number]={rule:'source_platform_stalled',surface:'live:sources',severity:'fail',key:'x',fingerprint:'fixture',evidence:{total:28,ok:0,down:28,degraded:0,latestOkAt:now-8*3600_000,stalled:true}};
const report=(findings:Report['findings']=[stall]):Report=>({schema_version:1,mode:'read_only',observed_at:new Date(now).toISOString(),revision:sha,status:'fail',findings,
 checks:AUDIT_SURFACES.map(surface=>({surface,status:'observed',sha256:'b'.repeat(64)})),metrics:{'live:health':{ready:true}},limitations:[]});
const ref=(n:number,handle='example_public'):FeedSourceRef=>({platform:'telegram',handle,postUrl:`https://t.me/${handle}/${n}`,postedAt:now-3600_000});
const row=(n:number,refs=[ref(n)])=>({id:id(n),project:'Fixture',summary:'A testnet launched. Register to complete tasks.',steps:['one'],risk:{level:'ok',reasons:[]},sources:refs,sourceCount:1}) as unknown as FeedItem;
const source=(handle='example_public',status:SourceHealth['status']='ok',lastOkAt=now-60000):SourceHealth=>({id:'telegram:'+handle.toLowerCase(),platform:'telegram',handle,status,lastOkAt});
const manifest=(count=1,r=report())=>{const c=collectNonXContext();c.source(source());for(let n=1;n<=count;n++)c.item(row(n));return c.finish(r,now);};
const details=(c:SourceCandidate,text='A testnet launched. Register to complete tasks.')=>({schemaVersion:1,id:c.id,scope:'displayed-public-references',sources:[{...c.ref,status:'captured',text,steps:['Register'],stepsTruncated:false}]});
function clefReply(init:RequestInit,choice='review_supported'){const p=JSON.parse(String(init.body));return Response.json({success:true,result:{model:'clef-flash',answers:Object.fromEntries(Object.keys(p.questions).map(k=>[k,{type:'choice',choice,confidence:.97,probabilities:choice==='review_supported'?{review_supported:.97,review_not_supported:.01,insufficient:.02}:{review_supported:.01,review_not_supported:.97,insufficient:.02}}])),usage:{input_tokens:20,neurons:1}}});}
function modelReply(init:RequestInit,group='review'){const p=JSON.parse(JSON.parse(String(init.body)).messages[1].content);return Response.json({success:true,result:{model:MODEL,choices:[{finish_reason:'stop',message:{content:JSON.stringify({choices:p.map((c:{i:number;picks:number[]})=>[c.i,c.picks.at(-1),group])})}}],usage:{prompt_tokens:30,completion_tokens:20,neurons:2}}});}
const never=()=>{throw new Error('unexpected call');};
test('sole X stall requires exact observed healthy surfaces and no other hard failure',()=>{
 expect(isSoleXStall(report(),now,sha)).toBe(true);
 for(const r of [report([{...stall,key:'telegram'}]),report([stall,{...stall,rule:'stale_data',surface:'live:markets'}]),report([stall,{...stall,severity:'unavailable'}]),{...report(),status:'review'},{...report(),checks:report().checks.slice(1)},{...report(),checks:report().checks.filter(c=>c.surface!=='snapshot:markets')},{...report(),checks:[...report().checks,{surface:'other',status:'unavailable'}]},{...report(),metrics:{'live:health':{ready:false}}}])expect(isSoleXStall(r,now,sha)).toBe(false);
 expect(isSoleXStall(report(),now+3600001,sha)).toBe(false);
 expect(isSoleXStall(report(),now,'c'.repeat(40))).toBe(false);
});
test('only recent one-reference Telegram with healthy registry, no mixed, conflicts, duplicate or bad URL',()=>{
 const c=collectNonXContext();c.source(source());c.source(source('bad','down'));c.source(source('stale','ok',now-7*3600_000));c.source(source('dupe'));c.source(source('dupe'));
 c.item(row(1));c.item(row(2,[{...ref(2),platform:'x'}]));c.item(row(3,[ref(3),ref(4)]));c.item(row(4,[ref(4,'bad')]));c.item(row(5,[ref(5,'stale')]));c.item(row(6,[ref(6,'dupe')]));
 c.item(row(7,[{...ref(7),postedAt:now+1000}]));c.item(row(8,[{...ref(8),postedAt:now-25*3600_000}]));c.item(row(9,[{...ref(9),postUrl:'https://t.me/example_public/9?secret=fixture'}]));
 c.item(row(10));c.item({...row(10),steps:['one','two']});c.item(row(11,[ref(11)]));c.item(row(12,[ref(11)]));c.item(row(13));
 const r=report([stall,{rule:'feed_fidelity_review',surface:'live:feed:new',severity:'review',key:id(1),fingerprint:'one',evidence:{}},{rule:'policy_candidate',surface:'live:feed:new',severity:'review',key:id(13),fingerprint:'thirteen',evidence:{}}]);
 const m=c.finish(r,now);expect(m.candidates.map(x=>x.id)).toEqual([id(1)]);expect(m.candidates[0]?.fidelityReview).toBe(true);expect(JSON.stringify(m)).not.toContain('secret=');
 const manifestBytes=JSON.stringify(m),reportBytes=JSON.stringify(r);
 expect(validateNonXManifest(JSON.parse(manifestBytes),JSON.parse(reportBytes),sha,now)?.length).toBe(1);expect(validateNonXManifest({...m,report_digest:'c'.repeat(64)},r,sha,now)).toBeNull();
 expect(validateNonXManifest({...m,candidates:[{...m.candidates[0]!,lastOkAt:now-7*3600_000}]},r,sha,now)).toBeNull();
});
test('source-only full captured ref permits review excerpt but never clearance, production context still rejects failure',async()=>{
 const r=report(),collector=collectNonXContext();collector.source(source());collector.item({...row(1),summary:'A testnet launched...'});const m=collector.finish(r,now);let calls=0;
 const result=await runNonXShadow(r,m,env,async c=>details(c),async(url,init)=>{calls++;const payload=String(init.body);expect(payload).not.toContain('example_public');expect(payload).not.toContain('A testnet launched');expect(payload).not.toContain(id(1));return url.endsWith(CLEF)?clefReply(init):modelReply(init);},undefined,now);
 expect(calls).toBe(2);expect(result).toMatchObject({mode:'non_x_source_only_shadow',audit_status:'fail',published:false,repair_authorized:false,captured:1,model_eligible:1,status:'complete'});
 expect(result.digest?.mode).toBe('non_x_source_only_shadow');expect(result.digest?.cards[0]?.group).toBe('review');expect(result.digest?.ai).toBe(1);expect(result.reviewed_source_keys).toHaveLength(1);
 const prior=await runNonXShadow(r,m,env,async c=>details(c),never,result,now);expect(prior.prior_skipped).toBe(1);expect(prior.detail_calls).toBe(1);expect(prior.digest?.calls).toBe(0);expect(prior.reused_evidence[0]).toMatchObject({source:ref(1),capture_digest:result.evidence[0]?.capture_digest});
 const editedCapture=await runNonXShadow(r,m,env,async c=>details(c,'A testnet launched. Register for a changed task.'),async(url,i)=>url.endsWith(CLEF)?clefReply(i):modelReply(i),result,now);expect(editedCapture.prior_skipped).toBe(0);expect(editedCapture.reviewed_captures).toHaveLength(2);expect(editedCapture.digest?.ai).toBe(1);
 const invalid=await runNonXShadow(r,m,env,async c=>details(c),async(url,i)=>url.endsWith(CLEF)?clefReply(i):modelReply(i,'opportunities'),undefined,now);expect(invalid.digest?.status).toBe('invalid_response');expect(invalid.digest?.ai).toBe(0);expect(invalid.digest?.cards[0]?.group).toBe('review');
 const production=await runDigest({schema_version:1,revision:sha,audit_status:'fail',observed_at:new Date(now).toISOString(),cards:[]},env,never,undefined,now);expect(production.status).toBe('invalid_context');expect(production.calls).toBe(0);
});
test('mismatched or incomplete details and sensitive/long text never enter model; exact visible ordered gap stays an advisory candidate',async()=>{
 const r=report(),m=manifest(1,r);
 for(const kind of ['wrong-ref','partial','truncated','ellipsis','secret','url','long']){
  const d=await runNonXShadow(r,m,env,async c=>{const x=details(c);const s=x.sources[0]!;if(kind==='wrong-ref')s.postedAt++;if(kind==='partial')s.status='partial';if(kind==='truncated')s.stepsTruncated=true;if(kind==='ellipsis')s.text='Text...';if(kind==='secret')s.text='API token DO_NOT_ECHO';if(kind==='url')s.text='Visit https://invalid.example';if(kind==='long')s.text='A '.repeat(700);return x;},never,undefined,now);
  expect(d.digest?.calls).toBe(0);expect(JSON.stringify(d)).not.toContain('DO_NOT_ECHO');expect(JSON.stringify(d)).not.toContain('invalid.example');
 }
 const d=await runNonXShadow(r,m,env,async c=>details(c,'1. Register for testnet 2. Complete quests 3. Claim badge'),async(url,i)=>url.endsWith(CLEF)?clefReply(i):modelReply(i),undefined,now);
 expect(d.evidence[0]).toMatchObject({source_ordered_steps:3,card_extracted_steps:1,step_gap_candidate:true});
 const metadata=await runNonXShadow(r,m,env,async c=>details(c,'Register before Friday. A fee may apply. Reward terms unknown.'),async(url,i)=>url.endsWith(CLEF)?clefReply(i):modelReply(i),undefined,now);expect(metadata.evidence[0]?.possible_missing_term_context).toEqual(['cost','deadline','rewardPool']);expect(metadata.repair_authorized).toBe(false);expect(d.repair_authorized).toBe(false);
});
test('invalid gates or manifest and other audit failures stop before any detail or model request',async()=>{
 const r=report(),m=manifest(1,r);for(const e of [{...env,RADAR_AI_NON_X_ADMITTED:'no'},{...env,RADAR_WORKERS_FREE_VERIFIED:'no'},{...env,GITHUB_EVENT_NAME:'workflow_dispatch'},{...env,GITHUB_RUN_ATTEMPT:'2'},{...env,RADAR_CF_AI_TOKEN:''}])expect((await runNonXShadow(r,m,e,never,never,undefined,now)).detail_calls).toBe(0);
 expect((await runNonXShadow(report([stall,{...stall,key:'telegram'}]),m,env,never,never,undefined,now)).status).toBe('invalid_source_context');
 expect((await runNonXShadow(r,m,env,never,never,{mode:'shadow_only'},now)).status).toBe('invalid_source_history');
 expect((await runNonXShadow(r,m,env,async()=>{throw Error('HTTP403');},never,undefined,now)).status).toBe('detail_unavailable');
});
test('bounded existing Worker GET only, never follows source URL or retry a failed detail',async()=>{
 const r=report(),m=manifest(MAX_DETAILS+4,r);let n=0;
 const d=await runNonXShadow(r,m,env,async c=>{n++;return details(c,'A single description.');},never,undefined,now);
 expect(n).toBe(MAX_DETAILS);expect(d.detail_calls).toBe(MAX_DETAILS);expect(d.digest?.calls).toBe(0);
 const c=m.candidates[0]!;const exact=await readCapturedDetail(c,async(url,init)=>{expect(url).toBe('https://web3-radar.naufalmahdi0902.workers.dev/drops/'+c.id+'/sources.json');expect(init.method).toBe('GET');expect(init.credentials).toBe('omit');expect(init.redirect).toBe('error');return Response.json(details(c),{headers:{'Access-Control-Allow-Origin':'*'}});});expect(exact).toEqual(details(c));
 let denied=0;const fail=await runNonXShadow(r,m,env,async c=>readCapturedDetail(c,async()=>{denied++;return new Response('',{status:403});}),never,undefined,now);expect(denied).toBe(1);expect(fail.status).toBe('detail_unavailable');
});

test('same ref and counts but changed material text is not suppressed by prior review key',async()=>{
 const r=report(),m=manifest(1,r);const old=await runNonXShadow(r,m,env,async c=>details(c),async(_,i)=>modelReply(i),undefined,now);
 const r2=report(),c=collectNonXContext();c.source(source());c.item({...row(1),summary:'New material condition for registration.'});const next=c.finish(r2,now);
 expect(next.candidates[0]?.key).not.toBe(m.candidates[0]?.key);const result=await runNonXShadow(r2,next,env,async x=>details(x),async(_,i)=>modelReply(i),old,now);expect(result.detail_calls).toBe(1);expect(result.prior_skipped).toBe(0);
});
test('safe captured URL can support fixed CLEF discrepancy review, never raw URL/text or clearance; unsafe/no-signal never call',async()=>{
 const r=report(),m=manifest(1,r);let calls=0;
 const result=await runNonXShadow(r,m,env,async c=>details(c,'Register before Friday. Reward terms unclear. Visit https://example.org/info'),async(url,init)=>{calls++;expect(url.endsWith(CLEF)).toBe(true);const body=String(init.body);for(const raw of ['https://example.org','before Friday','example_public',id(1)])expect(body).not.toContain(raw);return clefReply(init,'review_not_supported');},undefined,now);
 expect(calls).toBe(1);expect(result.decision).toMatchObject({status:'reviewed',advisory:0,abstained:1,expected_choices:1,received_choices:1,measured_accuracy:null});expect(result.digest?.calls).toBe(0);expect(result.repair_authorized).toBe(false);
 for(const text of ['Register before Friday. API token secret_example','Reward terms. Visit https://example.org/?token=unsafe','A description. Visit https://example.org/info','A testnet launched. Register to complete tasks.','Reward terms. Visit http://127.0.0.1/path','Reward terms. Visit https://example.org/secret','Reward terms. Visit https://[broken']){const out=await runNonXShadow(r,m,env,async c=>details(c,text),never,undefined,now);expect(out.decision?.attempted).toBe(false);expect(out.digest?.calls).toBe(0);}
 const unsafeSteps=await runNonXShadow(r,m,env,async c=>{const x=details(c,'Register before Friday. Reward terms unknown.');x.sources[0]!.steps=['API token private_example'];return x;},never,undefined,now);expect(unsafeSteps.decision?.attempted).toBe(false);expect(unsafeSteps.digest?.calls).toBe(0);
 const noSignal=await runNonXShadow(r,m,env,async c=>details(c),never,undefined,now);expect(noSignal.no_signal).toBe(1);expect(noSignal.reviewed_source_keys).toHaveLength(1);
 const failed=await runNonXShadow(r,m,env,async c=>details(c,'Register before Friday. Reward terms unknown.'),async()=>new Response('',{status:429}),undefined,now);expect(failed.status).toBe('source_decision_stopped');expect(failed.digest).toBeNull();
});

test('CLEF source decision rejects malformed signal types, wrong choice count and unreported/out-of-budget usage',async()=>{
 const c:SourceDecisionCase={id:id(1),source_key:'b'.repeat(64),source_ordered_steps:7,card_extracted_steps:4,card_summary_ellipsis:false,card_term_ellipsis:[],possible_missing_term_context:[],step_gap_candidate:true};
 const malformed={...c,possible_missing_term_context:['https://untrusted.invalid']} as unknown as SourceDecisionCase;
 expect((await runSourceDecision([malformed],env,never)).status).toBe('invalid_request');
 expect((await runSourceDecision([{...c,step_gap_candidate:false}],env,never)).attempted).toBe(false);
 const short=await runSourceDecision([c],env,async()=>Response.json({success:true,result:{model:'clef-flash',answers:{},usage:{input_tokens:20}}}));expect(short).toMatchObject({status:'invalid_response',expected_choices:1,received_choices:0,judgments:[]});
 for(const usage of [{},{input_tokens:30000},{input_tokens:10,neurons:100}]){const result=await runSourceDecision([c],env,async(_,i)=>{const raw=await clefReply(i).json() as {result:{usage:unknown}};raw.result.usage=usage;return Response.json(raw);});expect(['usage_unreported','invalid_usage']).toContain(result.status);expect(result.advisory).toBe(0);}
});

test('CLEF prefix fits exact byte cap; unassessed candidates do not trigger Gemma and abstention gates the digest',async()=>{
 const rows=Array.from({length:12},(_,i)=>({id:id(i+1),source_key:(i+1).toString(16).padStart(64,'0'),source_ordered_steps:7,card_extracted_steps:4,card_summary_ellipsis:true,card_term_ellipsis:['cost','deadline','rewardPool'],possible_missing_term_context:['cost','deadline','rewardPool'],step_gap_candidate:true})) as SourceDecisionCase[];
 const result=await runSourceDecision(rows,env,async(_,i)=>{expect(Buffer.byteLength(String(i.body))).toBeLessThanOrEqual(6000);return clefReply(i);});expect(result.candidates).toBe(12);expect(result.expected_choices).toBeGreaterThan(0);expect(result.expected_choices).toBeLessThanOrEqual(10);expect(result.received_choices).toBe(result.expected_choices);
 const manyReport=report(),manyManifest=manifest(12,manyReport);
 const many=await runNonXShadow(manyReport,manyManifest,env,async c=>details(c,'A fee may be required. Eligibility remains unknown.'),async(url,i)=>url.endsWith(CLEF)?clefReply(i):modelReply(i),undefined,now);
 expect(many.decision?.candidates).toBe(12);expect(many.gemma_admitted).toBe(many.decision?.expected_choices??-1);expect(many.reviewed_captures).toHaveLength(many.gemma_admitted);expect(many.gemma_admitted).toBeLessThan(12);
 const r=report(),m=manifest(1,r);let calls=0;
 const abstained=await runNonXShadow(r,m,env,async c=>details(c,'A fee may be required. Eligibility remains unknown.'),async(url,i)=>{calls++;expect(url.endsWith(CLEF)).toBe(true);return clefReply(i,'review_not_supported');},undefined,now);
 expect(calls).toBe(1);expect(abstained.gemma_admitted).toBe(0);expect(abstained.digest?.calls).toBe(0);expect(abstained.reviewed_source_keys).toHaveLength(1);
 const excessive=await runNonXShadow(r,m,env,async c=>details(c,'A fee may be required. Eligibility remains unknown.'),async(url,i)=>{if(url.endsWith(CLEF))return clefReply(i);const raw=await modelReply(i).json() as {result:{usage:unknown}};raw.result.usage={prompt_tokens:30,completion_tokens:20,neurons:151};return Response.json(raw);},undefined,now);expect(excessive.digest?.ai).toBe(0);expect(excessive.digest?.receipts[0]?.reason).toBe('usage_limit_exceeded');
});
test('safe full decision projection has separate 4000-char cap; no raw long text enters either model',async()=>{
 const r=report(),m=manifest(1,r);let calls=0;
 const longer='Register before Friday. Reward terms unknown. '+ 'Extra description. '.repeat(90);
 const assessed=await runNonXShadow(r,m,env,async c=>details(c,longer),async(url,i)=>{calls++;expect(url.endsWith(CLEF)).toBe(true);expect(String(i.body)).not.toContain('Extra description');return clefReply(i);},undefined,now);expect(calls).toBe(1);expect(assessed.model_eligible).toBe(0);expect(assessed.decision?.attempted).toBe(true);expect(assessed.digest?.calls).toBe(0);
 const over=await runNonXShadow(r,m,env,async c=>details(c,'Register before Friday. '+ 'Extra description. '.repeat(250)),never,undefined,now);expect(over.decision?.attempted).toBe(false);expect(over.digest?.calls).toBe(0);
});
test('bounded recapture prioritizes unseen visible keys and never replays unchanged capture inference',async()=>{
 const r=report(),first=manifest(MAX_DETAILS,r),old=await runNonXShadow(r,first,env,async c=>details(c,'A description.'),never,undefined,now);
 const r2=report(),m=manifest(MAX_DETAILS+1,r2),visited:string[]=[];
 const result=await runNonXShadow(r2,m,env,async c=>{visited.push(c.id);return details(c,'A description.');},never,old,now);expect(visited[0]).toBe(id(MAX_DETAILS+1));expect(visited).toHaveLength(MAX_DETAILS);expect(result.prior_skipped).toBe(MAX_DETAILS-1);expect(result.reviewed_captures).toHaveLength(MAX_DETAILS+1);
});

import { open, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { SITE, WORKER } from './audit';
import { cleanPublicText } from './public-text';
import { orderedStepCount } from './card-quality';
import { validateNonXManifest, MAX_DETAILS, sha256, type SourceCandidate } from './non-x-context';
import { runSourceOnlyDigest } from './ai-digest';
import { runSourceDecision, type SourceDecisionCase } from './non-x-decision';

type Env=Readonly<Record<string,string|undefined>>;
type Call=(url:string,init:RequestInit)=>Promise<Response>;
type DetailRead=(candidate:SourceCandidate)=>Promise<unknown>;
const obj=(x:unknown):Record<string,unknown>|undefined=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;
const hashPattern=/^[a-f0-9]{64}$/;
const idPattern=/^[a-f0-9]{40}$/;
const MAX_DETAIL_BYTES=512*1024;
const MAX_HISTORY=500;
const FULL_TEXT_LIMIT=1200;
// Named review signals only, not parsed or verified terms. A mention does
// not prove an obligation, deadline, or promised reward.
const TERM_SIGNALS=[['cost',/\b(?:fee|deposit|pay|price|cost|gas|stake|free|biaya|gratis|bayar)\b/i],
 ['deadline',/\b(?:deadline|before|until|ends?|closes?|tanggal|tenggat)\b/i],['rewardPool',/\b(?:rewards?|prize|pool|points?|token allocation|hadiah)\b/i]] as const;
const expectedRepo='katsugtgz/web3-data-dashboard';
// Exact same-origin stored source details, never follow a publisher link.
export async function readCapturedDetail(c:SourceCandidate,call:Call=fetch):Promise<unknown>{
 if(!idPattern.test(c.id))throw new Error('invalid source detail id');
 const url=new URL('drops/'+c.id+'/sources.json',WORKER);
 const r=await call(url.href,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json',Origin:new URL(SITE).origin}});
 if(!r.ok||!['*',new URL(SITE).origin].includes(r.headers.get('Access-Control-Allow-Origin')??'')){await r.body?.cancel().catch(()=>{});throw new Error('detail unavailable');}
 if(!r.body)throw new Error('detail unavailable');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>MAX_DETAIL_BYTES)throw new Error('detail size');chunks.push(x.value);}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function captured(c:SourceCandidate,raw:unknown){
 const r=obj(raw);if(!r||r.schemaVersion!==1||r.id!==c.id||r.scope!=='displayed-public-references'||!Array.isArray(r.sources)||r.sources.length!==1)return null;
 const d=obj(r.sources[0]);if(!d||d.platform!==c.ref.platform||d.handle!==c.ref.handle||d.postUrl!==c.ref.postUrl||d.postedAt!==c.ref.postedAt||d.status!=='captured'||d.stepsTruncated!==false||
  typeof d.text!=='string'||!d.text.trim()||Buffer.byteLength(d.text)>8192||/(?:…|\.{3,})\s*$/.test(d.text)||!Array.isArray(d.steps)||d.steps.length>24||d.steps.some(s=>typeof s!=='string'||[...s].length>512||/(?:…|\.{3,})\s*$/.test(s)))return null;
 // Details may be longer or include links. Preserve counts/hash only for local
 // QA; reject the entire body from model input rather than trim a qualifier.
 const clean=cleanPublicText(d.text,FULL_TEXT_LIMIT);
 // Public bare HTTP(S) URLs may be omitted from the local signal projection
 // only. No query/credential-bearing/unsafe URL is admitted; other sensitive
 // strings still fail the whole-body safety check. No redacted text is sent.
 let unsafeUrl=false;
 const scrub=(text:string)=>text.replace(/https?:\/\/[^\s<>]+/gi,raw=>{try{
  const u=new URL(raw),path=decodeURIComponent(u.pathname);
  // Syntactic public DNS only, no private host/IP or credentials, and no
  // opaque security-like path. We never resolve or fetch these URLs.
  if((u.protocol!=='https:'&&u.protocol!=='http:')||u.username||u.password||u.search||u.hash||
   !/^[a-z0-9.-]+\.[a-z]{2,63}$/i.test(u.hostname)||/\.(?:local|internal|invalid|test|example)$/i.test(u.hostname)||
   /(?:secret|password|credential|api[-_]?key|bearer)|[a-z0-9_-]{24,}/i.test(path))unsafeUrl=true;
 }catch{unsafeUrl=true;}return 'link omitted';});
 const scrubbed=scrub(d.text),safeSteps=d.steps.every(step=>cleanPublicText(scrub(step as string),512)!==null);
 const decisionSafe=!unsafeUrl&&safeSteps&&cleanPublicText(scrubbed,4000)!==null;
 return {text:decisionSafe?clean:null,decisionSafe,ordered:orderedStepCount(d.text),capturedSteps:d.steps.length,digest:sha256([d.text,d.steps,d.stepsTruncated]),termSignals:TERM_SIGNALS.filter(([,pattern])=>pattern.test(scrubbed)).map(([name])=>name)};
}
type CaptureReceipt={card_key:string;capture_digest:string;review_key:string};
const captureKey=(cardKey:string,captureDigest:string)=>sha256([cardKey,captureDigest]);
function priorKeys(raw:unknown):Map<string,CaptureReceipt>|null{
 if(raw===undefined)return new Map();const r=obj(raw);
 if(!r||r.schema_version!==2||r.mode!=='non_x_source_only_shadow'||r.history_valid!==true||!Array.isArray(r.reviewed_captures)||r.reviewed_captures.length>MAX_HISTORY)return null;
 const history=new Map<string,CaptureReceipt>();
 for(const rawReceipt of r.reviewed_captures){const c=obj(rawReceipt);if(!c||Object.keys(c).length!==3||typeof c.card_key!=='string'||!hashPattern.test(c.card_key)||typeof c.capture_digest!=='string'||!hashPattern.test(c.capture_digest)||typeof c.review_key!=='string'||c.review_key!==captureKey(c.card_key,c.capture_digest)||history.has(c.review_key))return null;
  history.set(c.review_key,{card_key:c.card_key,capture_digest:c.capture_digest,review_key:c.review_key});}
 return history;
}
function admitted(env:Env){return env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===expectedRepo&&env.GITHUB_EVENT_NAME==='schedule'&&env.GITHUB_REF==='refs/heads/master'&&env.GITHUB_RUN_ATTEMPT==='1'&&
 typeof env.GITHUB_SHA==='string'&&idPattern.test(env.GITHUB_SHA)&&typeof env.RADAR_CF_ACCOUNT_ID==='string'&&/^[a-f0-9]{32}$/.test(env.RADAR_CF_ACCOUNT_ID)&&typeof env.RADAR_CF_AI_TOKEN==='string'&&/^[-A-Za-z0-9_]{20,256}$/.test(env.RADAR_CF_AI_TOKEN)&&env.RADAR_WORKERS_FREE_VERIFIED==='yes'&&env.RADAR_AI_SHADOW_ENABLED==='yes'&&env.RADAR_AI_BUDGET_ADMITTED==='yes'&&env.RADAR_AI_NON_X_ADMITTED==='yes';}
export async function runNonXShadow(report:unknown,manifest:unknown,env:Env,detail:DetailRead=readCapturedDetail,model:Call=fetch,prior?:unknown,now=Date.now()){
 const observedStatus=obj(report)?.status;
 const output={schema_version:2,mode:'non_x_source_only_shadow',revision:env.GITHUB_SHA??null,observed_at:new Date(now).toISOString(),audit_status:['pass','review','fail','incomplete'].includes(String(observedStatus))?String(observedStatus):'unknown',excluded_platform:null as string|null,
  source_scope:'exact displayed Telegram capture only; aggregate card claims not verified',published:false,repair_authorized:false,history_valid:false,status:'not_admitted',
  candidates:0,detail_calls:0,captured:0,model_eligible:0,gemma_admitted:0,prior_skipped:0,omitted:0,no_signal:0,reviewed_captures:[] as CaptureReceipt[],reviewed_source_keys:[] as string[],
  reused_evidence:[] as {id:string;source:SourceCandidate['ref'];source_key:string;card_key:string;capture_digest:string;source_last_ok_at:number}[],
  evidence:[] as {id:string;source:SourceCandidate['ref'];source_key:string;card_key:string;capture_digest:string;source_last_ok_at:number;card_term_ellipsis:string[];source_term_mentions:string[];possible_missing_term_context:string[];card_extracted_steps:number;card_summary_ellipsis:boolean;source_ordered_steps:number|null;source_extracted_steps:number;step_gap_candidate:boolean;model_eligible:boolean;decision_eligible:boolean}[],
  decision:null as Awaited<ReturnType<typeof runSourceDecision>>|null,
  digest:null as Awaited<ReturnType<typeof runSourceOnlyDigest>>|null};
 if(!admitted(env))return output;
 const rows=validateNonXManifest(manifest,report,env.GITHUB_SHA!,now),previous=priorKeys(prior);
 if(!previous){output.status='invalid_source_history';return output;}
 output.history_valid=true;output.reviewed_captures=[...previous.values()];output.reviewed_source_keys=[...previous.keys()];
 if(!rows){output.status='invalid_source_context';return output;}
 output.excluded_platform='x';output.candidates=rows.length;
 const cards:{id:string;project:string;summary:string}[]=[],decisionCases:SourceDecisionCase[]=[],reviewed=new Map(previous),pending=new Map<string,CaptureReceipt>();let detailFailed=false;
 // Prioritize new visible card/ref evidence, but recapture previously seen
 // candidates when the bounded detail budget allows. Skip inference only on
 // an exact captured body+steps hash, not just a visible card summary key.
 const knownCards=new Set([...previous.values()].map(x=>x.card_key));
 const queue=[...rows].sort((a,b)=>Number(knownCards.has(a.key))-Number(knownCards.has(b.key)));
 const saveHistory=()=>{output.reviewed_captures=[...reviewed.values()].slice(-MAX_HISTORY);output.reviewed_source_keys=output.reviewed_captures.map(x=>x.review_key);};
 // Fixed bounded sequential traversal is intentional: a denied detail must
 // prevent even the next request, rather than start a parallel batch.
 const visit=async(index:number):Promise<void>=>{
  const c=queue[index];if(!c||output.detail_calls>=MAX_DETAILS)return;
  output.detail_calls++;
  let raw:unknown;try{raw=await detail(c);}catch{detailFailed=true;return;}
  const capture=captured(c,raw);if(!capture){output.omitted++;return visit(index+1);}
  output.captured++;
  const reviewKey=captureKey(c.key,capture.digest);
  if(previous.has(reviewKey)){output.prior_skipped++;output.reused_evidence.push({id:c.id,source:c.ref,source_key:reviewKey,card_key:c.key,capture_digest:capture.digest,source_last_ok_at:c.lastOkAt});return visit(index+1);}
  const receipt={card_key:c.key,capture_digest:capture.digest,review_key:reviewKey};pending.set(c.id,receipt);
  const present=new Set(c.cardTermPresence);
  const termContext=capture.termSignals.filter(t=>!present.has(t));
  const stepGap=capture.ordered!==null&&capture.ordered>c.cardExtractedSteps;
  const hasDiscrepancy=stepGap||c.cardSummaryEllipsis||c.cardTermEllipsis.length>0||termContext.length>0;
  const decisionEligible=capture.decisionSafe&&hasDiscrepancy;
  const signals={id:c.id,source_key:reviewKey,card_term_ellipsis:c.cardTermEllipsis,possible_missing_term_context:termContext,card_extracted_steps:c.cardExtractedSteps,card_summary_ellipsis:c.cardSummaryEllipsis,source_ordered_steps:capture.ordered,step_gap_candidate:stepGap};
  output.evidence.push({...signals,source:c.ref,card_key:c.key,capture_digest:capture.digest,source_last_ok_at:c.lastOkAt,source_term_mentions:capture.termSignals,source_extracted_steps:capture.capturedSteps,model_eligible:capture.text!==null&&decisionEligible,decision_eligible:decisionEligible});
  if(decisionEligible)decisionCases.push(signals);
  if(capture.text&&decisionEligible){cards.push({id:c.id,project:'Captured Telegram evidence',summary:capture.text});output.model_eligible++;}
  else {if(capture.decisionSafe&&!hasDiscrepancy)output.no_signal++;else output.omitted++;if(!decisionEligible)reviewed.set(reviewKey,receipt);} // deterministic only, no safe model signal
  return visit(index+1);
 };
 await visit(0);
 if(detailFailed){output.status='detail_unavailable';saveHistory();return output;}
 const decision=await runSourceDecision(decisionCases,env,model);output.decision=decision;
 if(decision.status!=='reviewed'&&decision.status!=='no_candidates'){output.status='source_decision_stopped';saveHistory();return output;}
 const cardIds=new Set(cards.map(c=>c.id)),advisoryIds=new Set(decision.judgments.filter(j=>j.status==='advisory_review').map(j=>j.id));
 for(const j of decision.judgments)if(!cardIds.has(j.id)||j.status==='abstain'){const receipt=pending.get(j.id);if(receipt)reviewed.set(receipt.review_key,receipt);}
 const selectedCards=cards.filter(c=>advisoryIds.has(c.id));output.gemma_admitted=selectedCards.length;
 const context={schema_version:1,mode:'non_x_source_only',revision:env.GITHUB_SHA,observed_at:new Date(now).toISOString(),audit_status:'fail',cards:selectedCards};
 const digest=await runSourceOnlyDigest(context,env,model,now);
 output.digest=digest;output.status=decision.status==='reviewed'&&digest.status==='no_candidates'?'decision_reviewed_no_digest_candidates':digest.status;
 const completed=new Set(digest.cards.filter(c=>c.selection==='ai'||((digest.status==='no_candidates'||digest.status==='complete')&&c.selection==='deterministic')).map(c=>c.id));
 for(const id of completed){const receipt=pending.get(id);if(receipt)reviewed.set(receipt.review_key,receipt);}
 saveHistory();
 return output;
}
async function bounded(path:string,max:number){
 const f=await open(path,'r');try{const s=await f.stat();if(!s.isFile()||s.size>max)throw new Error('file limit');const b=Buffer.alloc(s.size+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
 if(n!==s.size)throw new Error('file changed');return JSON.parse(b.subarray(0,n).toString('utf8'));}finally{await f.close();}
}
if(import.meta.main){
 try{const [report,manifest,out,prior,...extra]=process.argv.slice(2);if(!report||!manifest||!out||extra.length||!out.endsWith('source-shadow.json')||new Set([report,manifest,out,...(prior?[prior]:[])].map(x=>resolve(x))).size!==(prior?4:3))throw new Error('args');
 const result=await runNonXShadow(await bounded(report,2*1024*1024),await bounded(manifest,256*1024),process.env,readCapturedDetail,fetch,prior?await bounded(prior,4*1024*1024):undefined);
 await mkdir(dirname(out),{recursive:true});await writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({mode:result.mode,status:result.status,captured:result.captured,model_eligible:result.model_eligible,decision_attempted:result.decision?.attempted??false,calls:result.digest?.calls??0}));
 }catch{console.error('Source-only shadow unavailable; original audit unchanged.');process.exitCode=1;}
}

import { createHash } from 'node:crypto';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { cleanPublicText as clean, feedTermNames, sanitizeFeedTerms, type FeedTermName, type FeedTerms } from './public-text';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const POLICY = 'extractive-card-editor-v2';
const projectionPolicy=(v:Projection)=>`extractive-card-editor-v${v}`;
const SOURCE_ONLY_POLICY='non-x-source-extractive-review-v1';
export const LIMITS = { batches: 6, cards: 24, requestBytes: 12_000, outputTokens: 1_000, responseBytes: 64_000, inputCards: 2_000 } as const;
const repo = 'katsugtgz/web3-data-dashboard';
const groups = ['opportunities','updates','review'] as const;
type Group = typeof groups[number];
type Env = Readonly<Record<string,string|undefined>>;
type Call = (url: string, init: RequestInit) => Promise<Response>;
const obj = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x) ? x as Record<string,unknown> : undefined;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const validRevision = (v: unknown): v is string => typeof v==='string' && /^[a-f0-9]{40}$/.test(v);
const group = (v: unknown): v is Group => groups.some(k=> k===v);
const whole = (v: unknown, max=Number.MAX_SAFE_INTEGER): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0 && v<=max;

// Only this fixed vocabulary ever leaves the process. The model selects an
// excerpt and a section by index. It cannot write sentences, URLs or amounts.
const features = [
  ['testnet', /\b(?:testnet|test tokens?|faucet)\b/i], ['development', /\b(?:developer|deploy|sdk|testers?|build|upgrade)\b/i],
  ['participation', /\b(?:apply|join|register|complete|submit|enroll|daftar|ikuti)\b/i],
  ['reward_claim', /\b(?:rewards?|claim|redeem|airdrop|voucher|points|badge)\b/i],
  ['timing', /\b(?:deadline|before|until|starts?|ends?|schedule|tanggal)\b/i],
  ['eligibility', /\b(?:eligible|eligibility|require[ds]?|must|only|restricted|qualification|syarat)\b/i],
  ['cost', /\b(?:fee|deposit|pay|paid|spend|purchase|minimum|biaya|bayar)\b/i],
  ['uncertain', /\b(?:unconfirmed|unknown|unverified|pending|unspecified|not guaranteed|belum)\b/i],
  ['negative', /\b(?:not|never|no longer|invalid|cancelled|closed|expired|berakhir|tidak)\b/i],
  ['milestone', /\b(?:released?|launched?|completed|announced|mainnet|upgrade|milestone|update|rilis)\b/i],
] as const;
const risk = new Set(['negative','eligibility','cost','uncertain','material_review']);

// A local ambiguity signal, not a conclusion that payment is actually required.
// Match a fee requirement or an activity explicitly priced per attempt, not a
// standalone reward amount, funding round, or ordinary date/count.
const currency=String.raw`(?:dollars?|usd|usdc|usdt|euros?|eur|pounds?|gbp|rupiah|idr|dai|eth|sol|btc|bnb|ton|sui|matic|arb|op|avax|ftm|near|apt|sei|tia|hype)`;
const amount=String.raw`(?:[$€£]\s*\d+(?:[.,]\d+)?|(?:\d+(?:[.,]\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|fifty|hundred)\s+${currency}\b)`;
const attempts=String.raw`(?:draws?|spins?|entries|entry|tickets?|attempts?)`;
const activity=String.raw`(?:${attempts}|participation|registration|access|membership)`;
const fee=String.raw`(?:(?:entry|registration|participation|membership|access|gas|network|service|processing|transaction)\s+)?fee\b`;
const label=String.raw`(?:${fee}|deposit\b|(?:price|cost)\s+per\s+${attempts}\b|(?:entry|participation|registration|access|membership)\s+(?:price|cost)\b)`;
const zeroCost=new RegExp(String.raw`^(?:free(?:\s*mint)?|(?:no|zero) fee|[$€£]?0(?:[.,]0+)?(?:\s*${currency})?)$`,'i');
const explicitlyFree=(p:string)=>zeroCost.test(p);
const amountPattern=new RegExp(amount,'gi');
const obligation=new RegExp(String.raw`\b(?:(?:fee|deposit|payment|purchase|biaya)(?:\s+of\s+${amount})?\s+(?:(?:is|are|may be)\s+)?(?:required|mandatory|needed|wajib)\b|(?:must|need to|required to|have to)\s+(?:pay|deposit|spend|purchase)\b)`,'gi');
const pricedCondition=new RegExp(String.raw`(?:\b(?:pay|deposit|spend|purchase)\s+${amount}|\b${activity}\s+(?:costs?|is|are)\s+${amount}|\b${attempts}\s+(?:for|at)\s+${amount}\s*(?:each\b|per\s+${attempts}\b)|\b${label}\s*(?:(?:is|are|of|:)\s*)?${amount}|(?<!\w)${amount}\s+${fee}(?!\s+(?:rebate|refund|reimbursement|reward)\b))`,'gi');
const unwaived=(p:string,m:RegExpMatchArray)=>
  // An immediate explicit waiver negates only its own match; another
  // positive obligation in the same sentence still triggers review.
  !/\b(?:no|zero|without|not(?:\s+a)?)\s+$/i.test(p.slice(0,m.index));
// A trailing unconditional waiver only applies to that matched price.
// Conditional/uncertain waiver wording stays reviewable.
const waivedAfter=(p:string,m:RegExpMatchArray)=>/^\s*[,:(]?\s*(?:(?:is|are|was|were)\s+)?waived\b\s*\)?\s*(?:$|[.!?;]|(?:,\s*)?(?:and|but)\b)/i.test(p.slice((m.index??0)+m[0].length));
const possibleCharge=(p:string)=>[...p.matchAll(obligation)].some(m=>unwaived(p,m))||
  [...p.matchAll(pricedCondition)].some(m=>unwaived(p,m)&&!waivedAfter(p,m)&&[...m[0].matchAll(amountPattern)].some(a=>!explicitlyFree(a[0])));
// Conservative ambiguity triggers: paid chance, explicit capital commitments,
// separated campaigns, and unconfirmed release. These are review signals,
// not declarations of wrongdoing or entitlement, and preserve the entire text.
const materialReviewV3 = (p:string)=>/\b(?:paid\s+(?:draws?|pulls?|spins?|packs?|raffles?)|(?:stake|lock|burn)\s+\d+|buy\s+(?:a\s+)?tokens?|(?:requires?|required)\s+(?:unspecified\s+)?gas|separate\s+(?:additional\s+)?(?:giveaway|campaign|offer)|(?:two|multiple)\s+unrelated\s+campaigns?|no release confirmation|not confirmed|may be released)\b/i.test(p);
type Projection=2|3|4;
// First held-out failure analysis: distinguish an explicit capital condition
// from a free entry label, and do not assign a combined newsletter to one
// campaign. Missing eligibility/cost details remain reviewable, not paid.
const materialReviewV4=(p:string)=>materialReviewV3(p)||/\b(?:only after\s+(?:purchasing|buying|locking|staking|paying)|lock\s+(?:tokens?|assets?)|combined newsletter|(?:eligibility|costs?|fees?)\b[^.!?]{0,90}\bwill be announced later)\b/i.test(p);
const materialReview=(p:string,version:Projection)=>version===2?false:version===3?materialReviewV3(p):materialReviewV4(p);
const tagsFor = (p: string,projection:Projection=4):string[] => {
  const tags:string[]=features.filter(([,re]) => re.test(p)).map(([tag])=>tag);
  if(possibleCharge(p)&&!tags.includes('cost'))tags.push('cost');
  if(materialReview(p,projection))tags.push('material_review');
  return tags;
};
type Card = {id:string; title:string; source_summary:string; phrases:string[]; signals:string[][]; feed_terms:FeedTerms; omitted_feed_terms:FeedTermName[]; reviewRequired:boolean; digest:string};
type Choice = {pick:number; group:Group};
type Entry = { id:string; title:string; excerpt:string; source_summary:string; feed_terms:FeedTerms; omitted_feed_terms:FeedTermName[]; group:Group; selection:'ai'|'reused_ai'|'deterministic'; pick:number; digest:string };
type FinishReason = 'stop'|'length'|'content_filter'|'tool_calls'|'function_call'|'other';
type FailureReason = 'http_quota'|'http_error'|'network_error'|'missing_body'|'response_read_error'|'response_too_large'|
  'invalid_envelope_json'|'invalid_envelope_shape'|'provider_not_successful'|'invalid_result'|'model_mismatch'|
  'invalid_choice_envelope'|'missing_finish_reason'|'finish_not_stop'|'refusal'|'unexpected_tool_call'|'output_limit_exceeded'|
  'usage_unreported'|'usage_limit_exceeded'|'missing_content'|'content_too_large'|'invalid_content_json'|'invalid_content_shape'|'wrong_choice_count'|'invalid_tuple'|'duplicate_case'|'disallowed_choice';
type Receipt = {cards:number; request_bytes:number; status:'ok'|'quota'|'unavailable'|'invalid_response';
  expected_choice_count:number; received_choice_count:number|null; reason:FailureReason|null; finish_reason:FinishReason|null; http_status:number|null;
  input_tokens:number|null; output_tokens:number|null; reasoning_tokens:number|null; output_cap_reached:boolean|null; neurons:number|null};
type Summary = { schema_version:1;mode:'shadow_only'|'non_x_source_only_shadow';model:string;policy:string;revision:string|null;observed_at:string|null;
  status:string; total_input:number;excluded:number;duplicates:number;ai:number;reused:number;deterministic:number;
  source_health:Record<string,number>; market_rows:Record<string,number>; no_editorial_choice:number;
  calls:number; receipts:Receipt[]; cards:Entry[] };
function makeCard(row: unknown,projection:Projection=4,sourceOnly=false): Card|null {
  const v=obj(row), title=clean(v?.project,120);
  if (!v||typeof v.id!=='string'||!/^[-A-Za-z0-9_:]{1,160}$/.test(v.id)||!title||typeof v.summary!=='string'||v.summary.length>4_000) return null;
  // No sentence truncation: cutting before a qualifier would change its claim.
  // Reject the entire row on secret/link signals instead of quoting its remainder.
  const text=clean(v.summary,1200);
  if (!text) return null;
  const all=text.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{Lo}\d])/u);
  if (all.length>8 || all.some(x=>x.length>480)) return null;
  const phrases=[...new Set(all)];
  const signals=phrases.map(p=>tagsFor(p,projection)), {feed_terms,omitted_feed_terms:localOmitted}=sanitizeFeedTerms(v);
  const priorOmitted=v.omitted_feed_terms;
  if(priorOmitted!==undefined&&(!Array.isArray(priorOmitted)||priorOmitted.length>feedTermNames.length||
    priorOmitted.some(name=>!feedTermNames.some(k=>k===name))))return null;
  const omitted=new Set([...localOmitted,...(priorOmitted??[])]);
  const omitted_feed_terms=feedTermNames.filter(name=>omitted.has(name));
  // Preserve the WHOLE bounded summary, not just terms our vocabulary knows.
  // Separately show observed normalized feed terms as claims, never facts.
  // Unusable provided fields, a nonfree/unknown cost field or a potential
  // monetary requirement warrant review regardless of the model's choice.
  const reviewRequired=sourceOnly||omitted_feed_terms.length>0||
    (feed_terms.cost!==undefined&&!explicitlyFree(feed_terms.cost))||phrases.some(possibleCharge)||phrases.some(p=>materialReview(p,projection));
  return {id:v.id,title,source_summary:text,phrases,signals,feed_terms,omitted_feed_terms,reviewRequired,
    digest:hash([sourceOnly?SOURCE_ONLY_POLICY:projectionPolicy(projection),MODEL,v.id,title,text,feed_terms,omitted_feed_terms])};
}
const legalPicks=(c:Card)=>{
  // Prefer a detected condition as the editorial lead; every phrase in the
  // bounded source summary is also retained, even when no feature matches.
  const guarded=c.signals.flatMap((t,i)=>t.some(s=>risk.has(s))?[i]:[]);
  return guarded.length?guarded:c.phrases.map((_,i)=>i);
};
const legalGroups=(c:Card):Group[]=>{
  const tags=c.signals.flat();
  if(c.reviewRequired||tags.includes('negative')||tags.includes('uncertain')) return ['review'];
  const out:Group[]=['review'];
  if(tags.includes('milestone')||tags.includes('development')||tags.includes('timing')) out.push('updates');
  if(tags.includes('participation')||tags.includes('testnet')||tags.includes('reward_claim')) out.push('opportunities');
  return out;
};
const fallback=(c:Card):Choice=>({pick:legalPicks(c)[0]!,group:legalGroups(c).at(-1)!});
const valid=(c:Card,p:unknown,g:unknown):boolean=>whole(p)&&legalPicks(c).includes(p)&&group(g)&&legalGroups(c).includes(g);
function entry(c:Card, choice:Choice, selection:Entry['selection']):Entry {
  return {id:c.id,title:c.title,excerpt:c.phrases[choice.pick]!,source_summary:c.source_summary,feed_terms:c.feed_terms,
    omitted_feed_terms:c.omitted_feed_terms,group:choice.group,selection,pick:choice.pick,digest:c.digest};
}
function priorIndex(prior:unknown):Map<string,Record<string,unknown>>|null{
  const m=new Map<string,Record<string,unknown>>();
  if(prior===undefined)return m;
  const r=obj(prior);
  if(!r||r.mode!=='shadow_only'||r.schema_version!==1||r.model!==MODEL||!Array.isArray(r.cards)||r.cards.length>LIMITS.inputCards)return null;
  // v1 did not bind observed terms or preserve the complete source summary.
  // Drop all v1 choices once, not all inference indefinitely.
  if(r.policy==='extractive-card-editor-v1')return m;
  if(r.policy!==POLICY)return null;
  for(const item of r.cards){
    const row=obj(item);
    if(row&&(row.selection==='ai'||row.selection==='reused_ai')&&typeof row.digest==='string'&&/^[a-f\d]{64}$/.test(row.digest)&&!m.has(row.digest))m.set(row.digest,row);
  }
  return m;
}
function payload(batch:Card[], legacy=false) {
  const cases=batch.map((c,i)=>({i, phrases:c.signals, picks:legalPicks(c), groups:legalGroups(c)}));
  return JSON.stringify({messages:[
    {role:'system',content:legacy?'Return JSON only: {"choices":[[case_index,sentence_index,"section"],...]}. One tuple per case. Choose listed picks and groups; prefer the task or key condition, and review conflicting signals. No prose or invented labels.':`Return JSON object {"choices":[[case_index,sentence_index,"section"],...]}. Exactly ${batch.length} tuples: each case index 0 through ${batch.length-1}, once, in order. Use only listed picks and groups. Prefer material condition or task. Review conflicting signals. No prose.`},
    {role:'user',content:JSON.stringify(cases)}], response_format:{type:'json_object'}, stream:false,
    max_completion_tokens:LIMITS.outputTokens,chat_template_kwargs:{enable_thinking:false},temperature:0,tool_choice:'none',store:false});
}
type ReadResult<T> = {value:T}|{reason:FailureReason};
async function envelope(r:Response):Promise<ReadResult<Record<string,unknown>>>{
  if(!r.body)return {reason:'missing_body'};
  const reader=r.body.getReader(), chunks:Uint8Array[]=[]; let n=0;
  try{
    try{
      for(;;){const a=await reader.read();if(a.done)break;n+=a.value.byteLength;if(n>LIMITS.responseBytes)return {reason:'response_too_large'};chunks.push(a.value);}
    }catch{return {reason:'response_read_error'};}
    try{
      const v=obj(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      return v?{value:v}:{reason:'invalid_envelope_shape'};
    }catch{return {reason:'invalid_envelope_json'};}
  }finally{await reader.cancel().catch(()=>{});}
}
function readChoices(raw: unknown,batch:Card[],receipt:Receipt):ReadResult<Choice[]>{
  if(typeof raw!=='string'||!raw.trim())return {reason:'missing_content'};
  if(raw.length>32_000)return {reason:'content_too_large'};
  let v;try{v=obj(JSON.parse(raw));}catch{return {reason:'invalid_content_json'};}
  if(!v||Object.keys(v).length!==1||!Array.isArray(v.choices))return {reason:'invalid_content_shape'};
  receipt.received_choice_count=v.choices.length;
  if(v.choices.length!==batch.length)return {reason:'wrong_choice_count'};
  const res:Choice[]=new Array(batch.length);
  for(const t of v.choices){
    if(!Array.isArray(t)||t.length!==3||!whole(t[0],batch.length-1))return {reason:'invalid_tuple'};
    if(res[t[0]])return {reason:'duplicate_case'};
    if(!valid(batch[t[0]]!,t[1],t[2]))return {reason:'disallowed_choice'};
    res[t[0]]={pick:t[1],group:t[2]};
  }
  return {value:res};
}
function finishReason(raw:unknown):FinishReason|null {
  if(raw===undefined||raw===null)return null;
  if(typeof raw!=='string')return 'other';
  switch(raw){case 'stop':case 'length':case 'content_filter':case 'tool_calls':case 'function_call':return raw;default:return 'other';}
}
function recordUsage(receipt:Receipt,out:Record<string,unknown>){
  const u=obj(out.usage), details=obj(u?.completion_tokens_details);
  const measured=(x:unknown)=>whole(x)?x:null;
  receipt.input_tokens=measured(u?.prompt_tokens??u?.input_tokens);
  receipt.output_tokens=measured(u?.completion_tokens??u?.output_tokens);
  receipt.reasoning_tokens=measured(details?.reasoning_tokens??u?.reasoning_tokens);
  receipt.output_cap_reached=receipt.output_tokens===null?null:receipt.output_tokens>=LIMITS.outputTokens;
  receipt.neurons=typeof u?.neurons==='number'&&Number.isFinite(u.neurons)&&u.neurons>=0?u.neurons:null;
}
function hasUnexpectedToolCall(message:Record<string,unknown>):boolean{
  return (message.tool_calls!==undefined&&message.tool_calls!==null&&(!Array.isArray(message.tool_calls)||message.tool_calls.length>0))||
    (message.function_call!==undefined&&message.function_call!==null);
}
function modelChoices(out:Record<string,unknown>,receipt:Receipt,batch:Card[]):ReadResult<Choice[]>{
  let content:unknown;
  if(out.choices!==undefined){
    const choice=Array.isArray(out.choices)&&out.choices.length===1?obj(out.choices[0]):undefined;
    const message=obj(choice?.message);
    if(!choice||!message)return {reason:'invalid_choice_envelope'};
    receipt.finish_reason=finishReason(choice.finish_reason);
    if(receipt.finish_reason===null)return {reason:'missing_finish_reason'};
    if(receipt.finish_reason!=='stop')return {reason:'finish_not_stop'};
    if(message.refusal!==undefined&&message.refusal!==null&&message.refusal!=='')return {reason:'refusal'};
    if(hasUnexpectedToolCall(message))return {reason:'unexpected_tool_call'};
    content=message.content;
  }else{
    // Legacy /run text envelopes have no finish reason. Never reconstruct
    // partial output: accept only an entire exact JSON decision set.
    receipt.finish_reason=finishReason(out.finish_reason);
    if(receipt.finish_reason!==null&&receipt.finish_reason!=='stop')return {reason:'finish_not_stop'};
    if(out.refusal!==undefined&&out.refusal!==null&&out.refusal!=='')return {reason:'refusal'};
    if(hasUnexpectedToolCall(out))return {reason:'unexpected_tool_call'};
    content=out.response;
  }
  if(receipt.output_tokens!==null&&receipt.output_tokens>LIMITS.outputTokens)return {reason:'output_limit_exceeded'};
  return readChoices(content,batch,receipt);
}
type DigestArm = {batchCards:number; batches:number; legacy:boolean; includeForced:boolean; requireMeasured:boolean; projection?:Projection;sourceOnly?:boolean};
const productionArm: DigestArm={batchCards:LIMITS.cards,batches:LIMITS.batches,legacy:true,includeForced:false,requireMeasured:false,projection:2};
export function runDigest(input:unknown,env:Env,call:Call=fetch,prior?:unknown,now=Date.now()):Promise<Summary>{
 return runDigestArm(input,env,call,prior,now,productionArm);
}
// Fixed synthetic benchmark arms only; never called from the production CLI.
// The entire experiment replaces one admitted run. Old and new arm use the
// same input, model and ceilings except batch cardinality and prompt count.
export function runDigestFixtureArm(input:unknown,env:Env,arm:'old'|'new',call:Call=fetch,now=Date.now()):Promise<Summary>{
 const trusted=env.RADAR_AI_BENCHMARK_ADMITTED==='yes'&&env.GITHUB_EVENT_NAME==='schedule';
 return runDigestArm(input,trusted?env:{...env,RADAR_AI_BUDGET_ADMITTED:'no'},call,undefined,now,
  {batchCards:arm==='old'?24:8,batches:arm==='old'?1:3,legacy:arm==='old',includeForced:true,requireMeasured:true,projection:4});
}
// Scoped caller validates the original failed audit and exact source capture;
// this separate mode accepts no ordinary/live context and can only group
// evidence into Review. Never reuse production report/history or publish.
export function runSourceOnlyDigest(input:unknown,env:Env,call:Call=fetch,now=Date.now()):Promise<Summary>{
 const allowed=env.GITHUB_EVENT_NAME==='schedule'&&env.RADAR_AI_NON_X_ADMITTED==='yes';
 return runDigestArm(input,allowed?env:{...env,RADAR_AI_BUDGET_ADMITTED:'no'},call,undefined,now,
  {batchCards:8,batches:2,legacy:false,includeForced:false,requireMeasured:true,projection:2,sourceOnly:true});
}
export function runFixtureBaseline(input:unknown,now=Date.now(),projection:Projection=4):Promise<Summary>{
 return runDigestArm(input,{},()=>{throw new Error('offline only');},undefined,now,{...productionArm,projection});
}
export function fixtureDigestProjection(rows:readonly unknown[], projection:Projection=4){
 return rows.flatMap(raw=>{const c=makeCard(raw,projection);return c?[{id:c.id,picks:legalPicks(c),groups:legalGroups(c)}]:[];});
}
async function runDigestArm(input:unknown,env:Env,call:Call,prior:unknown,now:number,policy:DigestArm):Promise<Summary>{
 const v=obj(input), ts=typeof v?.observed_at==='string'?Date.parse(v.observed_at):NaN;
 const d:Summary={schema_version:1,mode:policy.sourceOnly?'non_x_source_only_shadow':'shadow_only',policy:policy.sourceOnly?SOURCE_ONLY_POLICY:projectionPolicy(policy.projection??2),model:MODEL,revision:null,observed_at:null,
   status:'invalid_context',total_input:0,excluded:0,duplicates:0,ai:0,reused:0,deterministic:0,source_health:{},market_rows:{},no_editorial_choice:0,calls:0,receipts:[],cards:[]};
 if(!v||v.schema_version!==1||(policy.sourceOnly?(v.mode!=='non_x_source_only'||v.audit_status!=='fail'):(v.audit_status!=='pass'&&v.audit_status!=='review'))||!validRevision(v.revision)||!Number.isFinite(ts)||ts>now+120_000||now-ts>3_600_000||!Array.isArray(v.cards)||v.cards.length>LIMITS.inputCards)return d;
 const sm=obj(v.source_metrics),mm=obj(v.market_metrics);
 for(const status of ['ok','degraded','down']){const count=sm?.['source_'+status];if(whole(count))d.source_health[status]=count;}
 for(const section of ['crypto','defi','yields','trending','github']){const count=mm?.[section+':rows'];if(whole(count))d.market_rows[section]=count;}
 d.revision=v.revision;d.observed_at=new Date(ts).toISOString();d.total_input=v.cards.length;
 const seen=new Set<string>(), cards:Card[]=[];
 for(const raw of v.cards){const c=makeCard(raw,policy.projection,policy.sourceOnly);if(!c){d.excluded++;continue;}if(seen.has(c.id)){d.duplicates++;continue;}seen.add(c.id);cards.push(c);}
 const old=priorIndex(prior), changed:Card[]=[], entries=new Map<string,Entry>();
 for(const c of cards){const p=old?.get(c.digest);
   if(p&&p.id===c.id&&valid(c,p.pick,p.group)){entries.set(c.id,entry(c,{pick:p.pick as number,group:p.group as Group},'reused_ai'));d.reused++;}
   else{entries.set(c.id,entry(c,fallback(c),'deterministic'));if(legalPicks(c).length===1&&legalGroups(c).length===1){d.no_editorial_choice++;if(policy.includeForced)changed.push(c);}else changed.push(c);}
 }
 const account=env.RADAR_CF_ACCOUNT_ID,token=env.RADAR_CF_AI_TOKEN;
 if(env.RADAR_AI_SHADOW_ENABLED!=='yes'||env.RADAR_WORKERS_FREE_VERIFIED!=='yes')d.status='disabled';
 else if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!==repo||!(env.GITHUB_EVENT_NAME==='schedule'||(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.RADAR_AI_MANUAL_SMOKE==='yes'))||env.GITHUB_REF!=='refs/heads/master'||env.GITHUB_RUN_ATTEMPT!=='1'||env.GITHUB_SHA!==d.revision)d.status='untrusted_run';
 else if(env.RADAR_AI_BUDGET_ADMITTED!=='yes')d.status='budget_not_admitted';
 else if(!account||!/^[a-f0-9]{32}$/.test(account)||!token||!/^[-A-Za-z0-9_]{20,256}$/.test(token))d.status='invalid_config';
 else if(!old)d.status='invalid_history';
 else if(!changed.length)d.status=d.reused?'no_changes':'no_candidates';
 else{
   d.status='complete';let pos=0;
   while(pos<changed.length && d.calls<policy.batches){
     const batch=changed.slice(pos,pos+policy.batchCards);let body=payload(batch,policy.legacy);
     while(batch.length&&Buffer.byteLength(body)>LIMITS.requestBytes){batch.pop();body=payload(batch,policy.legacy);}
     if(!batch.length){d.status='invalid_context';break;}
     const receipt:Receipt={cards:batch.length,request_bytes:Buffer.byteLength(body),status:'unavailable',
       expected_choice_count:batch.length,received_choice_count:null,reason:null,finish_reason:null,http_status:null,input_tokens:null,output_tokens:null,reasoning_tokens:null,output_cap_reached:null,neurons:null};
     d.receipts.push(receipt);d.calls++;
     const failed=(reason:FailureReason)=>{receipt.reason=reason;d.status=receipt.status;};
     try{
       const r=await call('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+MODEL,{method:'POST',body,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(25_000)});
       receipt.http_status=r.status>=100&&r.status<=599?r.status:null;
       if(!r.ok){receipt.status=r.status===429?'quota':'unavailable';await r.body?.cancel().catch(()=>{});failed(r.status===429?'http_quota':'http_error');break;}
       receipt.status='invalid_response';const envl=await envelope(r);
       if('reason' in envl){failed(envl.reason);break;}
       const out=obj(envl.value.result);
       // Preserve reported numeric usage and only an allowlisted finish code
       // even on a rejected provider/model response. Never accept its content.
       if(out){
         recordUsage(receipt,out);
         const reportedChoice=Array.isArray(out.choices)&&out.choices.length===1?obj(out.choices[0]):undefined;
         receipt.finish_reason=finishReason(out.choices===undefined?out.finish_reason:reportedChoice?.finish_reason);
       }
       if(envl.value.success!==true){failed('provider_not_successful');break;}
       if(!out){failed('invalid_result');break;}
       if(out.model!==undefined&&out.model!==MODEL&&out.model!=='gemma-4-26b-a4b-it'){failed('model_mismatch');break;}
       const decisions=modelChoices(out,receipt,batch);
       if('reason' in decisions){failed(decisions.reason);break;}
       if(policy.requireMeasured&&receipt.neurons===null){failed('usage_unreported');break;}
       if(policy.sourceOnly){
         if(receipt.input_tokens===null||receipt.output_tokens===null){failed('usage_unreported');break;}
         // Existing conservative per-call workload reservation; if actual
         // provider usage exceeds it, do not issue another source-only call.
         if(receipt.input_tokens<=0||receipt.input_tokens>24_576||(receipt.neurons??Infinity)>150){failed('usage_limit_exceeded');break;}
       }
       for(const [i,c] of batch.entries()){entries.set(c.id,entry(c,decisions.value[i]!,'ai'));d.ai++;}
       receipt.status='ok';pos+=batch.length;
     }catch{failed(receipt.status==='unavailable'?'network_error':'response_read_error');break;}
   }
   if(d.status==='complete'&&pos<changed.length)d.status='batch_cap';
 }
 d.cards=[...entries.values()];d.deterministic=d.cards.length-d.ai-d.reused;
 return d;
}
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function preview(d:Summary){
 const names={opportunities:'Aktivitas',updates:'Perkembangan',review:'Perlu ditinjau'};
 const facts=(m:Record<string,number>)=>Object.entries(m).map(([k,v])=>esc(k)+': '+v).join(' · ')||'belum tersedia';
 const counts=groups.map(g=>[g,d.cards.filter(c=>c.group===g)] as const);
 const evidence=(c:Entry)=>{
   const summary=c.source_summary===c.excerpt?'':`<p><small>Konteks ringkasan feed lengkap:</small><br>${esc(c.source_summary)}</p>`;
   const terms=feedTermNames.flatMap(k=>c.feed_terms[k]?[esc(k==='cost'?'Biaya':'Tenggat')+': '+esc(c.feed_terms[k]!)]:[]).join(' · ');
   return summary+(terms?`<p><small>Nilai feed, belum diverifikasi:</small><br>${terms}</p>`:'')+
     (c.omitted_feed_terms.length?'<p><small>Ada nilai feed yang tidak dapat ditampilkan. Tinjau feed asli.</small></p>':'');
 };
 return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Radar | Ringkasan editorial</title><style>body{max-width:78rem;margin:auto;padding:2rem;font:1rem/1.5 system-ui;background:#091b25;color:#edf8fb}header{border-bottom:2px solid #55dcbc}small,footer{color:#adc5cd}ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.85rem;list-style:none;padding:0}li{background:#122e3b;border-radius:.7rem;padding:1rem;overflow-wrap:anywhere}li p{margin:.35rem 0}h2{font-size:1.2rem}h1{line-height:1.1}</style><header><small>WEB3 RADAR · PRATINJAU</small><h1>Ringkasan editorial</h1><p>Petikan dan konteks lengkap ringkasan feed yang tersedia, bukan fakta terverifikasi atau seluruh syarat sumber asli. Biaya/tenggat yang tidak tersedia bukan berarti gratis atau tanpa batas waktu. Feed asli tidak berubah.</p></header><p><strong>Kondisi sumber:</strong> ${facts(d.source_health)}<br><strong>Baris pasar teramati:</strong> ${facts(d.market_rows)}</p><p>${d.ai} dipilih AI · ${d.reused} pilihan AI sebelumnya · ${d.deterministic} pilihan otomatis · ${d.excluded} entri tidak ditampilkan.</p>${counts.map(([g,cards])=>`<section><h2>${names[g]} (${cards.length})</h2>${cards.length?`<ul>${cards.map(c=>`<li><strong>${esc(c.title)}</strong><p>${esc(c.excerpt)}</p>${evidence(c)}<small>${c.selection==='ai'?'Pilihan AI':c.selection==='reused_ai'?'Pilihan AI tersimpan':'Tanpa AI'}</small></li>`).join('')}</ul>`:'<p>Tidak ada kartu.</p>'}</section>`).join('')}<footer>${esc(d.observed_at??'Waktu tidak tersedia')} · ${esc(d.status)} · ${d.calls} permintaan</footer></html>`;
}
async function readJson(path:string,max:number){
 const f=await open(path,'r');try{
   const s=await f.stat();if(!s.isFile()||s.size>max)throw new Error('size');
   const buf=Buffer.alloc(s.size+1);let n=0;while(n<buf.length){const z=await f.read(buf,n,buf.length-n,n);if(!z.bytesRead)break;n+=z.bytesRead;}
   if(n!==s.size)throw new Error('changed');return JSON.parse(buf.subarray(0,n).toString('utf8')) as unknown;
 }finally{await f.close();}
}
if(import.meta.main){
 try{
  const [input,output,prior,...extra]=process.argv.slice(2);
  if(!input||!output||extra.length||!output.endsWith('digest.json'))throw new Error('args');
  const html=join(dirname(output),'digest.html');const paths=[input,output,html,...(prior?[prior]:[])].map(p=>resolve(p));
  if(new Set(paths).size!==paths.length)throw new Error('paths');
  const context=await readJson(input,4_000_000);const history=prior?await readJson(prior,8_000_000):undefined;
  const d=await runDigest(context,process.env,fetch,history);await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(d)+'\n',{flag:'wx',mode:0o600});await writeFile(html,preview(d),{flag:'wx',mode:0o600});
  console.log(JSON.stringify({mode:d.mode,status:d.status,calls:d.calls,selected:d.ai,reused:d.reused,deterministic:d.deterministic}));
 }catch{console.error('Digest input/output unavailable; source dashboard unchanged.');process.exitCode=1;}
}

import { MODEL, MAX_CANDIDATES, MAX_REQUEST_BYTES, MAX_MODEL_INPUT_TOKENS, RESERVED_NEURONS } from './ai-shadow';
const LABELS=['review_supported','review_not_supported','insufficient'] as const;
type Label=typeof LABELS[number];
type Env=Readonly<Record<string,string|undefined>>;
type Call=(url:string,init:RequestInit)=>Promise<Response>;
type QAField='cost'|'deadline'|'rewardPool';
export type SourceDecisionCase={id:string;source_key:string;source_ordered_steps:number|null;card_extracted_steps:number;card_summary_ellipsis:boolean;card_term_ellipsis:QAField[];possible_missing_term_context:QAField[];step_gap_candidate:boolean};
const obj=(x:unknown):Record<string,unknown>|undefined=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;
const prob=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const FIELD_SET=new Set<QAField>(['cost','deadline','rewardPool']);
const validFields=(a:unknown):a is QAField[]=>Array.isArray(a)&&a.length<=3&&new Set(a).size===a.length&&a.every(k=>FIELD_SET.has(k));
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=64;
function validCase(c:SourceDecisionCase){return typeof c.id==='string'&&/^[a-f0-9]{40}$/.test(c.id)&&typeof c.source_key==='string'&&/^[a-f0-9]{64}$/.test(c.source_key)&&
 (c.source_ordered_steps===null||integer(c.source_ordered_steps))&&integer(c.card_extracted_steps)&&typeof c.card_summary_ellipsis==='boolean'&&validFields(c.card_term_ellipsis)&&validFields(c.possible_missing_term_context)&&typeof c.step_gap_candidate==='boolean';}
const hasLabel=(v:unknown):v is Label=>LABELS.some(k=>k===v);
function parse(raw:unknown){
 const a=obj(raw),p=obj(a?.probabilities);
 if(a?.type!=='choice'||!hasLabel(a.choice)||!prob(a.confidence)||!p||Object.keys(p).length!==LABELS.length)return null;
 const values=LABELS.map(l=>p[l]);if(!values.every(prob)||Math.abs(values.reduce((s,x)=>s+x,0)-1)>.01)return null;
 const top=Number(p[a.choice]),second=Math.max(...LABELS.filter(l=>l!==a.choice).map(l=>Number(p[l])));if(top<second)return null;
 return {choice:a.choice,confidence:a.confidence,probability:top,status:a.choice==='review_supported'&&top>=.85&&top-second>=.20?'advisory_review' as const:'abstain' as const};
}
async function readBody(response:Response):Promise<unknown>{
 if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});throw new Error('provider unavailable');}
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let n=0;
 try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.byteLength;if(n>64000)throw new Error('response cap');parts.push(x.value);}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
// The caller supplies only locally validated exact-source evidence and gates
// this one request within the shared Free admission. No source body or URL
// reaches the model. Only advisory review or abstention is ever actionable.
export async function runSourceDecision(cases:readonly SourceDecisionCase[],env:Env,call:Call){
 const output={model:MODEL,status:'no_candidates',attempted:false,candidates:0,expected_choices:0,received_choices:null as number|null,
  usage:{input_tokens:null as number|null,neurons:null as number|null,reserved_neurons_estimate:0},http_status:null as number|null,
  advisory:0,abstained:0,measured_accuracy:null,accuracy_reason:'no independent live adjudication labels',judgments:[] as {id:string;source_key:string;choice:Label|null;confidence:number|null;probability:number|null;status:'advisory_review'|'abstain'}[]};
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!=='katsugtgz/web3-data-dashboard'||env.GITHUB_EVENT_NAME!=='schedule'||env.GITHUB_REF!=='refs/heads/master'||env.GITHUB_RUN_ATTEMPT!=='1'||
  env.RADAR_WORKERS_FREE_VERIFIED!=='yes'||env.RADAR_AI_SHADOW_ENABLED!=='yes'||env.RADAR_AI_BUDGET_ADMITTED!=='yes'||env.RADAR_AI_NON_X_ADMITTED!=='yes'||
  !env.RADAR_CF_ACCOUNT_ID||!/^[a-f0-9]{32}$/.test(env.RADAR_CF_ACCOUNT_ID)||!env.RADAR_CF_AI_TOKEN||!/^[-A-Za-z0-9_]{20,256}$/.test(env.RADAR_CF_AI_TOKEN)){output.status='not_admitted';return output;}
 if(cases.length>12||cases.some(c=>!validCase(c))||new Set(cases.map(c=>c.id)).size!==cases.length||new Set(cases.map(c=>c.source_key)).size!==cases.length){output.status='invalid_request';return output;}
 const candidates=cases.filter(c=>c.step_gap_candidate||c.card_summary_ellipsis||c.card_term_ellipsis.length>0||c.possible_missing_term_context.length>0);
 output.candidates=candidates.length;
 const rows=candidates.slice(0,MAX_CANDIDATES);
 if(!rows.length)return output;
 const payload=()=>{
  const state=Object.fromEntries(rows.map((c,i)=>['c'+(i+1),{source_ordered_steps:c.source_ordered_steps,card_extracted_steps:c.card_extracted_steps,card_summary_ellipsis:c.card_summary_ellipsis,
   card_term_ellipsis:c.card_term_ellipsis,possible_missing_term_context:c.possible_missing_term_context,step_gap_candidate:c.step_gap_candidate}]));
  const questions=Object.fromEntries(rows.map((_,i)=>['c'+(i+1),{type:'choice',instructions:`Assess candidate c${i+1} from these bounded observed signals only. Captured source is one displayed post, not proof of whole-card attribution. Never clear the card or infer omitted values.`,criteria:{
   review_supported:'The exact captured post and visible card show a possible material fidelity gap worth human review.',
   review_not_supported:'These signals do not establish a material fidelity gap; this is not source or card clearance.',
   insufficient:'The signal is ambiguous or insufficient for an advisory assessment.'}}]));
  return JSON.stringify({model:'clef-flash',state:{cases:state},questions});
 };
 let body=payload();
 while(rows.length&&Buffer.byteLength(body)>MAX_REQUEST_BYTES){rows.pop();body=payload();}
 if(!rows.length){output.status='invalid_request';return output;}
 output.expected_choices=rows.length;output.attempted=true;output.usage.reserved_neurons_estimate=RESERVED_NEURONS;
 let raw:unknown;try{
  const r=await call('https://api.cloudflare.com/client/v4/accounts/'+env.RADAR_CF_ACCOUNT_ID+'/ai/run/'+MODEL,{method:'POST',headers:{Authorization:'Bearer '+env.RADAR_CF_AI_TOKEN,'Content-Type':'application/json',Accept:'application/json'},body,redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10_000)});
  output.http_status=r.status>=100&&r.status<=599?r.status:null;raw=await readBody(r);
 }catch{output.status='provider_error';return output;}
 const envelope=obj(raw),result=obj(envelope?.result),answers=obj(result?.answers),usage=obj(result?.usage);
 const tokens=usage?.input_tokens;if(typeof tokens==='number'&&Number.isSafeInteger(tokens)&&tokens>0&&tokens<=MAX_MODEL_INPUT_TOKENS)output.usage.input_tokens=tokens;
 const neurons=usage?.neurons;if(typeof neurons==='number'&&Number.isFinite(neurons)&&neurons>=0)output.usage.neurons=neurons;
 output.received_choices=answers?Object.keys(answers).length:null;
 if(envelope?.success!==true||(result?.model!==MODEL&&result?.model!=='clef-flash')||!answers||Object.keys(answers).length!==rows.length){output.status='invalid_response';return output;}
 const parsed=rows.map((_,i)=>parse(answers['c'+(i+1)]));
 if(parsed.some(p=>!p)){output.status='invalid_response';return output;}
 // Provider may omit neurons but report bounded input tokens; the shared Free
 // hard stop and existing context-based 85-neuron reservation still apply.
 if((tokens!==undefined&&output.usage.input_tokens===null)||(neurons!==undefined&&output.usage.neurons===null)||(output.usage.neurons!==null&&output.usage.neurons>RESERVED_NEURONS)){output.status='invalid_usage';return output;}
 if(output.usage.neurons===null&&output.usage.input_tokens===null){output.status='usage_unreported';return output;}
 output.status='reviewed';output.judgments=rows.map((c,i)=>({id:c.id,source_key:c.source_key,...parsed[i]!}));
 output.advisory=output.judgments.filter(r=>r.status==='advisory_review').length;output.abstained=output.judgments.length-output.advisory;
 return output;
}

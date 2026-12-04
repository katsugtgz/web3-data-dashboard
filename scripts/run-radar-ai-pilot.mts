import { cardContentChanged } from './radar-ai-pilot-metrics';
import { createDecisionShadow, CLEF_MODEL } from '../worker/src/normalize/aiDecision';
import { decisionCases } from '../worker/test/fixtures/ai-decision-cases';
import { parseDropPost } from '../worker/src/normalize/parse';
import { FORMAT_MODEL, formatFromEvidence, formatRequest, sourceSteps } from '../worker/src/normalize/shadowFormatter';

const caps = { decision: 12, formatter: 5 };
const live = Bun.argv.slice(2).join(' ') === '--live-free-pilot';
if (!live && Bun.argv.length > 2) throw new Error('Use no arguments for offline baseline, or --live-free-pilot after verifying Workers Free.');
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (live && (!/^[a-f0-9]{32}$/.test(account ?? '') || !token || process.env.RADAR_WORKERS_FREE_VERIFIED !== 'yes')) {
  throw new Error('Workers Free verification and a scoped Cloudflare credential are required; no request made.');
}
type Envelope = {success?: boolean; errors?: {code?: number}[]; result?: {model?:string; usage?: {
  input_tokens?:number; prompt_tokens?:number; output_tokens?:number; completion_tokens?:number; neurons?:number;
}}};
type Card = {summary:string;steps:string[]};
type Row = {id:string;expected:boolean;baseline:boolean;decision:string;recommendation:string;route:'review'|'publish'|'hold';
  label?:string;p?:number;before?:Card;after?:Card};
const attempts: {arm:string;ms:number;http:number;usable:boolean;input?:number;output?:number;neurons?:number;errorCode?:number;servedModel?:string}[] = [];
let halted = false;
async function call(arm: keyof typeof caps, model: typeof CLEF_MODEL | typeof FORMAT_MODEL, input: unknown) {
  if (!live || halted || attempts.filter(x => x.arm === arm).length >= caps[arm]) return;
  const data = JSON.stringify(input);
  if (new TextEncoder().encode(data).length > 6_000) return;
  const start = performance.now();
  const item = {arm,ms:0,http:0,usable:false} as typeof attempts[number];
  attempts.push(item);
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+model, {
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data,
      signal:AbortSignal.timeout(8_000),redirect:'error',
    });
    item.http = res.status;
    const json = await res.json() as Envelope;
    if (!res.ok || json.success !== true) {
      item.errorCode = typeof json.errors?.[0]?.code === 'number' ? json.errors[0].code : undefined;
      halted = true;
      throw new Error('Provider rejected request');
    }
    const u = json.result?.usage;
    item.input = u?.input_tokens ?? u?.prompt_tokens;
    item.output = u?.output_tokens ?? u?.completion_tokens;
    item.neurons = u?.neurons;
    item.servedModel = json.result?.model;
    return json.result;
  } catch {
    halted = true;
    throw new Error('Provider unavailable; remaining calls stopped');
  } finally {
    item.ms = Math.round(performance.now()-start);
  }
}
const shadow = createDecisionShadow({binding:live ? {run:(model,input) => call('decision',model,input)} : undefined,
  maxCalls:caps.decision, timeoutMs:9_000,sampleProtected:true});
const rows: Row[] = [];
for (const c of await decisionCases()) {
  const beforeCalls=attempts.length;
  const d=await shadow.evaluate(c);
  if (attempts.length>beforeCalls) attempts.at(-1)!.usable=['classified','abstain'].includes(d.status);
  const expected=['drop','rumor','other'].includes(c.expected);
  const review = d.recommendation.startsWith('review-');
  const parsed=parseDropPost(c.text,[...c.urls],{sourceLang:c.lang,postedAt:c.postedAt,postUrl:c.postUrl});
  const original={summary:parsed.summary,steps:parsed.steps??[]};
  let formatted=original;
  const candidates=sourceSteps(c.text);
  if (live && d.baselineVisible && d.recommendation!=='hard-block' && d.status!=='known-noise' && candidates.length) {
    const before=attempts.length;
    try { formatted=formatFromEvidence(original,candidates,await call('formatter',FORMAT_MODEL,formatRequest(candidates))); } catch { /* fail closed */ }
    if (attempts.length>before) attempts.at(-1)!.usable=cardContentChanged(original,formatted);
  }
  rows.push({id:c.id,expected,baseline:d.baselineVisible,decision:d.status,recommendation:d.recommendation,
    route:review?'review':d.hypotheticalVisible?'publish':'hold',label:d.label,p:d.probability,
    ...(candidates.length&&d.baselineVisible ? {before:original,after:formatted} : {})});
}
const stats=(pub:(r:typeof rows[number])=>boolean)=>{
  const tp=rows.filter(r=>r.expected&&pub(r)).length,fp=rows.filter(r=>!r.expected&&pub(r)).length;
  const positives=rows.filter(r=>r.expected).length;
  return {tp,fp,fn:positives-tp,precision:tp+fp?tp/(tp+fp):null,recall:positives?tp/positives:null};
};
console.log(JSON.stringify({mode:live?'live provider, unpublished':'offline',halted,fixtureScope:'handpicked regressions; model generalization unmeasured',
  baseline:stats(r=>r.baseline),immediateIfReviewHeld:stats(r=>r.route==='publish'),
  review:{positive:rows.filter(r=>r.route==='review'&&r.expected).length,negative:rows.filter(r=>r.route==='review'&&!r.expected).length},
  attempts,rows},null,2));

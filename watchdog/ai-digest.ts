import { createHash } from 'node:crypto';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const POLICY = 'extractive-card-editor-v1';
export const LIMITS = { batches: 6, cards: 40, requestBytes: 12_000, outputTokens: 1_000, responseBytes: 64_000, inputCards: 2_000 } as const;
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
const risk = new Set(['negative','eligibility','cost','uncertain']);
const tagsFor = (p: string) => features.filter(([,re]) => re.test(p)).map(([tag])=>tag);
const sensitive = /(?:https?:|[a-z][a-z0-9+.-]*:\/\/|www\.|\b[\w-]+\.(?:[a-z]{2,})(?:[\/#?:]|\b)|[\w.+-]+@[\w.-]+|@[\w_]+|\b(?:seed phrase|mnemonic|recovery phrase|private key|password|api[ _-]?(?:key|token)|bearer\s+|referral code|promo code|invite code)\b|[A-Za-z0-9_/-]{24,}|0x[a-f\d]{8,}|[<>{}\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069])/i;
function clean(x:unknown, max:number) {
  if (typeof x!=='string'||x.length>max*2) return null;
  const t=x.normalize('NFKC').replace(/\s+/gu,' ').trim();
  return t && [...t].length<=max && !sensitive.test(t) ? t : null;
}
type Card = {id:string; title:string; phrases:string[]; signals:string[][]; digest:string};
type Choice = {pick:number; group:Group};
type Entry = { id:string; title:string; excerpt:string; group:Group; selection:'ai'|'reused_ai'|'deterministic'; pick:number; digest:string };
type Receipt = {cards:number; request_bytes:number; status:'ok'|'quota'|'unavailable'|'invalid_response'; input_tokens:number|null; output_tokens:number|null; neurons:number|null};
type Summary = { schema_version:1;mode:'shadow_only';model:string;policy:string;revision:string|null;observed_at:string|null;
  status:string; total_input:number;excluded:number;duplicates:number;ai:number;reused:number;deterministic:number;
  source_health:Record<string,number>; market_rows:Record<string,number>; no_editorial_choice:number;
  calls:number; receipts:Receipt[]; cards:Entry[] };
function makeCard(row: unknown): Card|null {
  const v=obj(row), title=clean(v?.project,120);
  if (!v||typeof v.id!=='string'||!/^[-A-Za-z0-9_]{1,100}$/.test(v.id)||!title||typeof v.summary!=='string'||v.summary.length>4_000) return null;
  // No sentence truncation: cutting before a qualifier would change its claim.
  // Reject the entire row on secret/link signals instead of quoting its remainder.
  const text=clean(v.summary,1200);
  if (!text) return null;
  const all=text.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{Lo}\d])/u);
  if (all.length>8 || all.some(x=>x.length>480)) return null;
  const phrases=[...new Set(all)];
  const signals=phrases.map(tagsFor);
  return {id:v.id,title,phrases,signals,digest:hash([POLICY,MODEL,v.id,title,text])};
}
const legalPicks=(c:Card)=>{
  // Negative/eligibility/fee statements are never hidden by a positive quote:
  // if present prefer those sentences, while full source remains canonical.
  const guarded=c.signals.flatMap((t,i)=>t.some(s=>risk.has(s))?[i]:[]);
  return guarded.length?guarded:c.phrases.map((_,i)=>i);
};
const legalGroups=(c:Card):Group[]=>{
  const tags=c.signals.flat();
  if(tags.includes('negative')||tags.includes('uncertain')) return ['review'];
  const out:Group[]=['review'];
  if(tags.includes('milestone')||tags.includes('development')||tags.includes('timing')) out.push('updates');
  if(tags.includes('participation')||tags.includes('testnet')||tags.includes('reward_claim')) out.push('opportunities');
  return out;
};
const fallback=(c:Card):Choice=>({pick:legalPicks(c)[0]!,group:legalGroups(c).at(-1)!});
const valid=(c:Card,p:unknown,g:unknown):boolean=>whole(p)&&legalPicks(c).includes(p)&&group(g)&&legalGroups(c).includes(g);
function entry(c:Card, choice:Choice, selection:Entry['selection']):Entry {
  return {id:c.id,title:c.title,excerpt:c.phrases[choice.pick]!,group:choice.group,selection,pick:choice.pick,digest:c.digest};
}
function priorIndex(prior:unknown):Map<string,Record<string,unknown>>|null{
  const m=new Map<string,Record<string,unknown>>();
  if(prior===undefined)return m;
  const r=obj(prior);
  if(!r||r.mode!=='shadow_only'||r.schema_version!==1||r.model!==MODEL||r.policy!==POLICY||!Array.isArray(r.cards)||r.cards.length>LIMITS.inputCards)return null;
  for(const item of r.cards){
    const row=obj(item);
    if(row&&(row.selection==='ai'||row.selection==='reused_ai')&&typeof row.digest==='string'&&/^[a-f\d]{64}$/.test(row.digest)&&!m.has(row.digest))m.set(row.digest,row);
  }
  return m;
}
function payload(batch:Card[]) {
  const cases=batch.map((c,i)=>({i, phrases:c.signals, picks:legalPicks(c), groups:legalGroups(c)}));
  return JSON.stringify({messages:[
    {role:'system',content:'Organize a read-only Radar digest from feature labels. For every case choose one allowed sentence index that best states its task or most important condition; choose an allowed editorial section. Use review for conflicting signals. Return only {"choices":[[case_index,sentence_index,"section"],...]} with every index exactly once. Do not invent labels or content.'},
    {role:'user',content:JSON.stringify(cases)}], response_format:{type:'json_object'}, stream:false,
    max_completion_tokens:LIMITS.outputTokens,temperature:0,tool_choice:'none',store:false});
}
async function envelope(r:Response):Promise<Record<string,unknown>|undefined>{
  if(!r.body)return undefined;
  const reader=r.body.getReader(), chunks:Uint8Array[]=[]; let n=0;
  try{
    for(;;){const a=await reader.read();if(a.done)break;n+=a.value.byteLength;if(n>LIMITS.responseBytes)throw new Error('oversize');chunks.push(a.value);}
    return obj(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  }finally{await reader.cancel().catch(()=>{});}
}
function readChoices(raw: unknown,batch:Card[]):Choice[]|null{
  if(typeof raw!=='string'||raw.length>32_000)return null;
  let v;try{v=obj(JSON.parse(raw));}catch{return null;}
  if(!v||Object.keys(v).length!==1||!Array.isArray(v.choices)||v.choices.length!==batch.length)return null;
  const res:Choice[]=new Array(batch.length);
  for(const t of v.choices){
    if(!Array.isArray(t)||t.length!==3||!whole(t[0],batch.length-1)||res[t[0]]||!valid(batch[t[0]]!,t[1],t[2]))return null;
    res[t[0]]={pick:t[1],group:t[2]};
  }
  return res;
}
export async function runDigest(input:unknown,env:Env,call:Call=fetch,prior?:unknown,now=Date.now()):Promise<Summary>{
 const v=obj(input), ts=typeof v?.observed_at==='string'?Date.parse(v.observed_at):NaN;
 const d:Summary={schema_version:1,mode:'shadow_only',policy:POLICY,model:MODEL,revision:null,observed_at:null,
   status:'invalid_context',total_input:0,excluded:0,duplicates:0,ai:0,reused:0,deterministic:0,source_health:{},market_rows:{},no_editorial_choice:0,calls:0,receipts:[],cards:[]};
 if(!v||v.schema_version!==1||(v.audit_status!=='pass'&&v.audit_status!=='review')||!validRevision(v.revision)||!Number.isFinite(ts)||ts>now+120_000||now-ts>3_600_000||!Array.isArray(v.cards)||v.cards.length>LIMITS.inputCards)return d;
 const sm=obj(v.source_metrics),mm=obj(v.market_metrics);
 for(const status of ['ok','degraded','down']){const count=sm?.['source_'+status];if(whole(count))d.source_health[status]=count;}
 for(const section of ['crypto','defi','yields','trending','github']){const count=mm?.[section+':rows'];if(whole(count))d.market_rows[section]=count;}
 d.revision=v.revision;d.observed_at=new Date(ts).toISOString();d.total_input=v.cards.length;
 const seen=new Set<string>(), cards:Card[]=[];
 for(const raw of v.cards){const c=makeCard(raw);if(!c){d.excluded++;continue;}if(seen.has(c.id)){d.duplicates++;continue;}seen.add(c.id);cards.push(c);}
 const old=priorIndex(prior), changed:Card[]=[], entries=new Map<string,Entry>();
 for(const c of cards){const p=old?.get(c.digest);
   if(p&&p.id===c.id&&valid(c,p.pick,p.group)){entries.set(c.id,entry(c,{pick:p.pick as number,group:p.group as Group},'reused_ai'));d.reused++;}
   else{entries.set(c.id,entry(c,fallback(c),'deterministic'));if(legalPicks(c).length===1&&legalGroups(c).length===1)d.no_editorial_choice++;else changed.push(c);}
 }
 const account=env.RADAR_CF_ACCOUNT_ID,token=env.RADAR_CF_AI_TOKEN;
 if(env.RADAR_AI_SHADOW_ENABLED!=='yes'||env.RADAR_WORKERS_FREE_VERIFIED!=='yes')d.status='disabled';
 else if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!==repo||env.GITHUB_EVENT_NAME!=='schedule'||env.GITHUB_REF!=='refs/heads/master'||env.GITHUB_RUN_ATTEMPT!=='1'||env.GITHUB_SHA!==d.revision)d.status='untrusted_run';
 else if(env.RADAR_AI_BUDGET_ADMITTED!=='yes')d.status='budget_not_admitted';
 else if(!account||!/^[a-f0-9]{32}$/.test(account)||!token||!/^[-A-Za-z0-9_]{20,256}$/.test(token))d.status='invalid_config';
 else if(!old)d.status='invalid_history';
 else if(!changed.length)d.status=d.reused?'no_changes':'no_candidates';
 else{
   d.status='complete';let pos=0;
   while(pos<changed.length && d.calls<LIMITS.batches){
     const batch=changed.slice(pos,pos+LIMITS.cards);let body=payload(batch);
     while(batch.length&&Buffer.byteLength(body)>LIMITS.requestBytes){batch.pop();body=payload(batch);}
     if(!batch.length){d.status='invalid_context';break;}
     const receipt:Receipt={cards:batch.length,request_bytes:Buffer.byteLength(body),status:'unavailable',input_tokens:null,output_tokens:null,neurons:null};
     d.receipts.push(receipt);d.calls++;
     try{
       const r=await call('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+MODEL,{method:'POST',body,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(25_000)});
       if(!r.ok){receipt.status=r.status===429?'quota':'unavailable';await r.body?.cancel().catch(()=>{});d.status=receipt.status;break;}
       receipt.status='invalid_response';const envl=await envelope(r),out=obj(envl?.result);
       if(envl?.success!==true||!out||(out.model!==undefined&&out.model!==MODEL&&out.model!=='gemma-4-26b-a4b-it')){d.status='invalid_response';break;}
       const u=obj(out.usage); const measured=(x:unknown)=>whole(x)?x:null;
       receipt.input_tokens=measured(u?.prompt_tokens??u?.input_tokens);receipt.output_tokens=measured(u?.completion_tokens??u?.output_tokens);
       receipt.neurons=typeof u?.neurons==='number'&&Number.isFinite(u.neurons)&&u.neurons>=0?u.neurons:null;
       const choice=Array.isArray(out.choices)&&out.choices.length===1?obj(out.choices[0]):undefined;
       const content=choice?obj(choice.message)?.content:out.response;
       const decisions=choice?.finish_reason&&choice.finish_reason!=='stop'?null:readChoices(content,batch);
       if(!decisions){d.status='invalid_response';break;}
       for(const [i,c] of batch.entries()){entries.set(c.id,entry(c,decisions[i]!,'ai'));d.ai++;}
       receipt.status='ok';pos+=batch.length;
     }catch{d.status=receipt.status;break;}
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
 return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Radar | Ringkasan editorial</title><style>body{max-width:78rem;margin:auto;padding:2rem;font:1rem/1.5 system-ui;background:#091b25;color:#edf8fb}header{border-bottom:2px solid #55dcbc}small,footer{color:#adc5cd}ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.85rem;list-style:none;padding:0}li{background:#122e3b;border-radius:.7rem;padding:1rem;overflow-wrap:anywhere}li p{margin:.35rem 0}h2{font-size:1.2rem}h1{line-height:1.1}</style><header><small>WEB3 RADAR · PRATINJAU</small><h1>Ringkasan editorial</h1><p>Petikan sumber, bukan fakta terverifikasi atau ringkasan semua syarat. Feed asli tidak berubah.</p></header><p><strong>Kondisi sumber:</strong> ${facts(d.source_health)}<br><strong>Baris pasar teramati:</strong> ${facts(d.market_rows)}</p><p>${d.ai} dipilih AI · ${d.reused} pilihan AI sebelumnya · ${d.deterministic} pilihan otomatis · ${d.excluded} entri tidak ditampilkan.</p>${counts.map(([g,cards])=>`<section><h2>${names[g]} (${cards.length})</h2>${cards.length?`<ul>${cards.map(c=>`<li><strong>${esc(c.title)}</strong><p>${esc(c.excerpt)}</p><small>${c.selection==='ai'?'Pilihan AI':c.selection==='reused_ai'?'Pilihan AI tersimpan':'Tanpa AI'}</small></li>`).join('')}</ul>`:'<p>Tidak ada kartu.</p>'}</section>`).join('')}<footer>${esc(d.observed_at??'Waktu tidak tersedia')} · ${esc(d.status)} · ${d.calls} permintaan</footer></html>`;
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
  const context=await readJson(input,4_000_000);const history=prior?await readJson(prior,4_000_000):undefined;
  const d=await runDigest(context,process.env,fetch,history);await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(d)+'\n',{flag:'wx',mode:0o600});await writeFile(html,preview(d),{flag:'wx',mode:0o600});
  console.log(JSON.stringify({mode:d.mode,status:d.status,calls:d.calls,selected:d.ai,reused:d.reused,deterministic:d.deterministic}));
 }catch{console.error('Digest input/output unavailable; source dashboard unchanged.');process.exitCode=1;}
}

import { createHash } from 'node:crypto';
import type { FeedItem, FeedSourceRef, SourceHealth } from '../shared/types';
import { AUDIT_SURFACES, type Report } from './audit';
import { SOURCE_PLATFORM_STALL_MS } from '../shared/sourceHealth';

const MAX_OBSERVED=1600;
export const MAX_MANIFEST=40;
export const MAX_DETAILS=12;
const RECENT=24*3600_000;
const SOURCE_FRESH=6*3600_000;
const idPattern=/^[a-f0-9]{40}$/;
export const QA_TERMS=['cost','deadline','rewardPool'] as const;
type QaTerm=typeof QA_TERMS[number];
const qaTermSet=new Set<string>(QA_TERMS);
const handlePattern=/^[A-Za-z0-9_]{1,64}$/;
export const sha256=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const obj=(x:unknown):Record<string,unknown>|undefined=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const exactRef=(r:unknown):r is FeedSourceRef=>{
 const x=obj(r);if(!x||Object.keys(x).length!==4||x.platform!=='telegram'||typeof x.handle!=='string'||!handlePattern.test(x.handle)||typeof x.postUrl!=='string'||!ms(x.postedAt))return false;
 try{const u=new URL(x.postUrl);return u.origin==='https://t.me'&&!u.search&&!u.hash&&!u.username&&!u.password&&!u.port&&
  u.pathname.split('/')[1]?.toLowerCase()===x.handle.toLowerCase()&&/^\/[A-Za-z0-9_]{1,64}\/[1-9][0-9]{0,15}$/.test(u.pathname)&&u.href===x.postUrl;}
 catch{return false;}
};
const sourceId=(r:FeedSourceRef)=>'telegram:'+r.handle.toLowerCase();
const refKey=(r:FeedSourceRef)=>JSON.stringify([r.platform,r.handle,r.postUrl,r.postedAt]);
export const isSoleXStall=(report:unknown,now=Date.now(),revision?:string):report is Report=>{
 const r=obj(report);if(!r||r.schema_version!==1||r.mode!=='read_only'||r.status!=='fail'||typeof r.revision!=='string'||!idPattern.test(r.revision)||
    (revision!==undefined&&r.revision!==revision)||typeof r.observed_at!=='string'||!Array.isArray(r.findings)||r.findings.length>20_000||!Array.isArray(r.checks)||r.checks.length>100)return false;
 const time=Date.parse(r.observed_at);if(!Number.isFinite(time)||time>now+120_000||now-time>3600_000)return false;
 const findings=r.findings.map(obj),checks=r.checks.map(obj);
 if(findings.some(f=>!f||typeof f.rule!=='string'||typeof f.surface!=='string'||typeof f.key!=='string'||!obj(f.evidence)||!['fail','review','unavailable'].includes(String(f.severity)))||checks.some(c=>!c||c.status!=='observed'||typeof c.surface!=='string'||typeof c.sha256!=='string'||!/^[a-f0-9]{64}$/.test(c.sha256)))return false;
 const hard=findings.filter(f=>f?.severity!=='review');if(hard.length!==1)return false;
 const failure=hard[0], evidence=obj(failure?.evidence);
 if(failure?.severity!=='fail'||failure.rule!=='source_platform_stalled'||failure.surface!=='live:sources'||failure.key!=='x'||evidence?.stalled!==true||evidence.ok!==0||!ms(evidence.latestOkAt)||time-evidence.latestOkAt<SOURCE_PLATFORM_STALL_MS)return false;
 if(!ms(evidence.total)||typeof evidence.down!=='number'||!Number.isSafeInteger(evidence.down)||evidence.down<0||typeof evidence.degraded!=='number'||!Number.isSafeInteger(evidence.degraded)||evidence.degraded<0||evidence.down+evidence.degraded!==evidence.total)return false;
 const surfaces=new Set(checks.map(c=>c?.surface));
 if(surfaces.size!==checks.length||surfaces.size!==AUDIT_SURFACES.length||!AUDIT_SURFACES.every(k=>surfaces.has(k)))return false;
 return obj(obj(r.metrics)?.['live:health'])?.ready===true;
};
export type SourceCandidate={id:string;ref:FeedSourceRef;lastOkAt:number;sourceHealthStatus:'ok';cardExtractedSteps:number;cardSummaryEllipsis:boolean;cardTermPresence:QaTerm[];cardTermEllipsis:QaTerm[];cardMaterialDigest:string;fidelityReview:boolean;key:string};
export type NonXManifest={schema_version:1;mode:'non_x_source_candidates';revision:string;observed_at:string;report_digest:string;status:'eligible'|'blocked';candidates:SourceCandidate[];observed:number};
const cardKey=(c:Omit<SourceCandidate,'key'|'fidelityReview'|'lastOkAt'|'sourceHealthStatus'>)=>sha256([c.id,refKey(c.ref),c.cardExtractedSteps,c.cardSummaryEllipsis,c.cardTermPresence,c.cardTermEllipsis,c.cardMaterialDigest]);
const validCandidate=(x:unknown,at:number):x is SourceCandidate=>{
 const c=obj(x);if(!c||Object.keys(c).length!==11||typeof c.id!=='string'||!idPattern.test(c.id)||!exactRef(c.ref)||c.sourceHealthStatus!=='ok'||!ms(c.lastOkAt)||c.lastOkAt>at+120_000||at-c.lastOkAt>SOURCE_FRESH||
  c.ref.postedAt>at||at-c.ref.postedAt>RECENT||c.ref.postedAt>c.lastOkAt||typeof c.cardExtractedSteps!=='number'||!Number.isSafeInteger(c.cardExtractedSteps)||c.cardExtractedSteps<0||c.cardExtractedSteps>64||
  typeof c.cardSummaryEllipsis!=='boolean'||!Array.isArray(c.cardTermPresence)||!Array.isArray(c.cardTermEllipsis)||c.cardTermPresence.length>3||c.cardTermEllipsis.length>3||c.cardTermPresence.some(t=>typeof t!=='string'||!qaTermSet.has(t))||c.cardTermEllipsis.some(t=>typeof t!=='string'||!qaTermSet.has(t))||new Set(c.cardTermPresence).size!==c.cardTermPresence.length||new Set(c.cardTermEllipsis).size!==c.cardTermEllipsis.length||typeof c.cardMaterialDigest!=='string'||!/^[a-f0-9]{64}$/.test(c.cardMaterialDigest)||typeof c.fidelityReview!=='boolean'||typeof c.key!=='string')return false;
 return c.key===cardKey(c as unknown as SourceCandidate);
};
function findingKeys(report:Report){
 const blocked=new Set<string>(),fidelity=new Set<string>();
 for(const f of report.findings){
  if(f.rule==='feed_fidelity_review'&&f.severity==='review'&&f.surface.startsWith('live:feed:')){fidelity.add(f.key);continue;}
  if(f.surface.startsWith('live:feed:')){blocked.add(f.key);const ids=obj(f.evidence)?.cluster_ids;if(Array.isArray(ids))for(const id of ids)if(typeof id==='string')blocked.add(id);}
 }
 return {blocked,fidelity};
}
const normalized=(x:string|undefined)=>x===undefined?null:x.normalize('NFC').replace(/\s+/gu,' ').trim();
const materialDigest=(item:FeedItem)=>sha256([normalized(item.project),normalized(item.ticker),normalized(item.domain),normalized(item.summary),(item.steps??[]).map(normalized),QA_TERMS.map(k=>normalized(item[k]))]);
export function collectNonXContext(){
 const registry=new Map<string,number|null>(),observed=new Map<string,Omit<SourceCandidate,'lastOkAt'|'fidelityReview'|'key'|'sourceHealthStatus'>|null>();
 const conflicts=new Set<string>();
 return {
  source(row:Pick<SourceHealth,'id'|'platform'|'handle'|'status'|'lastOkAt'>){
   if(row.platform!=='telegram'||!handlePattern.test(row.handle)||row.id!=='telegram:'+row.handle.toLowerCase())return;
   const key=row.id;if(registry.has(key)){registry.set(key,null);return;}
   registry.set(key,row.status==='ok'&&ms(row.lastOkAt)?row.lastOkAt:null);
  },
  item(item:FeedItem){
   if(!idPattern.test(item.id)||(!observed.has(item.id)&&observed.size>=MAX_OBSERVED))return;
   // Only one displayed, well-formed Telegram ref. This does not establish
   // all cluster provenance; subsequent QA uses just the exact captured post.
   const source=item.sources.length===1?item.sources[0]:undefined;
   const row=source&&exactRef(source)&&item.sourceCount===1&&item.risk.level==='ok'&&(item.steps?.length??0)<=64?
    {id:item.id,ref:{platform:source.platform,handle:source.handle,postUrl:source.postUrl,postedAt:source.postedAt},cardExtractedSteps:item.steps?.length??0,cardSummaryEllipsis:/(?:…|\.{3,})\s*$/.test(item.summary),cardTermPresence:QA_TERMS.filter(k=>typeof item[k]==='string'&&Boolean(item[k]?.trim())),cardTermEllipsis:QA_TERMS.filter(k=>typeof item[k]==='string'&&/(?:…|\.{3,})\s*$/.test(item[k]!)),cardMaterialDigest:materialDigest(item)}:null;
   const prev=observed.get(item.id);
   if(observed.has(item.id)&&sha256(prev??null)!==sha256(row))conflicts.add(item.id);
   if(!observed.has(item.id))observed.set(item.id,row);
  },
  finish(report:Report,now=Date.now()):NonXManifest{
   const manifest:NonXManifest={schema_version:1,mode:'non_x_source_candidates',revision:report.revision,observed_at:report.observed_at,report_digest:sha256(report),status:'blocked',candidates:[],observed:observed.size};
   if(!isSoleXStall(report,now))return manifest;
   const at=Date.parse(report.observed_at),{blocked,fidelity}=findingKeys(report);
   const refs=new Map<string,number>();
   for(const c of observed.values())if(c)refs.set(refKey(c.ref),(refs.get(refKey(c.ref))??0)+1);
   const candidates:SourceCandidate[]=[];
   for(const c of observed.values())if(c&&!conflicts.has(c.id)&&!blocked.has(c.id)&&refs.get(refKey(c.ref))===1){
    const lastOkAt=registry.get(sourceId(c.ref));if(lastOkAt===undefined||lastOkAt===null)continue;
    const candidate={...c,lastOkAt,sourceHealthStatus:'ok' as const,fidelityReview:fidelity.has(c.id),key:cardKey(c)};
    if(validCandidate(candidate,at))candidates.push(candidate);
   }
   candidates.sort((a,b)=>Number(b.fidelityReview)-Number(a.fidelityReview)||b.ref.postedAt-a.ref.postedAt||a.id.localeCompare(b.id));
   const scoped=candidates.slice(0,MAX_MANIFEST);
   // Bind the exact locally observed candidate evidence to the same audit
   // report artifact; status/findings and existing metrics remain untouched.
   (report.metrics['live:sources']??={}).non_x_candidate_digest=sha256(scoped);
   return {...manifest,report_digest:sha256(report),status:'eligible',candidates:scoped};
  }
 };
}
export function validateNonXManifest(manifest:unknown,report:unknown,revision:string,now=Date.now()):SourceCandidate[]|null{
 const m=obj(manifest);
 if(!m||m.schema_version!==1||m.mode!=='non_x_source_candidates'||m.status!=='eligible'||m.revision!==revision||!isSoleXStall(report,now,revision)||
  m.observed_at!==report.observed_at||m.report_digest!==sha256(report)||!Array.isArray(m.candidates)||m.candidates.length>MAX_MANIFEST||report.metrics['live:sources']?.non_x_candidate_digest!==sha256(m.candidates))return null;
 const at=Date.parse(report.observed_at),ids=new Set<string>(),refs=new Set<string>(),{blocked,fidelity}=findingKeys(report);
 for(const c of m.candidates as unknown[]){if(!validCandidate(c,at)||blocked.has(c.id)||c.fidelityReview!==fidelity.has(c.id)||ids.has(c.id)||refs.has(refKey(c.ref)))return null;ids.add(c.id);refs.add(refKey(c.ref));}
 return m.candidates as SourceCandidate[];
}

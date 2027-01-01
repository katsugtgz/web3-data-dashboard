import { isDescriptiveActionHeading } from '../shared/actionHeading';
import { createHash } from 'node:crypto';
import type { FeedItem, FeedSourceRef } from '../shared/types';

// A visible, explicit ordered instruction list is a lower bound, not proof of
// what the author intended. Do not parse arbitrary numerals, infer missing
// steps, or treat the old four-step cap itself as evidence of loss.
const LIST_MARKER = /(?:^|\s)(?:step\s+)?([1-9]\d?)\s*[.):]\s+(?=[\p{L}\p{Extended_Pictographic}])/giu;
// Keep the action-token vocabulary consistent with worker/source-detail
// extraction. The watchdog only counts consecutive explicit ordinals, and
// deliberately does not claim an omitted unsafe instruction should be restored.
const ACTION = /^(?:please\s+)?(?:add|answer|apply|bind|boost|bridge|browse|buy|check|claim|click|collect|comment|complete|connect|confirm|continue|copy|create|delegate|deposit|download|earn|enter|explore|fill|finish|follow|get|go|grab|hold|install|invite|join|learn|like|link|lock|log\s*in|login|mint|navigate|open|opt\s+in|participate|paste|play|post|press|provide|read|redeem|refer|register|request|restake|retweet|run|scan|select|set\s+up|share|sign\s+(?:up|in)|spin|stake|start|submit|swap|switch|tag|tap|test|trade|transfer|try|type|upload|verify|view|visit|vote|watch|win|activate|accept|choose|buka|klik|ketik|isi|masuk|gabung|ikut|ikuti|konek(?:si|sikan)?|hubungkan|sambung(?:kan)?|daftar|registrasi|klaim|cek|salin|tempel|masukkan|selesaikan|kerjakan|konfirmasi|verifikasi|kirim|lengkapi|unggah|pilih|bagikan|undang|kunjungi|jawab|ambil|buat|pakai|gunakan|aç|bağla|katıl|kaydol|tıkla|tamamla|abre|conecta|registra|selecciona|confirma|visita)(?=\s|$|[.,:;!?])/iu;
const CJK_ACTION = /^(?:\u6253\u5f00|\u8fde\u63a5|\u9023\u63a5|\u7ed1\u5b9a|\u9ede\u64ca|\u70b9\u51fb|\u52a0\u5165|\u586b\u5199|\u5b8c\u6210|\u63d0\u4ea4|\u9886\u53d6|\u5173\u6ce8|\u8f6c\u53d1|\u6ce8\u518c|\u767b\u5f55|\u767b\u9304|\u8907\u88fd|\u590d\u5236)/u;
const TRAILING_META = /^(?:evaluation|evaluasi|notes?|eligibility|reward(?:s|\s+pool)?|deadline|cost|status|requirements?|source|links?|official (?:announcement|link)|disclaimer)\s*:/iu;
const TAIL_ELLIPSIS = /(?:…|\.{3,})\s*$/u;
const MAX_TEXT = 32_000;
const MAX_LIST_MARKERS = 64;
const MAX_SOURCE_REFS = 64;
const MAX_SOURCE_STEPS = 64;
const digest = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function orderedStepCount(text: string): number | null {
  if (text.length > MAX_TEXT) return null;
  const markers=[...text.matchAll(LIST_MARKER)];
  if(markers.length<2||markers.length>MAX_LIST_MARKERS) return null;
  for(let i=0;i<markers.length;i++){
    const m=markers[i]!;
    if(Number(m[1])!==i+1) return null;
    const start=m.index!+m[0].length;
    const body=text.slice(start,markers[i+1]?.index??text.length).replace(/^[\s\p{Extended_Pictographic}\uFE0F\u200D]+/u,'').trim();
    if((!ACTION.test(body)&&!CJK_ACTION.test(body))||isDescriptiveActionHeading(body)){
      // A trailing explicitly labeled note is not a task. The preceding
      // consecutive actions remain a conservative lower bound.
      if(i===markers.length-1&&i>=2&&TRAILING_META.test(body))return i;
      return null;
    }
  }
  return markers.length;
}

type Coverage='unknown'|'partial'|'unavailable'|'captured_displayed_refs';
type Issue='summary_tail_ellipsis'|'step_tail_ellipsis'|'term_tail_ellipsis'|'summary_ordered_step_gap'|'captured_ordered_step_gap'|'source_details_incomplete'|'source_steps_truncated'|'source_text_tail_ellipsis';
type SourceCount={source_ref_digest:string;ordered_steps:number|null;extracted_steps:number;steps_truncated:boolean};
export type CardFidelity = {summaryTailEllipsis:boolean;stepTailEllipsisCount:number;termTailEllipsis:string[];visibleOrderedSteps:number|null;extractedSteps:number;
  fourStepRows:boolean;sourceCoverage:Coverage;sourceCounts:SourceCount[];issues:Issue[]};

type Obj = Record<string,unknown>;
const obj=(x:unknown):Obj|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Obj:null;
const refKey=(ref:Pick<FeedSourceRef,'platform'|'handle'|'postUrl'|'postedAt'>)=>JSON.stringify([ref.platform,ref.handle,ref.postUrl,ref.postedAt]);
function readRef(r:Obj):string|null{
  if(typeof r.platform!=='string'||typeof r.handle!=='string'||typeof r.postUrl!=='string'||typeof r.postedAt!=='number'||!Number.isFinite(r.postedAt))return null;
  return refKey(r as unknown as FeedSourceRef);
}
/**
 * The optional details response must match the feed item's exact displayed
 * source refs. This pure observer never fetches source URLs, never guesses
 * missing text, and never publishes or executes a task. Even full captured
 * displayed refs are not proof of completeness for every post in a cluster.
 */
export function inspectCardFidelity(item:FeedItem, details?:unknown):CardFidelity{
  const visibleOrderedSteps=orderedStepCount(item.summary), extractedSteps=item.steps?.length??0;
  const stepTailEllipsisCount=(item.steps??[]).filter(s=>TAIL_ELLIPSIS.test(s)).length;
  const termTailEllipsis=(['cost','deadline','rewardPool'] as const).filter(k=>typeof item[k]==='string'&&TAIL_ELLIPSIS.test(item[k]!));
  const out:CardFidelity={summaryTailEllipsis:TAIL_ELLIPSIS.test(item.summary),stepTailEllipsisCount,termTailEllipsis,visibleOrderedSteps,extractedSteps,
    fourStepRows:extractedSteps===4,sourceCoverage:'unknown',sourceCounts:[],issues:[]};
  if(out.summaryTailEllipsis)out.issues.push('summary_tail_ellipsis');
  if(stepTailEllipsisCount)out.issues.push('step_tail_ellipsis');
  if(termTailEllipsis.length)out.issues.push('term_tail_ellipsis');
  if(visibleOrderedSteps!==null&&visibleOrderedSteps>extractedSteps)out.issues.push('summary_ordered_step_gap');
  if(details===undefined)return out;
  const payload=obj(details);
  const refs=new Set(item.sources.map(refKey));
  if(!payload||payload.schemaVersion!==1||payload.id!==item.id||payload.scope!=='displayed-public-references'||
    !Array.isArray(payload.sources)||refs.size===0||refs.size>MAX_SOURCE_REFS||payload.sources.length>MAX_SOURCE_REFS){
    out.issues.push('source_details_incomplete');return out;
  }
  const matching=new Map<string,Obj>();
  for(const raw of payload.sources){
    const row=obj(raw), key=row&&readRef(row);
    if(!row||!key||!refs.has(key)||matching.has(key)||!['captured','partial','unavailable'].includes(String(row.status))||
      !Array.isArray(row.steps)||row.steps.length>MAX_SOURCE_STEPS||row.steps.some(s=>typeof s!=='string'||s.length>MAX_TEXT)||
      typeof row.stepsTruncated!=='boolean'){
      out.issues.push('source_details_incomplete'); return out;
    }
    matching.set(key,row);
  }
  let captured=0,partial=0,unavailable=0;
  const add=(i:Issue)=>{if(!out.issues.includes(i))out.issues.push(i);};
  for(const [key,row] of matching){
    if(row.status==='unavailable'){unavailable++;continue;}
    const text=typeof row.text==='string'&&row.text.trim()&&row.text.length<=MAX_TEXT?row.text:undefined;
    const tailEllipsis=Boolean(text&&TAIL_ELLIPSIS.test(text));
    const fullyCaptured=row.status==='captured'&&Boolean(text)&&row.stepsTruncated===false&&!tailEllipsis;
    if(fullyCaptured)captured++;else partial++;
    if(row.stepsTruncated)add('source_steps_truncated');
    if(tailEllipsis)add('source_text_tail_ellipsis');
    const ordered=fullyCaptured?orderedStepCount(text!):null, count=(row.steps as string[]).length;
    if(ordered!==null&&ordered>count)add('captured_ordered_step_gap');
    out.sourceCounts.push({source_ref_digest:digest(key),ordered_steps:ordered,extracted_steps:count,steps_truncated:row.stepsTruncated===true});
  }
  out.sourceCounts.sort((a,b)=>a.source_ref_digest.localeCompare(b.source_ref_digest));
  if(captured===refs.size)out.sourceCoverage='captured_displayed_refs';
  else if(unavailable===refs.size)out.sourceCoverage='unavailable';
  else if(captured+partial+unavailable>0)out.sourceCoverage='partial';
  if(out.sourceCoverage!=='captured_displayed_refs')add('source_details_incomplete');
  return out;
}

type Sort='score'|'new';
const normal=(x:string|undefined)=>x===undefined?null:x.normalize('NFC').replace(/\s+/gu,' ').trim();
const sortedSet=(xs:readonly string[])=>[...new Set(xs.map(x=>normal(x)))].sort();
const canonical=(xs:readonly unknown[])=>xs.map(x=>JSON.stringify(x)).sort();
function material(item:FeedItem):Record<string,string>{
  // Ranking, array display order, minor whitespace and observation timestamps
  // are not material. Step order, exact source refs/times and attributed links
  // matter. A disagreement is review-only: feeds may be cached at different cuts.
  const v={
    project:normal(item.project),ticker:normal(item.ticker),domain:normal(item.domain),
    summary:normal(item.summary),summarySource:item.summarySource??null,
    taskTypes:sortedSet(item.taskTypes),chains:sortedSet(item.chains),
    cost:normal(item.cost),deadline:normal(item.deadline),deadlineAt:item.deadlineAt??null,rewardPool:normal(item.rewardPool),
    steps:(item.steps??[]).map(x=>normal(x)),risk:[item.risk.level,sortedSet(item.risk.reasons)],
    sources:canonical(item.sources.map(s=>[s.platform,s.handle,s.postUrl,s.postedAt])),
    sourceCount:item.sourceCount,links:canonical(item.links.map(l=>[l.url,l.known])),linkAttribution:item.linkAttribution??null,
    verifiedDomain:item.verifiedDomain??null,
  };
  return Object.fromEntries(Object.entries(v).map(([k,val])=>[k,digest(val)]));
}
type Variant={digest:string;fields:Record<string,string>};
type SortRows=Record<Sort,Map<string,Map<string,Variant>>>;
export type CrossSortConflict={id:string;fields:string[];score_digests:string[];new_digests:string[]};
export function collectCrossSortMaterial(){
  const rows:SortRows={score:new Map(),new:new Map()};
  const observe=(sort:Sort,item:FeedItem)=>{
    const fields=material(item), signature=digest(fields);
    const group=rows[sort].get(item.id)??new Map<string,Variant>();
    group.set(signature,{digest:signature,fields});
    rows[sort].set(item.id,group);
  };
  const finish=()=>{
    const conflicts:CrossSortConflict[]=[];
    let agree=0,overlap=0,scoreOnly=0,newOnly=0;
    for(const [id,score] of rows.score){
      const newest=rows.new.get(id);
      if(!newest){scoreOnly++;continue;}
      overlap++;
      const variants=[...score.values(),...newest.values()];
      const signatures=new Set(variants.map(v=>v.digest));
      if(signatures.size===1){agree++;continue;}
      const fields=Object.keys(variants[0]!.fields).filter(k=>new Set(variants.map(v=>v.fields[k])).size>1).sort();
      conflicts.push({id,fields,score_digests:[...score.keys()].sort(),new_digests:[...newest.keys()].sort()});
    }
    for(const id of rows.new.keys())if(!rows.score.has(id))newOnly++;
    conflicts.sort((a,b)=>a.id.localeCompare(b.id));
    return {scoreUnique:rows.score.size,newUnique:rows.new.size,overlap,agree,scoreOnly,newOnly,conflicts};
  };
  return {observe,finish};
}

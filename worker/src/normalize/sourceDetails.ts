import { isCapturedSourceNoise } from '../../../shared/dropNoise';
import { isGamblingPost, isGamblingSourceHandle } from '../../../shared/gamblingFilter';
import { publicDropItems, xStatusId } from '../../../shared/publicDrops';
import { isReviewedBadgerWebsite } from '../../../shared/reviewedClaimStatus';
import { isReviewedX1LastEpoch } from '../../../shared/reviewedX1Status';
import { telegramMessageReference } from '../../../shared/telegramRecap';
import type { FeedItem, FeedSourceDetail, FeedSourceDetailResponse, FeedSourceRef } from '../../../shared/types';
import { prepareFeedRender, type ClusterFeedRow, type FeedRenderContext } from './cluster';
import { isMultiProjectRoundup } from './linkAttribution';
import { completeStepPrefix, extractSourceSteps } from './parse';
import { isRoundupPost } from './projectName';

export const DETAIL_PATH = /^\/drops\/([a-f0-9]{40})\/sources\.json$/;
const VALID_ID = /^[a-f0-9]{40}$/;
const MAX_REFS = 10, MAX_POSTS = 256, MAX_BYTES = 8192, MAX_SCAN = 32768, MAX_ITEM_SCAN = 65536;
const enc = new TextEncoder();
interface SourceRow {
  platform: string; handle: string; post_url: string; posted_at: number;
  n: number; over_budget: number; text: string | null; urls: string | null; is_roundup: number | null;
}
const missing = (ref: FeedSourceRef, reason:string):FeedSourceDetail =>
  ({...ref, status:'unavailable', steps:[], stepsTruncated:false, reason});

// Source bodies may be released only for permalink families whose public routes
// are established by the configured adapters; unknown feeds stay unavailable.
const publicArticleSlug=(value:string)=>value.length<=96 && /^[a-z][a-z0-9]{0,19}(?:-[a-z0-9]{1,20}){0,14}$/.test(value);
function registeredFeedPath(handle:string,u:URL,calendar:boolean):boolean {
  if(calendar) return true;
  const path=u.pathname, parts=path.split('/').filter(Boolean);
  if(handle==='airdropalert_calendar' && u.origin==='https://airdropalert.com')
    return /^\/calendar\/[^/]+\/?$/.test(path) && publicArticleSlug(parts[1]);
  if(handle==='pendle_points')return u.origin==='https://app.pendle.finance' && path==='/points';
  if(handle==='galxe_trending')return u.origin==='https://app.galxe.com' && /^\/quest\/[A-Za-z0-9][A-Za-z0-9_-]{0,31}\/GC[A-Za-z0-9_]{2,24}$/.test(path);
  const rss=(handle==='airdroptracker_rss' && u.origin==='https://www.airdroptracker.io') || (handle==='airdrops_io_rss' && u.origin==='https://airdrops.io');
  if(rss)return parts.length===1 && /^\/[^/]+\/?$/.test(path) && publicArticleSlug(parts[0]);
  const substack=(handle==='definvestor_substack' && u.origin==='https://www.thedefinvestor.com') || (handle==='threading_substack' && u.origin==='https://threadingontheedge.substack.com');
  return substack && /^\/p\/[^/]+\/?$/.test(path) && publicArticleSlug(parts[1]);
}

function publicReference(ref: FeedSourceRef): boolean {
  if (ref.handle.length>256 || ref.postUrl.length>2048 || isGamblingSourceHandle(ref.handle) || SENSITIVE.test(policyText(ref.handle+' '+ref.postUrl))) return false;
  let u:URL;
  try { u=new URL(ref.postUrl); } catch { return false; }
  if (u.protocol!=='https:' || u.port || u.username || u.password) return false;
  if (ref.platform==='telegram') return telegramMessageReference(ref.postUrl)?.handle===ref.handle.toLowerCase();
  if (ref.platform==='x') {
    const m=/^https:\/\/(?:www\.)?(?:twitter|x)\.com\/([a-z0-9_]+)\/status\/[1-9]\d{4,24}\/?$/i.exec(ref.postUrl);
    return Boolean(m && m[1].toLowerCase()===ref.handle.replace(/^@/,'').toLowerCase());
  }
  // Only demonstrably public permalink forms. An arbitrary slug/ref/UTM
  // value can be a credential even if its parameter name seems innocuous.
  const query=[...u.searchParams];
  const calendarSlug=query.length===1 && u.pathname==='/' && u.hostname==='airdropalert.com' && ref.handle==='airdropalert_calendar' &&
    query[0][0]==='aa_calendar_event' && publicArticleSlug(query[0][1]);
  const safeQuery=calendarSlug || (query.length<=2 && new Set(query.map(([k])=>k)).size===query.length &&
    query.every(([k,v])=> /^(?:id|p|post|post_id|article|article_id|page)$/.test(k) && /^[1-9]\d{0,11}$/.test(v)));
  const safeFragment=!u.hash || /^(?:#article|#comments|#content|#details|#overview)$/.test(u.hash);
  return ref.platform==='feed' && u.href===ref.postUrl && safeQuery && safeFragment &&
    registeredFeedPath(ref.handle,u,calendarSlug);
}
// Examine a normalized policy-only copy; never log candidate content.
const policyText = (s:string) => s.normalize('NFKC').replace(/[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/gu,'');
const SENSITIVE = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:gh[pousr]_[\w]{20,}|sk-(?:proj-)?[\w-]{24,})|\b(?:private[_ -]?key|(?:seed|recovery|backup)[_ -]?(?:phrase|words)|mnemonic|(?:access|refresh|auth)[_ -]?token|api[_ -]?key|password|authorization)\s*(?::|=|\bis\b|\bare\b|\bwas\b|\bequals\b)\s*\S+|\bBearer\s+[A-Za-z0-9._~-]{8,}|https?:\/\/[^\s/@:]+:[^\s/@]+@/i;

function sourceDetail(item:FeedItem,ref:FeedSourceRef,row:SourceRow|undefined):FeedSourceDetail {
  if(!publicReference(ref) || !row || row.n!==1) return missing(ref,'source-unavailable');
  if(row.over_budget) return missing(ref,'scan-budget-limit');
  if(!row.text?.trim() || !row.urls) return missing(ref,'empty-or-over-limit');
  let urls:string[];
  try {
    const x:unknown=JSON.parse(row.urls);
    if(!Array.isArray(x) || x.length>256 || !x.every(v=>typeof v==='string' && v.length<=2048)) return missing(ref,'unverified-source');
    urls=x;
  } catch { return missing(ref,'unverified-source'); }
  const evidenceLinks=urls.filter(url=>{
    if(url===ref.postUrl)return false;
    if(ref.platform==='telegram'){
      const origin=telegramMessageReference(ref.postUrl)?.url;
      if(origin && telegramMessageReference(url)?.url===origin)return false;
    }
    if(ref.platform==='x'){
      const origin=xStatusId(ref.postUrl);
      if(origin && xStatusId(url)===origin)return false;
    }
    return true;
  });
  const original=row.text;
  if (SENSITIVE.test(policyText(original)) || /<\/?(?:script|iframe|html|body|style)(?:\s|>)/i.test(original)
      || row.is_roundup===1 || isRoundupPost(original) || isMultiProjectRoundup(original,urls)
      || isReviewedBadgerWebsite(item) || isReviewedX1LastEpoch(item)
      || isGamblingPost({project:item.project,domain:item.domain,text:original,urls})
      || isCapturedSourceNoise({...item,sources:[ref],summary:original,steps:[],links:evidenceLinks.map(url=>({url,known:false}))})) {
    return missing(ref,'source-policy');
  }
  // No markdown, HTML or source actions are executed. Preserve line boundaries.
  const plain=original.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'');
  if(!plain.trim()) return missing(ref,'empty-capture');
  const bytes=enc.encode(plain);
  // TextDecoder(stream) drops only an unfinished multibyte tail.
  const limited=bytes.length>MAX_BYTES;
  const text=limited ? new TextDecoder().decode(bytes.subarray(0,MAX_BYTES),{stream:true}) : plain;
  const ellipse=/(?:…|\.{3})\s*$/u.test(text);
  const lost=plain!==original.replace(/\r\n?/g,'\n');
  // Never degrade a cut fragment into a complete task. Preserve valid earlier lines.
  const parseable=limited || ellipse ? completeStepPrefix(text) : text;
  const extracted=extractSourceSteps(parseable);
  const partial=limited || ellipse || lost || extracted.stepsTruncated;
  return {...ref,text,status:partial?'partial':'captured',steps:extracted.steps,
    stepsTruncated:extracted.stepsTruncated || limited || ellipse,
    ...(partial?{reason:limited?'display-size-limit':ellipse?'capture-ends-in-ellipsis':lost?'unsafe-controls-removed':'step-list-limit'}:{})};
}

/** Public item eligibility is recomputed, not inferred from possession of a hash, stale cache, or source URL. */
export async function loadSourceDetails(db:D1Database,id:string,context:(v:number|null)=>Promise<FeedRenderContext>):Promise<FeedSourceDetailResponse|null> {
  if(!VALID_ID.test(id)) return null;
  const row=await db.prepare(`SELECT c.id,c.project,c.ticker,c.domain,c.chains,c.task_types,c.summary,c.summary_source,
    c.risk_level,c.risk_reasons,c.score,c.source_count,c.surf_tier,c.surf_rank,c.first_seen,
    c.feed_last_seen AS last_seen,c.is_drop,f.gen,(SELECT last_run_at FROM cron_state WHERE key='feed_context') AS ctx_version
    FROM clusters c INNER JOIN feed_items f ON f.cluster_id=c.id WHERE c.id=?1 AND c.feed_last_seen IS NOT NULL AND COALESCE(c.is_drop,1)=1`).bind(id).first<ClusterFeedRow & {ctx_version:number|null;gen:number}>();
  if (!row) return null;
  // Refuse unusually large legacy clusters rather than feeding unbounded data into a public read.
  const cap=await db.prepare(`SELECT COUNT(*) n,MAX(oversized) oversized,SUM(size) size FROM (
    SELECT CASE WHEN length(CAST(urls AS BLOB))>16384 OR (?2=1 AND length(CAST(text AS BLOB))>?3) THEN 1 ELSE 0 END oversized, length(CAST(urls AS BLOB)) + CASE WHEN ?2=1 THEN length(CAST(text AS BLOB)) ELSE 0 END size
    FROM posts WHERE cluster_id=?1 LIMIT ?4)`).bind(id,row.is_drop==null?1:0,MAX_SCAN,MAX_POSTS+1).first<{n:number;oversized:number|null;size:number|null}>();
  if(!cap || cap.n===0 || cap.n>MAX_POSTS || cap.oversized || (cap.size??0)>262144) return null;
  let degraded=false;
  const render=await prepareFeedRender(db,[row],{...await context(row.ctx_version),onDegraded(){degraded=true;}});
  if(degraded) throw new Error('Cannot verify current public policy');
  const rendered=render(row).item;
  if(!rendered) return null;
  const item=publicDropItems([rendered])[0];
  if(!item) return null;
  const seen=new Set<string>();
  const refs=item.sources.slice(0,MAX_REFS).filter(ref=>{
    const key=JSON.stringify([ref.platform,ref.handle,ref.postUrl,ref.postedAt]);
    if(!publicReference(ref) || seen.has(key)) return false;
    seen.add(key); return true;
  });
  let raw:SourceRow[]=[];
  if(refs.length){
    // D1 only returns bodies that fit the aggregate validation budget. SQL
    // chooses in displayed-source order; a duplicate identity never yields content.
    const result=await db.prepare(`WITH refs(ord,platform,handle,url,stamp) AS (
      VALUES ${refs.map((_,i)=>'('+i+',?,?,?,?)').join(',')}
    ), costs AS (
      SELECT r.ord,s.platform,s.handle,p.post_url,p.posted_at,COUNT(*) n,MIN(p.id) pid,
        CASE WHEN COUNT(*)=1 AND length(CAST(p.text AS BLOB))<=? AND length(CAST(p.urls AS BLOB))<=16384
        THEN length(CAST(p.text AS BLOB))+length(CAST(p.urls AS BLOB)) END cost
      FROM refs r INNER JOIN posts p ON p.cluster_id=? AND p.post_url=r.url AND p.posted_at=r.stamp
      INNER JOIN sources s ON s.id=p.source_id AND s.enabled=1 AND s.handle=r.handle AND s.platform=r.platform
      GROUP BY r.ord,s.platform,s.handle,p.post_url,p.posted_at
    ), budget AS (SELECT *,SUM(COALESCE(cost,0)) OVER (ORDER BY ord) > ? over_budget FROM costs)
    SELECT b.platform,b.handle,b.post_url,b.posted_at,b.n,b.over_budget,
      CASE WHEN b.cost IS NOT NULL AND NOT b.over_budget THEN p.text END text,
      CASE WHEN b.cost IS NOT NULL AND NOT b.over_budget THEN p.urls END urls, p.is_roundup
      FROM budget b INNER JOIN posts p ON p.id=b.pid`)
      .bind(...refs.flatMap(r=>[r.platform,r.handle,r.postUrl,r.postedAt]),MAX_SCAN,id,MAX_ITEM_SCAN)
      .all<SourceRow>();
    raw=result.results ?? [];
  }
  // No edge cache. Reject captures if a concurrent ingestion, disable, policy
  // update or moderation changed this projection between the independent reads.
  const unchanged=await db.prepare(`SELECT 1 FROM clusters c JOIN feed_items f ON f.cluster_id=c.id
    WHERE c.id=?1 AND c.feed_last_seen IS NOT NULL AND COALESCE(c.is_drop,1)=1 AND f.gen=?2
    AND (SELECT last_run_at FROM cron_state WHERE key='feed_context') IS ?3`).bind(id,row.gen,row.ctx_version).first();
  if(!unchanged) return null;
  return {schemaVersion:1,id,scope:'displayed-public-references',sources:refs.map(ref=>sourceDetail(item, ref,
    raw.find(r=>r.post_url===ref.postUrl && r.posted_at===ref.postedAt && r.platform===ref.platform && r.handle===ref.handle)))};
}

import { createHash } from 'node:crypto';
import { MARKET_SECTIONS_ORDER } from '../shared/constants';
import { freshness } from '../shared/freshness';
import { summarizeSourceHealth, SOURCE_PLATFORM_STALL_MS } from '../shared/sourceHealth';
import { findGamblingAirdropViolations, isGamblingFeedItem } from '../shared/gamblingFilter';
import { countPublishers, publisherOf } from '../shared/publishers';
import { tokenomicsAllocationEvidence } from '../shared/numericProjectTitle';
import { filterPublicMarkets } from '../shared/publicMarkets';
import type { AirdropFeed, FeedItem, MarketsResponse, SourceHealth } from '../shared/types';
import { publicFeedItem, publicCard, publicTge } from './public-shape';
import { isPublicDropNoise } from '../shared/dropNoise';
import { collectCrossSortMaterial, inspectCardFidelity } from './card-quality';
import { duplicateFeedCandidates } from './feed-duplicates';

export const SITE = 'https://katsugtgz.github.io/web3-data-dashboard/';
export const WORKER = 'https://web3-radar.naufalmahdi0902.workers.dev/';
export const AUDIT_SURFACES=['live:health','live:feed:score','live:feed:new','live:airdrops','live:markets','live:sources','snapshot:feed','snapshot:airdrops','snapshot:markets','snapshot:sources','ui:html','ui:origin'] as const;
export const PAGE_LIMIT = 100;
export const MAX_PAGES = 8;
export const MAX_BYTES = 8 * 1024 * 1024;
export const SNAPSHOT_BUDGET_MS = 30 * 3600_000; // Daily snapshot + scheduling allowance.
const KNOWN_BAD = '6a72652d3d98e5a2078286ef5d47dd2c660a8a01';
const EXPECTED_HEALTH = ['airdrops', ...MARKET_SECTIONS_ORDER.map(id=>'markets:'+id)];
const REVIEW_IDS = new Set(['3980bdfc7e90022e4123b498dea7d00e8699beaf','a4d24904220ebf4410a1378f04f3a8b99707d63a']);
export type Severity = 'fail' | 'review' | 'unavailable';
export type Finding = {
  rule: string; surface: string; severity: Severity; key: string;
  fingerprint: string; evidence: Record<string, unknown>;
};
export type Check = { surface: string; status: 'observed' | 'unavailable'; count?: number; pages?: number; complete?: boolean; newest_content_at?: number; bytes?: number; sha256?: string };
export type Report = {
  schema_version: 1; observed_at: string; revision: string; mode: 'read_only';
  status: 'pass' | 'review' | 'fail' | 'incomplete';
  findings: Finding[]; checks: Check[];
  metrics: Record<string, Record<string, number | string | boolean | null>>;
  limitations: string[];
};
export type Read = (url: URL, format: 'json' | 'html') => Promise<{ value: unknown; bytes: number; sha256: string }>;
const digest = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
const obj = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('invalid object');
  return x as Record<string, unknown>;
};
const arr = (x: unknown): unknown[] => {
  if (!Array.isArray(x)) throw new Error('invalid array');
  return x;
};
const str = (x: unknown) => typeof x === 'string' && x.length > 0;
const identity = (x: unknown) => typeof x === 'string' && x.trim().length > 0;
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const text = (x: unknown, max = 160) => typeof x === 'string' ? x.slice(0,max).replace(/[\x00-\x1f\x7f]/g, ' ') : '';
const stableKey = (x: unknown, prefix: string) => typeof x === 'string' && /^[A-Za-z0-9:_./-]{1,160}$/.test(x) ? x : prefix + ':' + digest(String(x)).slice(0,16);
const metricKey=(key:string)=>stableKey(key,'metric');
const stamp = (x: unknown, now: number) => finite(x) && x > 0 && x <= now + 120_000;
// Card.updatedTs is explicitly Unix seconds; reject unknown units, malformed
// values and impossible calendar range as unknown, not future-date proof.
function historicalUpdateMs(value:unknown):number|null {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<=0||value>=Date.UTC(10000,0,1)/1000)return null;
  return value*1000;
}
// TGE dates are date-only or month-only ISO. Never guess a year, timezone,
// locale-specific text, invalid calendar day or an actual day in the month.
function specifiedDateStart(value:string):number|null {
  const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value.trim());
  if(!m)return null;
  const y=Number(m[1]),month=Number(m[2]),day=m[3]===undefined?1:Number(m[3]);
  if(y<1000||month<1||month>12||day<1||day>31)return null;
  const at=Date.UTC(y,month-1,day),d=new Date(at);
  return d.getUTCFullYear()===y&&d.getUTCMonth()===month-1&&d.getUTCDate()===day?at:null;
}

export async function readPublic(url: URL, format: 'json' | 'html') {
  // Exact origin/path allowlist. No third-party links from the feed, redirects, auth, or writes.
  const site = new URL(SITE), worker = new URL(WORKER);
  const live = url.origin === worker.origin && /^\/(health|feed\.json|airdrops\.json|markets\.json|sources\.json)$/.test(url.pathname);
  const pages = url.origin === site.origin && [site.pathname, ...['radar-origin.json','data/feed.json','data/airdrops.json','data/markets.json','data/sources.json'].map(p=>site.pathname+p)].includes(url.pathname);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !(live || pages)
       || (url.search && !(live && url.pathname === '/feed.json'))) throw new Error('not an allowed public observation URL');
  const res = await fetch(url, { method:'GET', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(15_000), headers:{Accept:format === 'json' ? 'application/json' : 'text/html', ...(live ? {Origin:site.origin}: {})} });
  if (!res.ok) { await res.body?.cancel(); throw new Error('HTTP '+res.status); }
  if (live && url.pathname !== '/health' && !['*',site.origin].includes(res.headers.get('Access-Control-Allow-Origin') ?? '')) { await res.body?.cancel(); throw new Error('browser CORS not allowed'); }
  if (!res.body) throw new Error('empty response stream');
  const reader = res.body.getReader();
  let size = 0; const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) throw new Error('response exceeds byte limit');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(()=>{}); }
  const body = Buffer.concat(chunks);
  return {value:format === 'json' ? JSON.parse(body.toString('utf8')) : body.toString('utf8'), bytes:size, sha256:digest(body)};
}

// Optional exact public details payloads may be passed from a separately bounded
// targeted audit. The default scheduled observer does not fetch source details.
export async function audit(read: Read = readPublic, now = Date.now(), revision = 'unknown', observeItem?: (item:FeedItem)=>void, sourceDetails?: ReadonlyMap<string,unknown>, sourceObserver?: {item:(item:FeedItem)=>void;source:(source:SourceHealth)=>void}): Promise<Report> {
  const crossSort=collectCrossSortMaterial();
  const report: Report = {schema_version:1,observed_at:new Date(now).toISOString(),revision,mode:'read_only',status:'pass',findings:[],checks:[],metrics:{},
    limitations:['Bounded live score/new scans: at most 800 rows per sort; overlap possible; not the entire database.',
      'Policy matches and observed contradictions are not independent verification of every source claim. Source text is untrusted data.',
      'Source counts represent independent publishers, not post count; public evidence may be truncated.',
      'Fidelity markers are review candidates, not authoritative source instructions. Legacy source completeness is unknown; supplied evidence covers only exact displayed source refs. No source-detail requests are made by the default audit.',
      'Cross-sort agreement covers observed overlapping IDs only; missing counterparts, unavailable surfaces and bounded continuation are not evidence of agreement or failure.',
      'UI checks verify served HTML, configured origin and CORS, not rendered clicks or layout. No authenticated or direct database access.',
      'Timestamped snapshot feeds use the daily publication budget, not the live market SLA; the sources registry has no publication timestamp.',
      'Public GETs perform no direct writes; Worker read-through feed cache maintenance may update its stored read model.']};
  const add = (rule: string,surface: string,severity: Severity,key:string,evidence:Record<string,unknown>={}) => {
    const fingerprint=digest([rule,surface,key].join('|')).slice(0,24);
    const existing=report.findings.find(f=>f.fingerprint===fingerprint);
    // Deduplicate findings without hiding repeated matches. Occurrences are
    // observations within this surface, not a count of unique entities.
    if(existing)existing.evidence.occurrences=Number(existing.evidence.occurrences)+1;
    else report.findings.push({rule,surface,severity,key,fingerprint,evidence:{...evidence,occurrences:1}});
  };
  const check = async (surface:string,url:URL,fn:(value:unknown)=>number|void,format:'json'|'html'='json') => {
    try {
      const r = await read(url,format); const count=fn(r.value);
      report.checks.push({surface,status:'observed',bytes:r.bytes,sha256:r.sha256,...(typeof count==='number'?{count}:{})});
    } catch (e) {
      add('observation_unavailable',surface,'unavailable',surface,{reason:text(e instanceof Error?e.message:'unknown')});
      report.checks.push({surface,status:'unavailable'});
    }
  };
  const metric=(surface:string,key:string,value:number|string|boolean|null)=>{
    (report.metrics[surface]??={})[metricKey(key)]=value;
  };
  const inc=(surface:string,key:string,amount:number)=>metric(surface,key,Number(report.metrics[surface]?.[metricKey(key)]??0)+amount);
  const age = (surface:string,key:string,at:unknown,failed=false,snapshot=false) => {
    metric(surface,key+':age_minutes',stamp(at,now)?Math.max(0,Math.floor((now-(at as number))/60_000)):null);
    if (!stamp(at,now)) { add('invalid_timestamp',surface,'fail',key,{timestamp:finite(at)?at:null});return; }
    const time=at as number;
    if (snapshot ? now-time>SNAPSHOT_BUDGET_MS : freshness(key,Math.min(now,time),failed,now)!=='fresh')
      add('stale_data',surface,snapshot?'review':'fail',key,{age_minutes:Math.floor((now-time)/60_000),refresh_failed:failed});
    else if (snapshot && failed) add('snapshot_refresh_failed',surface,'review',key);
  };
  // Review only, not a deduplication decision. Same normalized tokenomics
  // wording repeated under distinct IDs by one publisher may be a cross-post;
  // neither card nor its source refs are changed or merged.
  type TokenomicsGroup = {ids:Set<string>; refs:Set<string>; issuer:string; publisher:string};
  const tokenomicsGroups = new Map<string, Map<string, TokenomicsGroup>>();
  const duplicateRows = new Map<string,FeedItem[]>();
  const inspectItems = (surface:string,values:unknown[],seen:Set<string>) => {
    for (const raw of values) {
      const item=publicFeedItem(raw);
      const rows=duplicateRows.get(surface)??[];
      if(rows.length<2000)rows.push(item);
      duplicateRows.set(surface,rows);
      const id=stableKey(item.id,'item');
      if (seen.has(id)) add('duplicate_feed_id',surface,'review',id);
      seen.add(id);
      if(surface==='live:feed:score'||surface==='live:feed:new'){crossSort.observe(surface==='live:feed:score'?'score':'new',item);sourceObserver?.item(item);}
      const fidelity=inspectCardFidelity(item,sourceDetails?.get(item.id));
      inc(surface,'fidelity_observations',1);
      for(const coverage of ['unknown','partial','unavailable','captured_displayed_refs'] as const)
        inc(surface,'source_detail_'+coverage,Number(fidelity.sourceCoverage===coverage));
      inc(surface,'legacy_four_step_rows',Number(fidelity.fourStepRows));
      inc(surface,'summary_ellipsis_rows',Number(fidelity.summaryTailEllipsis));
      inc(surface,'step_ellipsis_rows',Number(fidelity.stepTailEllipsisCount>0));
      inc(surface,'term_ellipsis_rows',Number(fidelity.termTailEllipsis.length>0));
      inc(surface,'visible_step_gap_rows',Number(fidelity.issues.includes('summary_ordered_step_gap')));
      inc(surface,'captured_step_gap_rows',Number(fidelity.issues.includes('captured_ordered_step_gap')));
      if(fidelity.issues.length)add('feed_fidelity_review',surface,'review',id,{
        issues:fidelity.issues,source_coverage:fidelity.sourceCoverage,visible_ordered_steps:fidelity.visibleOrderedSteps,
        extracted_steps:fidelity.extractedSteps,step_ellipsis_count:fidelity.stepTailEllipsisCount,term_ellipsis_fields:fidelity.termTailEllipsis,source_counts:fidelity.sourceCounts,untrusted_source_text:true,
      });
      const noise=isPublicDropNoise(item);
      if(noise)add('public_drop_noise_candidate',surface,'review',id,{policy:'public_drop_noise',untrusted_source_text:true});
      const prohibited=item.id===KNOWN_BAD || isGamblingFeedItem(item);
      if (prohibited) add('excluded_content',surface,'fail',id,{
        regression_fixture:item.id===KNOWN_BAD, project:text(item.project), summary_excerpt:text(item.summary,240), cost:text(item.cost),
        source_ref_count:item.sources.length, source_refs:item.sources.slice(0,3).map(s=>({platform:text(s.platform),handle:text(s.handle),post_url:text(s.postUrl,300)})), untrusted_source_text:true,
      });
      if (REVIEW_IDS.has(item.id)) add('historical_policy_review',surface,'review',id,{project:text(item.project),summary_excerpt:text(item.summary,240),cost:text(item.cost),untrusted_source_text:true});
      else if(!prohibited && /\b(?:prediction markets?|tradable (?:yes|no) (?:and|&) (?:yes|no)|gacha (?:raffle|waitlist)|paid (?:draws?|raffles?))\b/i.test([item.summary,...(item.steps??[])].join(' ')))
        add('policy_candidate',surface,'review',id,{project:text(item.project),summary_excerpt:text(item.summary,240),cost:text(item.cost),untrusted_source_text:true});
      if(surface.startsWith('live:feed:')&&item.risk?.level==='ok'&&!prohibited&&!noise&&!fidelity.issues.length&&!REVIEW_IDS.has(item.id))observeItem?.(item);
      const knownPublishers=countPublishers(item.sources.map(s=>s.platform+':'+s.handle));
      const titleEvidence=item.summarySource==='rule'&&!item.domain&&!item.ticker&&!item.links.length&&item.summary.length<=1200&&item.sources.length<=10
        ? tokenomicsAllocationEvidence(item.summary) : undefined;
      if(titleEvidence && (item.project===titleEvidence.issuer||item.project===titleEvidence.allocation) &&
          item.sourceCount===1 && knownPublishers===1 && item.sources.length>0){
        const publisher=publisherOf(item.sources[0].platform+':'+item.sources[0].handle);
        const key=digest([publisher,item.summary].join('|')).slice(0,24);
        const groups=tokenomicsGroups.get(surface)??new Map<string,TokenomicsGroup>();
        tokenomicsGroups.set(surface,groups);
        const group=groups.get(key)??{ids:new Set<string>(),refs:new Set<string>(),issuer:titleEvidence.issuer,publisher};
        group.ids.add(id);
        for(const source of item.sources) if(source.postUrl.length<=2048) group.refs.add(digest(source.postUrl));
        groups.set(key,group);
      }
      if (!Number.isInteger(item.sourceCount)||item.sourceCount<knownPublishers)
        add('publisher_count_inconsistent',surface,'review',id,{declared:item.sourceCount,visible_publisher_lower_bound:knownPublishers});
      const claims=[item.summary,...(item.steps??[])].join(' ');
      // Review-only, not a policy verdict: require an affirmative explicit USD fee clause.
      if (/^free$/i.test(item.cost??'') && /\b(?:entry|registration|participation) fee\s*:\s*\$[1-9]\d*(?:\.\d+)?\b/i.test(claims))
        add('free_fee_conflict',surface,'review',id,{cost:text(item.cost),summary_excerpt:text(claims,240),untrusted_source_text:true});
      if (item.rewardPool!==undefined && (typeof item.rewardPool!=='string'||!item.rewardPool.trim()))
        add('invalid_reward_claim',surface,'review',id);
      if (!stamp(item.firstSeen,now)||!stamp(item.lastSeen,now)||item.firstSeen>item.lastSeen) add('item_timestamp_conflict',surface,'review',id);
      if (item.deadlineAt!==undefined && (!finite(item.deadlineAt)||item.deadlineAt<=0)) add('invalid_deadline',surface,'review',id);
    }
    return values.length;
  };
  const scan = async (sort:'score'|'new') => {
    const surface='live:feed:'+sort;let cursor:string|undefined;let pages=0, count=0, newest=0;const seen=new Set<string>(),cursors=new Set<string>();
    const hashes:string[]=[];
    try {
      for (;pages<MAX_PAGES;) {
        const url = new URL('feed.json',WORKER); url.searchParams.set('sort',sort);url.searchParams.set('limit',String(PAGE_LIMIT));
        if(cursor) url.searchParams.set('cursor',cursor);
        const r=await read(url,'json'); hashes.push(r.sha256);const body=obj(r.value),items=arr(body.items);
        if (items.length>PAGE_LIMIT) throw new Error('page exceeds declared limit');
        if(!stamp(body.generatedAt,now)) {if(!(body.generatedAt===0&&items.length===0))add('invalid_timestamp',surface,'fail','page:'+pages);} else newest=Math.max(newest,body.generatedAt as number);
        count+=inspectItems(surface,items,seen);pages++;
        if(body.cursor===undefined||body.cursor===null||body.cursor==='') {cursor=undefined;break;}
        if(typeof body.cursor!=='string'||body.cursor.length>4096||cursors.has(body.cursor)) throw new Error('invalid or repeated cursor');
        cursor=body.cursor;cursors.add(cursor);
      }
      if(!count) add('empty_feed',surface,'review',surface);
      else age(surface,'drops',newest);
      report.checks.push({surface,status:'observed',pages,count,complete:!cursor,newest_content_at:newest,sha256:digest(hashes.join('|'))});
    }catch(e){
      add('observation_unavailable',surface,'unavailable',surface,{reason:text(e instanceof Error?e.message:'unknown'),observed_count:count});
      report.checks.push({surface,status:'unavailable',pages,count,complete:false});
    }
  };
  const inspectAirdrops=(surface:string,value:unknown,snapshot:boolean)=>{
    const body=obj(value),cards=arr(body.cards).map(publicCard),tge=arr(body.tge).map(publicTge);age(surface,'airdrops',body.fetchedAt,body.refreshFailed===true,snapshot);
    if(!cards.length) add('empty_airdrops',surface,'review',surface);
    const ids=new Set<string>();
    let futureUpdates=0,unknownUpdates=0,futureLaunches=0,unknownLaunches=0;
    for(const card of cards){
      const key=str(card.id)?stableKey(card.id,'card'):'card:'+digest(JSON.stringify([card.n,card.t,card.source])).slice(0,24);
      if(str(card.id)){if(ids.has(key))add('duplicate_airdrop_id',surface,'review',key);ids.add(key);}
      const updated=historicalUpdateMs(card.updatedTs);
      if(updated===null)unknownUpdates++;
      else if(updated>now+120_000){
        futureUpdates++;
        add('future_historical_update',surface,'review',key,{project:text(card.n),updated_ts_seconds:card.updatedTs,observed_at:report.observed_at,untrusted_source_text:true});
      }
    }
    for(const entry of tge){
      if(!/^token live$/i.test(entry.s.trim()))continue;
      const start=specifiedDateStart(entry.d);
      if(start===null)unknownLaunches++;
      else if(start>now){
        futureLaunches++;
        const key='tge:'+digest(JSON.stringify([entry.n,entry.t,entry.source,entry.d.trim()])).slice(0,24);
        add('future_token_live_date',surface,'review',key,{project:text(entry.n),ticker:text(entry.t),reported_date:text(entry.d,24),observed_at:report.observed_at,untrusted_source_text:true});
      }
    }
    metric(surface,'future_historical_updates',futureUpdates);metric(surface,'historical_update_unknown',unknownUpdates);
    metric(surface,'future_token_live_dates',futureLaunches);metric(surface,'token_live_date_unknown',unknownLaunches);
    const issues=findGamblingAirdropViolations(body as unknown as AirdropFeed);
    for(const v of issues) add('excluded_airdrop_content',surface,'fail',digest(v).slice(0,16),{excerpt:text(v,240),untrusted_source_text:true});
    const counts=obj(body.counts);if(!finite(counts.active)||!finite(counts.preToken))throw new Error('invalid airdrop counts');if(counts.active!==cards.length) add('airdrop_count_mismatch',surface,'review',surface,{declared:counts.active,actual:cards.length});
    return cards.length;
  };
  const inspectMarkets=(surface:string,value:unknown,snapshot:boolean)=>{
    const body=obj(value),sections=arr(body.sections);const seen=new Set<string>();let count=0;
    for(const raw of sections){const sec=obj(raw);if(!str(sec.id))throw new Error('invalid market id');const id=String(sec.id);if(seen.has(id))add('duplicate_market_section',surface,'fail',id);seen.add(id);
      const cols=arr(sec.cols),rows=arr(sec.rows);count+=rows.length;metric(surface,id+':rows',rows.length);
      if(!cols.length||!cols.every(str))throw new Error('invalid market columns');
      age(surface,'markets:'+id,sec.fetchedAt,sec.stale===true||sec.refreshFailed===true,snapshot);
      if(!rows.length)add('empty_market_section',surface,'review',stableKey(id,'section'));
      for(const rawRow of rows){
        const row=obj(rawRow),cells=arr(row.cells);
        // The same row must retain its finding across ranking changes. When
        // the upstream omits an ID, hash the observed content; never its index.
        const rowKey=stableKey(id,'section')+':'+(identity(row.id)?'id:'+stableKey(row.id,'row'):'row:'+digest(JSON.stringify({cells,sortValues:row.sortValues})).slice(0,24));
        if(cells.length!==cols.length||(row.sortValues!==undefined&&arr(row.sortValues).length!==cols.length))add('market_column_mismatch',surface,'fail',rowKey,{columns:cols.length,cells:cells.length});
        const invalid=cells.filter(cell=>typeof cell!=='string').length;
        if(invalid) add('invalid_market_cells',surface,'fail',rowKey,{cells:cells.length,non_string_cells:invalid});
      }
    }
    for(const id of MARKET_SECTIONS_ORDER) if(!seen.has(id))add('missing_market_section',surface,'fail',id);
    const typed=body as unknown as MarketsResponse;const clean=filterPublicMarkets(typed);
    if(clean!==typed)add('excluded_market_content',surface,'fail',surface,{original_sections:sections.length,kept_sections:clean.sections.length,original_rows:count,kept_rows:clean.sections.reduce((n,s)=>n+s.rows.length,0)});
    return count;
  };
  const inspectSources=(surface:string,value:unknown)=>{
    const rows=arr(value);if(!rows.length)throw new Error('empty registry');const seen=new Set<string>();const statuses={ok:0,degraded:0,down:0};
    const uniqueSources: Parameters<typeof summarizeSourceHealth>[0] = [];
    const ambiguousPlatforms=new Set<string>();
    const recordsByKey=new Map<string,typeof uniqueSources[number]>();
    for(const raw of rows){const s=obj(raw);if(!identity(s.id)||!identity(s.platform)||!identity(s.handle)||typeof s.status!=='string'||!['ok','degraded','down'].includes(s.status)||!(s.lastOkAt===null||stamp(s.lastOkAt,now)))throw new Error('invalid source health');
      if(surface==='live:sources')sourceObserver?.source(s as unknown as SourceHealth);
      statuses[s.status as keyof typeof statuses]++;const key=stableKey(s.id,'source');const source={platform:s.platform as string,status:s.status as keyof typeof statuses,lastOkAt:s.lastOkAt as number|null};
      if(seen.has(key)){
        add('duplicate_source',surface,'review',key);
        const previous=recordsByKey.get(key)!;
        if(previous.platform!==source.platform||previous.status!==source.status||previous.lastOkAt!==source.lastOkAt){
          ambiguousPlatforms.add(previous.platform);ambiguousPlatforms.add(source.platform);
        }
      }else {uniqueSources.push(source);recordsByKey.set(key,source);}
      seen.add(key);
      if(s.status==='down')add('source_review_required',surface,'review',key,{last_ok_at:s.lastOkAt,reason:s.lastOkAt===null||now-(s.lastOkAt as number)>7*86400_000?'last success unknown or older than seven days':'source reported down'});
    }
    if(statuses.degraded)add('source_degraded',surface,'review','degraded',{count:statuses.degraded});
    for(const [status,count] of Object.entries(statuses))metric(surface,'source_'+status,count);
    const ingestion=summarizeSourceHealth(uniqueSources,now);
    for(const [platform,group] of Object.entries(ingestion.platforms)){
      const key=stableKey(platform,'platform');
      for(const [name,value] of Object.entries(group))metric(surface,'platform:'+key+':'+name,value);
      if(group.stalled&&!ambiguousPlatforms.has(platform))add('source_platform_stalled',surface,surface==='live:sources'?'fail':'review',key,{...group,threshold_ms:SOURCE_PLATFORM_STALL_MS,reason:'zero healthy sources and no reported successful poll within threshold'});
    }
    return rows.length;
  };
  await check('live:health',new URL('health',WORKER),value=>{
    const body=obj(value),snap=obj(body.snapshots);if(body.ok!==true||body.ready!==true)add('worker_not_ready','live:health','fail','health',{ok:body.ok,ready:body.ready});
    if(!Object.keys(snap).length)throw new Error('empty health snapshots');
    // The actual health registry uses versioned public snapshot keys; check every returned entry.
    for(const [key,v] of Object.entries(snap)){const s=obj(v);age('live:health',key,s.fetchedAt,s.ok!==true);if(s.status&&s.status!=='fresh')add('health_snapshot_not_fresh','live:health','fail',stableKey(key,'key'),{status:text(s.status)});}
    for(const key of EXPECTED_HEALTH) if(!Object.hasOwn(snap,key))add('missing_health_snapshot','live:health','fail',key);
    metric('live:health','ready',body.ready===true);metric('live:health','ok',body.ok===true);return Object.keys(snap).length;
  });
  for(const sort of ['score','new'] as const)await scan(sort);
  const cross=crossSort.finish(),crossSurface='live:feed:cross-sort';
  const sortChecks=report.checks.filter(c=>c.surface==='live:feed:score'||c.surface==='live:feed:new');
  const coverage=sortChecks.length!==2||sortChecks.some(c=>c.status!=='observed')?'unavailable':sortChecks.every(c=>c.complete===true)?'complete':'bounded';
  for(const [key,value] of Object.entries({score_unique:cross.scoreUnique,new_unique:cross.newUnique,overlap:cross.overlap,agree:cross.agree,
    material_conflicts:cross.conflicts.length,score_only:coverage==='complete'?cross.scoreOnly:null,new_only:coverage==='complete'?cross.newOnly:null,comparison_coverage:coverage}))
    metric(crossSurface,key,value);
  const observation=(surface:string)=>{
    const check=sortChecks.find(c=>c.surface===surface);
    return {status:check?.status??'unavailable',complete:check?.complete??false,
      sha256:check?.sha256??null,newest_content_at:check?.newest_content_at??null};
  };
  for(const conflict of cross.conflicts)add('cross_sort_material_conflict',crossSurface,'review',stableKey(conflict.id,'item'),{
    fields:conflict.fields,score_digests:conflict.score_digests,new_digests:conflict.new_digests,comparison_coverage:coverage,
    observed_at:report.observed_at,score_observation:observation('live:feed:score'),new_observation:observation('live:feed:new'),
  });
  for(const [prefix,base,snapshot] of [['live',WORKER,false],['snapshot',new URL('data/',SITE).href,true]] as const){
    if(snapshot) await check('snapshot:feed',new URL('feed.json',base),value=>{const b=obj(value);age('snapshot:feed','drops',b.generatedAt,false,true);const items=arr(b.items);if(!items.length)add('empty_feed','snapshot:feed','review','snapshot:feed');return inspectItems('snapshot:feed',items,new Set());});
    await check(prefix+':airdrops',new URL('airdrops.json',base),v=>inspectAirdrops(prefix+':airdrops',v,snapshot));
    await check(prefix+':markets',new URL('markets.json',base),v=>inspectMarkets(prefix+':markets',v,snapshot));
    await check(prefix+':sources',new URL('sources.json',base),v=>inspectSources(prefix+':sources',v));
  }
  await check('ui:html',new URL(SITE),value=>{if(typeof value!=='string'||!/<div\s+id=["']root["']/.test(value)||!/<script[^>]+type=["']module["']/.test(value))add('ui_shell_missing','ui:html','fail','html');},'html');
  await check('ui:origin',new URL('radar-origin.json',SITE),value=>{const b=obj(value);if(typeof b.apiBase!=='string'||b.apiBase.replace(/\/+$/,'')!==WORKER.replace(/\/+$/,''))add('ui_origin_mismatch','ui:origin','fail','origin',{configured_origin:text(b.apiBase)});});
  for(const [surface,groups] of tokenomicsGroups) for(const [key,group] of groups){
    if(group.ids.size<2||group.refs.size<2) continue;
    add('tokenomics_crosspost_review',surface,'review',key,{
      issuer:group.issuer,publisher:stableKey(group.publisher,'publisher'),
      cluster_ids:[...group.ids].sort().slice(0,10), distinct_cluster_count:group.ids.size,
      distinct_source_ref_count:group.refs.size, untrusted_source_text:true,
    });
  }
  for(const [surface,items] of duplicateRows) for(const candidate of duplicateFeedCandidates(items))
    add('duplicate_feed_project_review',surface,'review',candidate.key,{basis:candidate.basis,cluster_ids:candidate.cluster_ids,untrusted_source_text:true});
  report.findings.sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint));
  report.status=report.findings.some(f=>f.severity==='fail')?'fail':report.findings.some(f=>f.severity==='unavailable')?'incomplete':report.findings.some(f=>f.severity==='review')?'review':'pass';
  return report;
}

export function markdown(report:Report) {
  // Never interpolate untrusted source text or URLs into Markdown or workflow commands.
  const n=(surface:string,key:string)=>{
    const value=report.metrics[surface]?.[metricKey(key)];
    return typeof value==='number'&&Number.isFinite(value)?String(value):'unknown';
  };
  const fidelity=['live:feed:score','live:feed:new','snapshot:feed'].map(surface=>
    '- '+surface+': '+n(surface,'fidelity_observations')+' observed; '+n(surface,'summary_ellipsis_rows')+' summary ellipsis; '+
    n(surface,'visible_step_gap_rows')+' visible step-gap candidates; '+n(surface,'step_ellipsis_rows')+' step ellipsis; '+
    n(surface,'term_ellipsis_rows')+' term ellipsis; '+n(surface,'source_detail_unknown')+' source completeness unknown.');
  const cmp='live:feed:cross-sort',coverage=report.metrics[cmp]?.[metricKey('comparison_coverage')];
  fidelity.push('- Cross-sort ('+(['complete','bounded','unavailable'].includes(String(coverage))?coverage:'unknown')+'): '+
    n(cmp,'overlap')+' observed overlap; '+n(cmp,'agree')+' materially agreed; '+n(cmp,'material_conflicts')+' conflicts; unpaired IDs remain unknown.');
  const dates=['live:airdrops','snapshot:airdrops'].map(surface=>
    '- '+surface+': '+n(surface,'future_historical_updates')+' future historical updates; '+
    n(surface,'future_token_live_dates')+' future Token live dates; '+n(surface,'historical_update_unknown')+
    ' update dates unknown; '+n(surface,'token_live_date_unknown')+' Token live dates unknown.');
  return ['# Radar Watchdog', '', 'Observed at: '+report.observed_at,'Status: **'+report.status+'**','Mode: read-only',
    '', '## Coverage', ...report.checks.map(c=>'- '+c.surface+': '+c.status+(c.count!==undefined?' / '+c.count+' rows':'')+(c.complete===false?' (bounded/partial)':'')),
    '', '## Card fidelity (review signals, not source verification)', ...fidelity,
    '', '## Historical date review (never rewrites dates)', ...dates,
    '', '## Findings', ...(report.findings.length?report.findings.map(f=>'- '+f.severity+' / '+f.rule+' / '+f.surface+' / '+f.fingerprint):['- None within observed coverage.']),
    '', '## Limits', ...report.limitations.map(l=>'- '+l),'','Full evidence: report.json. Untrusted source fields are data only.',''].join('\n');
}

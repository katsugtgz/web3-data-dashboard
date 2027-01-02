import { DETAIL_PATH, loadSourceDetails } from './normalize/sourceDetails';
import { freshness } from '../../shared/freshness';
import { summarizeSourceHealth } from '../../shared/sourceHealth';
import { filterGamblingAirdropFeed, isGamblingSourceHandle } from '../../shared/gamblingFilter';
import { readPublicCampaignObservations } from './sources/opportunities';
import { earliestOpportunityCutoff, withOpportunities } from '../../shared/opportunities';
import { MARKET_SECTIONS_ORDER } from '../../shared/constants';
import { applyGalxeSunsetToAirdropFeed } from '../../shared/galxeSunset';
import { withOfficialTestnets } from '../../shared/officialTestnets';
import { dropUrlLessCards } from '../../shared/publicAirdrops';
import { filterPublicMarkets, isPublicSnapshot } from '../../shared/publicMarkets';
import type {
  AirdropFeed,
  FeedResponse,
  HealthResponse,
  MarketSection,
  MarketSector,
} from '../../shared/types';
import { runIfDue } from './lib/cronGate';
import { dispatchHeavyIngestIfDue, type HeavyDispatchEnv } from './lib/heavyDispatch';
import { readChunkedAirdropFeed } from './lib/snapshotChunks';
import {
  listSnapshotMeta,
  listSnapshotsByPrefix,
  markSnapshotError,
  readSnapshot,
  readSnapshotMeta,
  sha1Hex,
  toHealthMap,
  snapshotsReady,
  upsertSnapshot,
  type SnapshotMetaWithLenRow,
  type SnapshotRow,
} from './lib/db';
import {
  buildFeedLogoIndex,
  queryFeed,
  querySourcesHealth,
  type FeedLogoIndex,
  type IngestPostResult,
} from './normalize/cluster';
import { queryFeedItems, syncFeedContext, type FeedContext } from './normalize/feedItems';
import { decayClusterScores, refreshClusterEvidence } from './normalize/score';
import {
  AI_MAX_ATTEMPTS,
  createOpenAiCompatBinding,
  hasAiQuotaRemaining,
  summarizeClusterWithAi,
  type AiBindingLike,
} from './normalize/summarize';
import { loadKnownDomains, readKnownDomains, seedKnownDomains } from './safety';
import {
  backfillLegacyAirdropSources,
  buildCuratedAirdropFeed,
  filterAirdropFeedByDisabledSources,
  type CuratedSourceOutcome,
} from './sources/curated';
import { extractCandidateHandles, getTopCandidates, recordCandidates } from './sources/discover';
import { computeFeedBackoff, pollFeedBatch } from './sources/feeds';
import {
  enrichYieldRowIcons,
  fetchCryptoSection,
  fetchGithubSection,
  fetchTrendingSection,
  type MarketUrls,
} from './sources/markets';
import {
  ETHBEAT_BASE_API_URL,
  ETHBEAT_BASE_FALLBACK,
  ETHBEAT_BASE_SNAPSHOT_KEY,
  ETHBEAT_DAILY_REFRESH_MS,
  type EthbeatProjectSnapshot,
} from '../../shared/ethbeat';
import { readTestnetStatus, sampleTestnetsIfDue } from './sources/testnetStatus';
import { fetchEthbeatBase } from './sources/ethbeat';
import { SEED_SOURCES, syncSources } from './sources/registry';
import { pollTelegramBatch, pruneOldPosts } from './sources/telegram';
import { replayTelegramPosts, TELEGRAM_REPLAY_INTERVAL_MS, TELEGRAM_REPLAY_KEY } from './sources/telegramReplay';
import { pollXBatch } from './sources/x';

export interface Env extends HeavyDispatchEnv {
  DB: D1Database;
  /** Identifies the deployed version; stored feed items from any other version are re-rendered. */
  CF_VERSION_METADATA?: { id: string };
  /** Native Workers AI binding. When absent, the LLM_* / CF_* vars below supply an equivalent binding. */
  AI?: AiBindingLike;
  /** Base URL of an OpenAI-compatible `/chat/completions` endpoint (trailing slash tolerated). */
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  /** Overrides the model sent to the OpenAI-compatible endpoint (default `gpt-4o-mini`). */
  LLM_MODEL?: string;
  /** Cloudflare account id + API token: talks to Workers AI over REST when no `AI` binding exists. */
  CF_ACCOUNT_ID?: string;
  CF_API_TOKEN?: string;
  TG_BATCH_SIZE?: string;
  X_BATCH_SIZE?: string;
  FEED_BATCH_SIZE?: string;
  X_RSS_MIRROR_BASE?: string;
  AI_DAILY_MAX?: string;
  AI_SUMMARY_CHUNK?: string;
  SURF_AIRDROPS_URL?: string;
  ASSO7878_SHEET_URL?: string;
  ARNDXT_SHEET_URL?: string;
  PENDLE_POINTS_URL?: string;
  MERKL_OPPORTUNITIES_URL?: string;
  AIRDROPALERT_CALENDAR_URL?: string;
  COINGECKO_MARKETS_URL?: string;
  DEX_BOOSTS_URL?: string;
  GITHUB_SEARCH_URL?: string;
  ETHBEAT_BASE_URL?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
  'Access-Control-Max-Age': '86400',
};

const utf8Encoder = new TextEncoder();

const TEN_MIN_MS = 10 * 60_000;
const THIRTY_MIN_MS = 30 * 60_000;
const SIXTY_MIN_MS = 60 * 60_000;
const SIX_H_MS = 6 * 3_600_000;

const syncedDbs = new WeakSet<D1Database>();

/** Syncs static seed sources once per D1 instance; retries on transient failure. */
export async function ensureSourcesSynced(db: D1Database): Promise<void> {
  if (syncedDbs.has(db)) return;
  await syncSources(db, SEED_SOURCES);
  syncedDbs.add(db);
}

const REGISTERED_TG_HANDLES = new Set(
  SEED_SOURCES.filter(s => s.platform === 'telegram').map(s => s.handle.toLowerCase()),
);

/**
 * Parses a non-negative integer env var; falls back to `fallback` when unset,
 * non-numeric, or negative. Unlike `parseInt(...) || fallback`, an explicit
 * `0` is honored (0 is a real cap, not a missing value).
 */
function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

interface CryptoSnapshotBody {
  section: MarketSection;
  sectors: MarketSector[];
}

/**
 * Digest over the *exact response body*, so cache-miss requests produce the
 * same ETag as the stored 200 (and across isolates) whenever the payload is
 * unchanged. Loaders therefore exclude volatile clock fields from the body
 * itself (content-derived `generatedAt` for the feed; per-section
 * `fetchedAt` for markets) instead of omitting fields at digest time.
 */
async function bodyEtag(body: string): Promise<string> {
  return `"${await sha1Hex(body)}"`;
}
export { bodyEtag };

function jsonResponse(body: string, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(utf8Encoder.encode(body).byteLength),
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function notModified(etag: string, cacheControl: string): Response {
  return new Response(null, {
    status: 304,
    headers: {
      ...CORS_HEADERS,
      ETag: etag,
      'Cache-Control': cacheControl,
      Vary: 'Accept-Encoding',
    },
  });
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const norm = (v: string) => v.trim().replace(/^W\//i, '');
  const target = norm(etag);
  return ifNoneMatch.split(',').some(part => norm(part) === target || part.trim() === '*');
}

async function runIsolated(db: D1Database, key: string, nowMs: number, fn: () => Promise<unknown>): Promise<void> {
  try {
    const data = await fn();
    await upsertSnapshot(db, key, data, nowMs);
  } catch (err) {
    console.error(`cron-error:${key}`, err);
    await markSnapshotError(db, key, err, nowMs);
  }
}

function parseSnapshotJson<T>(row: SnapshotRow | null): T | null {
  if (!row?.body || row.body === '{}') return null;
  try {
    return JSON.parse(row.body) as T;
  } catch {
    return null;
  }
}

async function loadCachedSurf(db: D1Database): Promise<AirdropFeed | null> {
  try {
    const feed = parseSnapshotJson<AirdropFeed>(await readSnapshot(db, 'airdrops'));
    return feed ? filterGamblingAirdropFeed(backfillLegacyAirdropSources(feed)) : null;
  } catch (err) {
    console.error('cron-error:loadCachedSurf', err);
    return null;
  }
}

async function loadCachedAirdrops(
  db: D1Database,
): Promise<{ feed: AirdropFeed | null; fetchedAt: number; etag: string | null }> {
  let row: SnapshotRow | null = null;
  try {
    row = await readSnapshot(db, 'airdrops');
  } catch (err) {
    console.error('cron-error:loadCachedAirdrops', err);
  }
  const feed = toPublicAirdrops(parseSnapshotJson<AirdropFeed>(row));
  return {
    feed,
    fetchedAt: feed && row ? row.fetched_at : 0,
    etag: feed && row ? row.etag : null,
  };
}

const FEED_LOGO_INDEX_TTL_MS = 5 * 60_000;
const feedLogoIndexCache = new WeakMap<D1Database, { value: FeedLogoIndex; expiresAt: number }>();

async function loadFeedLogoIndex(db: D1Database, nowMs = Date.now()): Promise<FeedLogoIndex> {
  const cached = feedLogoIndexCache.get(db);
  if (cached && nowMs < cached.expiresAt) return cached.value;

  const [airdropsLoaded, defiLoaded] = await Promise.all([loadCachedAirdrops(db), loadCachedDefi(db)]);
  const value = buildFeedLogoIndex(airdropsLoaded.feed, defiLoaded.defi);
  feedLogoIndexCache.set(db, { value, expiresAt: nowMs + FEED_LOGO_INDEX_TTL_MS });
  return value;
}

const toPublicAirdrops = (feed: AirdropFeed | null): AirdropFeed | null =>
  feed && filterGamblingAirdropFeed(backfillLegacyAirdropSources(feed));

/**
 * Render inputs exactly as stored now. Unlike the best-effort loaders, a failed
 * read throws: an item rendered without its logos must not be stored as if it
 * had none.
 */
async function loadFreshFeedContext(db: D1Database): Promise<FeedContext> {
  const [known, airdrops, defi] = await Promise.all([
    readKnownDomains(db),
    readSnapshot(db, 'airdrops'),
    readSnapshot(db, 'markets:defi'),
  ]);
  return {
    allKnownDomains: known.allKnownDomains,
    logoIndex: buildFeedLogoIndex(
      toPublicAirdrops(parseSnapshotJson<AirdropFeed>(airdrops)),
      parseSnapshotJson<MarketSection>(defi),
    ),
  };
}

const feedContextCache = new WeakMap<D1Database, { version: number | null; value: FeedContext }>();

/**
 * Render inputs for one published version, kept until `syncFeedContext`
 * publishes the next. Caches the value, never the pending promise: Workers
 * forbids one request from awaiting another request's I/O.
 */
async function loadFeedContext(db: D1Database, version: number | null): Promise<FeedContext> {
  const cached = feedContextCache.get(db);
  if (cached?.version === version) return cached.value;
  const value = await loadFreshFeedContext(db);
  feedContextCache.set(db, { version, value });
  return value;
}

let processRevision: string | undefined;

/** Without version metadata (self-hosted server), stored items last for one process lifetime. */
function feedRevision(env: Env): string {
  return env.CF_VERSION_METADATA?.id || (processRevision ??= crypto.randomUUID());
}

async function loadCachedDefi(db: D1Database): Promise<{ defi: MarketSection | null; fetchedAt: number }> {
  let row: SnapshotRow | null = null;
  try {
    row = await readSnapshot(db, 'markets:defi');
  } catch (err) {
    console.error('cron-error:loadCachedDefi', err);
  }
  const defi = parseSnapshotJson<MarketSection>(row);
  return { defi, fetchedAt: defi && row ? row.fetched_at : 0 };
}

/** Exported for behavior tests: the AI-summary chunk/backlog seam. */
export async function postProcessIngest(env: Env, ingested: IngestPostResult[], nowMs: number): Promise<void> {
  // 1. Source auto-discovery from forwards + t.me/<handle> links
  if (ingested.length > 0) {
    const candidateJobs: Promise<void>[] = [];
    for (const res of ingested) {
      const selfHandle = res.sourceId.split(':')[1] ?? '';
      const handles = extractCandidateHandles(res.forwardedFrom, res.parsed.urls, selfHandle, REGISTERED_TG_HANDLES);
      if (handles.length > 0) {
        candidateJobs.push(recordCandidates(env.DB, handles, res.sourceId, nowMs));
      }
    }
    await Promise.all(candidateJobs);
  }

  // 2. AI summaries for eligible non-RISK clusters.
  // The clusters table itself is the single-source-of-truth priority queue:
  // a cluster still on its rule summary (summary_source = 'rule', non-risk,
  // below AI_MAX_ATTEMPTS, past ai_retry_after, has posts) is eligible, and
  // each tick drains up to AI_SUMMARY_CHUNK highest-priority clusters first
  // (score DESC, last_seen DESC) while persisting the remainder.
  // The native Workers AI binding wins. Without one, an OpenAI-compatible or
  // Workers AI REST binding is built from env; with no credentials at all the
  // clusters simply keep their rule summaries.
  const ai =
    env.AI ??
    createOpenAiCompatBinding({
      baseUrl: env.LLM_BASE_URL,
      apiKey: env.LLM_API_KEY,
      model: env.LLM_MODEL,
      cfAccountId: env.CF_ACCOUNT_ID,
      cfApiToken: env.CF_API_TOKEN,
    });
  const dailyMax = parseNonNegativeInt(env.AI_DAILY_MAX, 300);
  const chunk = Math.min(100, parseNonNegativeInt(env.AI_SUMMARY_CHUNK, 6));
  if (!ai || dailyMax <= 0 || chunk <= 0) return;
  if (!(await hasAiQuotaRemaining(env.DB, dailyMax, nowMs))) return;

  // Priority by score DESC, last_seen DESC; literal attempt cap and drop filter
  // match partial index clusters_ai_backlog.
  const backlog = await env.DB.prepare(
    `SELECT c.id, c.project, c.risk_level FROM clusters c
     WHERE c.summary_source = 'rule'
       AND c.risk_level != 'risk'
       AND c.ai_attempts < ${AI_MAX_ATTEMPTS}
       AND c.ai_retry_after <= ?1
       AND (c.is_drop IS NULL OR c.is_drop = 1)
       AND EXISTS (SELECT 1 FROM posts p JOIN sources s ON s.id = p.source_id WHERE p.cluster_id = c.id AND s.enabled = 1)
     ORDER BY c.score DESC, c.last_seen DESC
     LIMIT ?2`,
  )
    .bind(nowMs, chunk)
    .all<{ id: string; project: string; risk_level: 'ok' | 'warn' | 'risk' }>();

  if (!backlog.results?.length) return;

  // One windowed fetch instead of one query per backlog cluster (N+1):
  // results partitioned in JS preserves the 3-newest-per-cluster cap while
  // issuing a single D1 round trip.
  const placeholders = backlog.results.map((_, i) => `?${i + 1}`).join(', ');
  const texts = await env.DB.prepare(
    `SELECT cluster_id, text,
            ROW_NUMBER() OVER (PARTITION BY cluster_id ORDER BY posted_at DESC) AS rn
     FROM posts WHERE cluster_id IN (${placeholders})`,
  )
    .bind(...backlog.results.map(r => r.id))
    .all<{ cluster_id: string; text: string; rn: number }>();
  const textsByCluster = new Map<string, string[]>();
  for (const t of texts.results ?? []) {
    if (t.rn > 3) continue;
    let arr = textsByCluster.get(t.cluster_id);
    if (!arr) textsByCluster.set(t.cluster_id, (arr = []));
    arr.push(t.text);
  }

  await Promise.all(
    backlog.results.map(row =>
      summarizeClusterWithAi(ai, env.DB, {
        clusterId: row.id,
        project: row.project,
        rawTexts: (textsByCluster.get(row.id) ?? []).slice(0, 3),
        // Eligibility was already decided by the backlog filter; these flags
        // only open the gate inside summarizeClusterWithAi.
        isNewCluster: true,
        isNonLatinSource: true,
        riskLevel: row.risk_level,
        dailyMax,
        nowMs,
      }),
    ),
  );
}

export async function runOneMinCron(env: Env, nowMs: number): Promise<void> {
  await ensureSourcesSynced(env.DB);
  const batchSize = parseNonNegativeInt(env.TG_BATCH_SIZE, 4);
  if (batchSize > 0) {
    try {
      // One-shot: the interval outlives the 14-day replay window, so it never repeats.
      await runIfDue(env.DB, TELEGRAM_REPLAY_KEY, TELEGRAM_REPLAY_INTERVAL_MS, nowMs, async () => {
        const replayed = await replayTelegramPosts(env.DB, nowMs, () => loadCachedSurf(env.DB));
        await postProcessIngest(env, replayed, nowMs);
      });
    } catch (err) {
      console.error('cron-error:telegram-replay', err);
    }
  }
  const summary =
    batchSize > 0
      ? await pollTelegramBatch(env.DB, batchSize, nowMs, () => loadCachedSurf(env.DB))
      : { polled: 0, insertedPosts: 0, errors: 0, ingestedResults: [] };
  try {
    await postProcessIngest(env, summary.ingestedResults, nowMs);
  } catch (err) {
    console.error('cron-error:postProcessIngest:1m', err);
  }
}

async function loadCachedDefiLlamaAirdrops(db: D1Database, nowMs: number): Promise<AirdropFeed | null> {
  try {
    const loaded = await readChunkedAirdropFeed(db, 'airdrops:defillama', SIX_H_MS, nowMs);
    return loaded?.feed ?? null;
  } catch (err) {
    console.error('cron-error:loadCachedDefiLlamaAirdrops', err);
    return null;
  }
}

async function loadFreshCachedSheetFeed(
  db: D1Database,
  key: string,
  nowMs: number,
): Promise<{ feed: AirdropFeed; fetchedAt: number } | null> {
  try {
    return await readChunkedAirdropFeed(db, key, SIX_H_MS, nowMs, { requireOk: true, requireNonEmpty: true });
  } catch (err) {
    console.error(`cron-error:loadFreshCachedSheetFeed:${key}`, err);
    return null;
  }
}

async function recordCachedSheetHealth(
  db: D1Database,
  entries: { sourceId: string; fetchedAt: number }[],
): Promise<void> {
  if (entries.length === 0) return;
  await Promise.all(
    entries.map(async ({ sourceId, fetchedAt }) => {
      try {
        await db
          .prepare(
            `UPDATE sources
             SET last_ok_at = MAX(COALESCE(last_ok_at, 0), ?2),
                 last_polled_at = MAX(COALESCE(last_polled_at, 0), ?2),
                 status = 'ok',
                 fail_count = 0,
                 first_fail_at = NULL,
                 next_poll_at = NULL
             WHERE id = ?1`,
          )
          .bind(sourceId, fetchedAt)
          .run();
      } catch (err) {
        console.error(`cron-error:cached-sheet-health:${sourceId}`, err);
      }
    }),
  );
}

async function recordCuratedSourceOutcomes(
  db: D1Database,
  outcomes: CuratedSourceOutcome[],
  nowMs: number,
): Promise<void> {
  // Update health for sheet:* and curated-only feed:* sources (airdropalert_calendar
  // is owned by pollFeedBatch so its cursor and TTL stay independent).
  const tracked = outcomes.filter(o => o.sourceId && o.sourceId !== 'feed:airdropalert_calendar');
  if (tracked.length === 0) return;

  await Promise.all(
    tracked.map(async o => {
      try {
        if (o.ok) {
          await db
            .prepare(
              `UPDATE sources
               SET last_ok_at = ?2, last_polled_at = ?2, status = 'ok',
                   fail_count = 0, first_fail_at = NULL, next_poll_at = ?3
               WHERE id = ?1`,
            )
            .bind(o.sourceId!, nowMs, nowMs + THIRTY_MIN_MS)
            .run();
        } else {
          const prev = await db
            .prepare('SELECT fail_count, first_fail_at FROM sources WHERE id = ?1')
            .bind(o.sourceId!)
            .first<{ fail_count: number; first_fail_at: number | null }>();
          const backoff = computeFeedBackoff(prev?.fail_count ?? 0, prev?.first_fail_at ?? null, nowMs);
          await db
            .prepare(
              `UPDATE sources
               SET last_polled_at = ?2, fail_count = ?3, first_fail_at = ?4, status = ?5, next_poll_at = ?6
               WHERE id = ?1`,
            )
            .bind(o.sourceId!, nowMs, backoff.failCount, backoff.firstFailAt, backoff.status, backoff.nextPollAt)
            .run();
        }
      } catch (err) {
        console.error(`cron-error:curated-health:${o.sourceId}`, err);
      }
    }),
  );
}

export async function runFiveMinCron(env: Env, nowMs: number): Promise<void> {
  try {
    await dispatchHeavyIngestIfDue(env, nowMs);
  } catch (err) {
    console.error('cron-error:heavy-dispatch', err);
  }
  await ensureSourcesSynced(env.DB);
  const urls: MarketUrls = {
    coingeckoMarkets: env.COINGECKO_MARKETS_URL,
    dexBoosts: env.DEX_BOOSTS_URL,
    github: env.GITHUB_SEARCH_URL,
  };

  let inMemoryAirdrops: AirdropFeed | null = null;
  let airdropsLoaded = false;
  let airdropsFetchedAt = 0;
  let airdropsHasBody = false;
  let filteredPendingToken = 0;

  await Promise.all([
    (async () => {
      // Throttle curated multi-source refresh via metadata-only snapshots lookup
      // (30-min TTL), avoiding full 600KB body reads on sub-interval ticks.
      let prevMeta: SnapshotMetaWithLenRow | null = null;
      try {
        prevMeta = await readSnapshotMeta(env.DB, 'airdrops');
      } catch (err) {
        console.error('cron-error:readSnapshotMeta:airdrops', err);
      }
      if (prevMeta && prevMeta.body_len > 2) {
        airdropsHasBody = true;
        airdropsFetchedAt = prevMeta.fetched_at;
        if (prevMeta.ok === 1 && nowMs - prevMeta.fetched_at < THIRTY_MIN_MS) return;
      }

      const [prevLoaded, defiLlamaFeed, cachedAsso, cachedArndxt, sourceStates] = await Promise.all([
        !prevMeta || prevMeta.body_len > 2
          ? loadCachedAirdrops(env.DB)
          : Promise.resolve({ feed: null, fetchedAt: 0, etag: null }),
        loadCachedDefiLlamaAirdrops(env.DB, nowMs),
        loadFreshCachedSheetFeed(env.DB, 'airdrops:asso7878', nowMs),
        loadFreshCachedSheetFeed(env.DB, 'airdrops:arndxt', nowMs),
        (async () => {
          const disabledSourceIds = new Set<string>();
          const deferredSourceIds = new Set<string>();
          try {
            const res = await env.DB.prepare(
              `SELECT id, enabled, status, next_poll_at
               FROM sources
               WHERE platform IN ('sheet', 'feed')`,
            ).all<{ id: string; enabled: number; status: string | null; next_poll_at: number | null }>();
            for (const row of res.results ?? []) {
              const lowerId = row.id.toLowerCase();
              if (row.enabled === 0) {
                disabledSourceIds.add(lowerId);
              } else if (
                row.next_poll_at != null &&
                row.next_poll_at > nowMs &&
                (lowerId !== 'feed:airdropalert_calendar' || row.status !== 'ok')
              ) {
                deferredSourceIds.add(lowerId);
              }
            }
          } catch (err) {
            console.error('cron-error:curated-sources-state', err);
          }
          return { disabledSourceIds, deferredSourceIds };
        })(),
      ]);

      // Fresh offloaded sheet snapshots bypass live CSV parsing (keeping Worker
      // CPU well under 10 ms) and should never be blocked by prior live backoff.
      const cachedSheetHealth: { sourceId: string; fetchedAt: number }[] = [];
      if (cachedAsso && !sourceStates.disabledSourceIds.has('sheet:asso7878_sheet')) {
        sourceStates.deferredSourceIds.delete('sheet:asso7878_sheet');
        cachedSheetHealth.push({ sourceId: 'sheet:asso7878_sheet', fetchedAt: cachedAsso.fetchedAt });
      }
      if (cachedArndxt && !sourceStates.disabledSourceIds.has('sheet:arndxt_sheet')) {
        sourceStates.deferredSourceIds.delete('sheet:arndxt_sheet');
        cachedSheetHealth.push({ sourceId: 'sheet:arndxt_sheet', fetchedAt: cachedArndxt.fetchedAt });
      }

      const prevFeed = prevLoaded.feed;
      try {
        const res = await buildCuratedAirdropFeed({
          nowMs,
          surfUrl: env.SURF_AIRDROPS_URL,
          asso7878Url: env.ASSO7878_SHEET_URL,
          arndxtUrl: env.ARNDXT_SHEET_URL,
          pendleUrl: env.PENDLE_POINTS_URL,
          merklUrl: env.MERKL_OPPORTUNITIES_URL,
          airdropAlertUrl: env.AIRDROPALERT_CALENDAR_URL,
          defiLlamaFeed,
          cachedAsso7878Feed: cachedAsso?.feed ?? null,
          cachedArndxtFeed: cachedArndxt?.feed ?? null,
          prevFeed,
          disabledSourceIds: sourceStates.disabledSourceIds,
          deferredSourceIds: sourceStates.deferredSourceIds,
          onOutcomes: async outcomes => {
            await Promise.all([
              recordCuratedSourceOutcomes(env.DB, outcomes, nowMs),
              recordCachedSheetHealth(env.DB, cachedSheetHealth),
            ]);
          },
        });
        await upsertSnapshot(env.DB, 'airdrops', res.feed, nowMs);
        feedLogoIndexCache.delete(env.DB);
        inMemoryAirdrops = res.feed;
        airdropsLoaded = true;
        airdropsHasBody = true;
        airdropsFetchedAt = nowMs;
      } catch (err) {
        console.error('cron-error:airdrops', err);
        await markSnapshotError(env.DB, 'airdrops', err, nowMs);
        let fallbackFeed = prevFeed;
        let lostFilterRace = false;
        if (prevFeed && sourceStates.disabledSourceIds.size > 0) {
          const filtered = filterAirdropFeedByDisabledSources(prevFeed, sourceStates.disabledSourceIds);
          if (filtered !== prevFeed) {
            try {
              const body = JSON.stringify(filtered);
              const etag = await bodyEtag(body);
              const pendingToken = Math.max(nowMs, 1);
              const [updateRes] = await env.DB.batch([
                env.DB.prepare(
                  `UPDATE snapshots
                   SET body = ?2, etag = ?3
                   WHERE key = ?1 AND fetched_at = ?4 AND etag IS ?5 AND fetched_at <= ?6`,
                ).bind('airdrops', body, etag, prevLoaded.fetchedAt, prevLoaded.etag, nowMs),
                env.DB.prepare(
                  `INSERT INTO cron_state (key, last_run_at)
                   SELECT 'known_domains_seed_pending', ?1
                   WHERE changes() > 0
                   ON CONFLICT(key) DO UPDATE SET last_run_at = MAX(cron_state.last_run_at + 1, excluded.last_run_at)`,
                ).bind(pendingToken),
              ]);
              feedLogoIndexCache.delete(env.DB);
              if ((updateRes.meta?.changes ?? 0) > 0) {
                fallbackFeed = filtered;
                filteredPendingToken = pendingToken;
              } else {
                // A newer snapshot or concurrent filtered write won; drop stale fallback so
                // domain seeding is skipped here and downstream polling reloads fresh DB state.
                fallbackFeed = null;
                lostFilterRace = true;
              }
            } catch (updateErr) {
              console.error('cron-error:airdrops-filter-persist', updateErr);
              fallbackFeed = filtered;
            }
          }
        }
        if (lostFilterRace) {
          inMemoryAirdrops = null;
          airdropsLoaded = false;
          airdropsHasBody = true;
          airdropsFetchedAt = prevLoaded.fetchedAt;
        } else {
          inMemoryAirdrops = fallbackFeed;
          airdropsLoaded = true;
          airdropsHasBody = Boolean(fallbackFeed);
          airdropsFetchedAt = fallbackFeed ? prevLoaded.fetchedAt : 0;
        }
      }
    })(),
    (async () => {
      // Gate markets:crypto with a 10-min TTL (within the 15-min freshness
      // budget) to reduce shared-IP CoinGecko rate pressure.
      let prev: SnapshotMetaWithLenRow | null = null;
      try {
        prev = await readSnapshotMeta(env.DB, 'markets:crypto');
      } catch (err) {
        console.error('cron-error:readSnapshotMeta:markets:crypto', err);
      }
      if (prev && prev.ok === 1 && prev.body_len > 2 && nowMs - prev.fetched_at < TEN_MIN_MS) return;
      await runIsolated(env.DB, 'markets:crypto', nowMs, () => fetchCryptoSection(nowMs, urls));
    })(),
    runIsolated(env.DB, 'markets:trending', nowMs, () => fetchTrendingSection(nowMs, urls)),
    (async () => {
      // Transient D1 read failure must not abort the cron (domain seeding, X
      // polling, pruning, decay all follow). On failure, fall through and
      // refresh github this tick.
      let prev: SnapshotMetaWithLenRow | null = null;
      try {
        prev = await readSnapshotMeta(env.DB, 'markets:github');
      } catch (err) {
        console.error('cron-error:readSnapshotMeta:markets:github', err);
      }
      if (prev && prev.ok === 1 && prev.body_len > 2 && nowMs - prev.fetched_at < THIRTY_MIN_MS) return;
      await runIsolated(env.DB, 'markets:github', nowMs, () => fetchGithubSection(nowMs, urls));
    })(),
  ]);

  // Gate seedKnownDomains on actual airdrops or markets:defi snapshot updates
  // (tracked via cron_state 'known_domains_seed') or a pending filtered-fallback
  // cleanup marker ('known_domains_seed_pending') to avoid full 5-min rescans.
  let defiMeta: SnapshotMetaWithLenRow | null = null;
  let lastSeededAt = 0;
  let pendingSeedAt = 0;
  try {
    const [dm, stateRes] = await Promise.all([
      readSnapshotMeta(env.DB, 'markets:defi'),
      env.DB.prepare(
        `SELECT key, last_run_at FROM cron_state WHERE key IN ('known_domains_seed', 'known_domains_seed_pending')`,
      ).all<{ key: string; last_run_at: number }>(),
    ]);
    defiMeta = dm;
    for (const row of stateRes.results ?? []) {
      if (row.key === 'known_domains_seed') lastSeededAt = row.last_run_at;
      else if (row.key === 'known_domains_seed_pending') pendingSeedAt = row.last_run_at;
    }
  } catch (err) {
    console.error('cron-error:known_domains_seed_meta', err);
  }

  const airdropsValidTs = airdropsHasBody ? airdropsFetchedAt : 0;
  const defiValidTs = defiMeta && defiMeta.body_len > 2 ? defiMeta.fetched_at : 0;
  const latestDomainSourceTs = Math.max(airdropsValidTs, defiValidTs);

  const xBatch = parseNonNegativeInt(env.X_BATCH_SIZE, 3);
  const feedBatch = parseNonNegativeInt(env.FEED_BATCH_SIZE, 3);

  const clearPendingUpTo = Math.max(pendingSeedAt, filteredPendingToken);
  let surf: AirdropFeed | null = inMemoryAirdrops;
  if (latestDomainSourceTs > lastSeededAt || clearPendingUpTo > 0) {
    const [loadedSurf, loadedDefi] = await Promise.all([
      !airdropsLoaded && airdropsHasBody
        ? loadCachedAirdrops(env.DB)
        : Promise.resolve({ feed: surf, fetchedAt: airdropsFetchedAt, etag: null }),
      defiValidTs > 0 ? loadCachedDefi(env.DB) : Promise.resolve({ defi: null, fetchedAt: 0 }),
    ]);
    surf = loadedSurf.feed;
    airdropsLoaded = true;
    await seedKnownDomains(env.DB, surf, loadedDefi.defi);
    // Until this succeeds the seed markers stay put, so the next tick retries both.
    let feedSynced = false;
    try {
      // The loaders swallow read errors; a missing body must not pass for an empty one.
      if ((airdropsHasBody && !surf) || (defiValidTs > 0 && !loadedDefi.defi)) throw new Error('Snapshot body unavailable');
      const { allKnownDomains } = await readKnownDomains(env.DB);
      const logoIndex = buildFeedLogoIndex(toPublicAirdrops(surf), loadedDefi.defi);
      await syncFeedContext(env.DB, { allKnownDomains, logoIndex }, nowMs);
      feedSynced = true;
    } catch (err) {
      console.error('cron-error:feed-context', err);
    }
    if (feedSynced && latestDomainSourceTs > lastSeededAt) {
      await env.DB.prepare(
        `INSERT INTO cron_state (key, last_run_at) VALUES ('known_domains_seed', ?1)
         ON CONFLICT(key) DO UPDATE SET last_run_at = excluded.last_run_at
         WHERE excluded.last_run_at > cron_state.last_run_at`,
      )
        .bind(latestDomainSourceTs)
        .run();
    }
    if (feedSynced && clearPendingUpTo > 0) {
      await env.DB.prepare(
        `DELETE FROM cron_state WHERE key = 'known_domains_seed_pending' AND last_run_at <= ?1`,
      )
        .bind(clearPendingUpTo)
        .run();
    }
  } else if (!airdropsLoaded && airdropsHasBody && (xBatch > 0 || feedBatch > 0)) {
    surf = (await loadCachedAirdrops(env.DB)).feed;
    airdropsLoaded = true;
  }

  // Best-effort X polling + chronological keyless drop feeds (both throttled via sources.next_poll_at)
  const [xRes, feedRes] = await Promise.allSettled([
    xBatch > 0
      ? pollXBatch(env.DB, xBatch, nowMs, surf, undefined, env.X_RSS_MIRROR_BASE)
      : Promise.resolve({ polled: 0, insertedPosts: 0, degraded: 0, ingestedResults: [] }),
    feedBatch > 0
      ? pollFeedBatch(env.DB, feedBatch, nowMs, surf)
      : Promise.resolve({ polled: 0, insertedPosts: 0, degraded: 0, ingestedResults: [] }),
  ]);
  if (xRes.status === 'rejected') {
    console.error('cron-error:pollXBatch');
  } else if (xRes.value.degraded > 0) {
    const { polled, degraded, insertedPosts } = xRes.value;
    console.warn('x-poll-health', {
      polled, degraded, insertedPosts, failures: 'failures' in xRes.value ? xRes.value.failures : undefined,
    });
  }
  if (feedRes.status === 'rejected') console.error('cron-error:pollFeedBatch', feedRes.reason);
  const xIngested = xRes.status === 'fulfilled' ? xRes.value.ingestedResults : [];
  const feedIngested = feedRes.status === 'fulfilled' ? feedRes.value.ingestedResults : [];
  try {
    await postProcessIngest(env, [...xIngested, ...feedIngested], nowMs);
  } catch (err) {
    console.error('cron-error:postProcessIngest', err);
  }

  await runIfDue(env.DB, 'prune', SIXTY_MIN_MS, nowMs, async () => {
    await pruneOldPosts(env.DB, nowMs);
  });
  await runIfDue(env.DB, 'evidence', 6 * SIXTY_MIN_MS, nowMs, () => refreshClusterEvidence(env.DB));
  await runIfDue(env.DB, 'decay', SIXTY_MIN_MS, nowMs, () => decayClusterScores(env.DB, nowMs));
  await sampleTestnetsIfDue(env.DB, nowMs).catch(err => console.error('cron-error:meta-testnets', err));
  await runIfDue(env.DB, 'ethbeat_base', ETHBEAT_DAILY_REFRESH_MS, nowMs, async () => {
    try {
      const snapshot = await fetchEthbeatBase(env.ETHBEAT_BASE_URL || ETHBEAT_BASE_API_URL, nowMs);
      await upsertSnapshot(env.DB, ETHBEAT_BASE_SNAPSHOT_KEY, snapshot, nowMs);
    } catch (err) {
      await markSnapshotError(env.DB, ETHBEAT_BASE_SNAPSHOT_KEY, err, nowMs);
    }
  });
}

export async function buildMarketsPayload(db: D1Database, nowMs: number): Promise<{ body: string; etag?: string } | null> {
  const rows = await listSnapshotsByPrefix(db, 'markets:');
  const byKey = new Map(rows.map(r => [r.key, r]));
  const sections: MarketSection[] = [];
  let sectors: MarketSector[] = [];

  for (const id of MARKET_SECTIONS_ORDER) {
    const row = byKey.get(`markets:${id}`);
    if (!row || !row.body || row.body === '{}') continue;
    try {
      const parsed = JSON.parse(row.body) as MarketSection | CryptoSnapshotBody;
      const refreshFailed = row.ok !== 1;
      const status = { fetchedAt: row.fetched_at, stale: freshness(row.key, row.fetched_at, refreshFailed, nowMs) !== 'fresh', refreshFailed };
      if (id === 'crypto' && 'section' in parsed) {
        sections.push({ ...parsed.section, ...status });
        sectors = parsed.sectors ?? [];
      } else {
        sections.push({ ...(parsed as MarketSection), ...status });
      }
    } catch {
      // Ignore malformed stored row
    }
  }

  if (sections.length === 0) return null;

  const defiSection = sections.find(s => s.id === 'defi');
  const yieldsIdx = sections.findIndex(s => s.id === 'yields');
  if (defiSection && yieldsIdx >= 0) {
    sections[yieldsIdx] = enrichYieldRowIcons(sections[yieldsIdx], defiSection);
  }

  // generatedAt = newest source fetchedAt: content-derived, so the exact body
  // (and its ETag) is stable across cache misses while no section updates.
  const generatedAt = sections.reduce((m, s) => Math.max(m, s.fetchedAt), 0);
  const payload = filterPublicMarkets({ generatedAt, sections, sectors });
  if (payload.sections.length === 0) return null;
  const body = JSON.stringify(payload);
  return { body, etag: await bodyEtag(body) };
}

interface CanonicalFeedParams {
  since: number;
  limit: number;
  risk: 'include' | 'exclude';
  sort: 'score' | 'new';
  cursor?: string;
}

function parseFeedParams(url: URL): CanonicalFeedParams {
  const sinceParam = url.searchParams.get('since');
  const parsedSince = sinceParam ? Number(sinceParam) : 0;
  const since = Number.isFinite(parsedSince) ? parsedSince : 0;

  const limitParam = url.searchParams.get('limit');
  const parsedLimit = limitParam ? Number(limitParam) : 100;
  const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, Math.floor(parsedLimit))) : 100;

  const risk = url.searchParams.get('risk') === 'exclude' ? 'exclude' : 'include';
  const sort = url.searchParams.get('sort') === 'new' ? 'new' : 'score';
  const cursor = url.searchParams.get('cursor') || undefined;

  return { since, limit, risk, sort, cursor };
}

/** Serves the stored feed; if it is unavailable (e.g. before migration 0014), renders live instead of failing. */
async function loadFeed(env: Env, ctx: ExecutionContext, params: CanonicalFeedParams): Promise<FeedResponse> {
  try {
    return await queryFeedItems(env.DB, {
      ...params,
      revision: feedRevision(env),
      loadContext: version => loadFeedContext(env.DB, version),
      defer: work => ctx.waitUntil(work),
    });
  } catch (err) {
    console.error('feed-items:fallback', err);
    const [{ allKnownDomains }, logoIndex] = await Promise.all([loadKnownDomains(env.DB), loadFeedLogoIndex(env.DB)]);
    return queryFeed(env.DB, allKnownDomains, { ...params, logoIndex });
  }
}

export function buildCacheKey(requestUrl: string | URL): Request {
  const url = typeof requestUrl === 'string' ? new URL(requestUrl) : requestUrl;
  const base = `${url.origin}${url.pathname}`;
  // A new filter revision must not reuse edge bodies from before the policy.
  const revision = url.pathname === '/feed.json' ? '15'
    : url.pathname === '/airdrops.json' ? '9'
    : url.pathname === '/markets.json' ? '8'
    : '6';
  if (url.pathname !== '/feed.json') {
    return new Request(`${base}?__radar_public=${revision}`, { method: 'GET' });
  }
  const p = parseFeedParams(url);
  const canonical = new URLSearchParams({ __radar_public: revision });
  if (p.cursor) canonical.set('cursor', p.cursor);
  if (p.limit !== 100) canonical.set('limit', String(p.limit));
  if (p.risk !== 'include') canonical.set('risk', p.risk);
  if (p.since !== 0) canonical.set('since', String(p.since));
  if (p.sort !== 'score') canonical.set('sort', p.sort);
  const qs = canonical.toString();
  return new Request(qs ? `${base}?${qs}` : base, { method: 'GET' });
}

// Internal edge-cache metadata: never emitted to the public response.
const OPPORTUNITY_CUTOFF_HEADER = 'X-Radar-Opportunity-Cutoff';

function boundedAirdropsCacheControl(fallback: string, cutoff: number | undefined, now: number): string {
  if (cutoff === undefined) return fallback;
  const seconds = Math.floor((cutoff - now) / 1000);
  if (seconds <= 0) return 'no-store';
  return `public, max-age=${Math.min(60, seconds)}, s-maxage=${Math.min(120, seconds)}`;
}

async function handleCachedJson(
  request: Request,
  ctx: ExecutionContext,
  cacheControl: string,
  loader: () => Promise<{ body: string; etag?: string; freshUntil?: number } | null>,
): Promise<Response> {
  // Without a Workers cache, conditional 304s and browser cache headers still work.
  const cache = typeof caches !== 'undefined' && 'default' in caches ? caches.default : null;
  const cacheKey = buildCacheKey(request.url);
  const ifNoneMatch = request.headers.get('If-None-Match');

  const cached = cache ? await cache.match(cacheKey) : undefined;
  if (cached) {
    const cutoff = Number(cached.headers.get(OPPORTUNITY_CUTOFF_HEADER)) || undefined;
    const now = Date.now();
    if (cutoff === undefined || now < cutoff) {
      const policy = boundedAirdropsCacheControl(cacheControl, cutoff, now);
      const cachedEtag = cached.headers.get('ETag');
      if (cachedEtag && etagMatches(ifNoneMatch, cachedEtag)) {
        void cached.body?.cancel();
        return notModified(cachedEtag, policy);
      }
      const headers = new Headers(cached.headers);
      headers.delete(OPPORTUNITY_CUTOFF_HEADER);
      headers.set('Cache-Control', policy);
      for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
      headers.set('Vary', 'Accept-Encoding');
      if (request.method === 'HEAD') {
        void cached.body?.cancel();
        return new Response(null, { status: cached.status, headers });
      }
      return new Response(cached.body, { status: cached.status, headers });
    }
    void cached.body?.cancel();
  }

  while (true) {
    const loaded = await loader();
    if (!loaded) {
      return jsonResponse(JSON.stringify({ error: 'Snapshot not ready yet' }), 503, { 'Cache-Control': 'no-store' });
    }

    const etag = loaded.etag ?? (await bodyEtag(loaded.body));
    const now = Date.now();
    // The deadline may have crossed during asynchronous loading/hashing.
    if (loaded.freshUntil !== undefined && now >= loaded.freshUntil) continue;
    const policy = boundedAirdropsCacheControl(cacheControl, loaded.freshUntil, now);
    const res = jsonResponse(loaded.body, 200, { ETag: etag, 'Cache-Control': policy, Vary: 'Accept-Encoding' });

    if (cache && policy !== 'no-store') {
      const copy = res.clone();
      if (loaded.freshUntil !== undefined) copy.headers.set(OPPORTUNITY_CUTOFF_HEADER, String(loaded.freshUntil));
      ctx.waitUntil(cache.put(cacheKey, copy));
    }
    if (etagMatches(ifNoneMatch, etag)) {
      void res.body?.cancel();
      return notModified(etag, policy);
    }
    return res;
  }
}

export default {
  async scheduled(controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const nowMs = controller.scheduledTime || Date.now();
    if (controller.cron !== '*/5 * * * *') {
      await runOneMinCron(env, nowMs);
      return;
    }
    await runFiveMinCron(env, nowMs);
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(JSON.stringify({ error: 'Method not allowed' }), 405, {
        Allow: 'GET, HEAD, OPTIONS',
        'Cache-Control': 'no-store',
      });
    }

    const stripBodyIfHead = (res: Response): Response => {
      if (request.method !== 'HEAD' || res.status === 304) return res;
      void res.body?.cancel();
      return new Response(null, { status: res.status, headers: res.headers });
    };

    const url = new URL(request.url);
    const cacheControl = 'public, max-age=60, s-maxage=120';

    if (url.pathname === '/health') {
      // Metadata-only: /health is no-store and must not read full snapshot bodies.
      const rows = (await listSnapshotMeta(env.DB)).filter(row => isPublicSnapshot(row.key));
      const snapshots = toHealthMap(rows);
      let ingestion = summarizeSourceHealth([],Date.now());
      try {
        const sources = (await querySourcesHealth(env.DB)).filter(s => !isGamblingSourceHandle(s.handle));
        ingestion = summarizeSourceHealth(sources, Date.now());
      } catch {
        // Preserve snapshot readiness semantics if the registry is unavailable.
        // The independent ingestion signal stays explicitly unknown.
      }
      const body: HealthResponse = {
        ok: rows.length > 0 && rows.every(r => r.ok === 1),
        snapshots,
        ready: snapshotsReady(snapshots),
        ingestion,
      };
      return stripBodyIfHead(jsonResponse(JSON.stringify(body), 200, { 'Cache-Control': 'no-store' }));
    }

    if (url.pathname === '/airdrops.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, cacheControl, async () => {
          const row = await readSnapshot(env.DB, 'airdrops');
          if (!row || !row.body || row.body === '{}') return null;
          let parsed:AirdropFeed;
          try { parsed=JSON.parse(row.body) as AirdropFeed; } catch { return null; }
          if (!Array.isArray(parsed?.cards) || !Array.isArray(parsed.tge)) return null;
          const observations=await readPublicCampaignObservations(env.DB);
          const now = Date.now();
          const filtered=dropUrlLessCards(applyGalxeSunsetToAirdropFeed(withOpportunities(withOfficialTestnets(parsed),observations,now,undefined,false),now));
          const body=JSON.stringify({ ...filtered, fetchedAt: row.fetched_at, ...(row.ok === 1 ? {} : { refreshFailed: true }) });
          return { body, freshUntil: earliestOpportunityCutoff(filtered.cards) };
        }),
      );
    }

    if (url.pathname === '/markets.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, cacheControl, () => buildMarketsPayload(env.DB, Date.now())),
      );
    }

    const detailId = DETAIL_PATH.exec(url.pathname)?.[1];
    if (detailId) {
      const policy = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      try {
        const detail = await loadSourceDetails(env.DB, detailId, version => loadFeedContext(env.DB, version));
        if (!detail) return stripBodyIfHead(jsonResponse(JSON.stringify({error:'Not found'}), 404, policy));
        const body = JSON.stringify(detail), etag = await bodyEtag(body);
        if (etagMatches(request.headers.get('If-None-Match'),etag)) return notModified(etag,'no-store');
        return stripBodyIfHead(jsonResponse(body,200,{...policy,ETag:etag}));
      } catch {
        return stripBodyIfHead(jsonResponse(JSON.stringify({error:'Source evidence unavailable'}),503,policy));
      }
    }

    if (url.pathname === '/feed.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, 'public, max-age=30, s-maxage=60', async () => {
          const feedParams = parseFeedParams(url);
          return { body: JSON.stringify(await loadFeed(env, ctx, feedParams)) };
        }),
      );
    }

    if (url.pathname === '/sources.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, cacheControl, async () => {
          const list = (await querySourcesHealth(env.DB)).filter(s => !isGamblingSourceHandle(s.handle));
          const body = JSON.stringify(list);
          return { body };
        }),
      );
    }

    if (url.pathname === '/sources/candidates.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, cacheControl, async () => {
          const list = (await getTopCandidates(env.DB, 50))
            .filter(s => !isGamblingSourceHandle(s.handle))
            .map(s => ({ ...s, fromSources: s.fromSources.filter(id => !isGamblingSourceHandle(id)) }))
            .filter(s => s.fromSources.length >= 2);
          const body = JSON.stringify(list);
          return { body };
        }),
      );
    }

    if (url.pathname === '/meta/testnet-status.json') {
      return stripBodyIfHead(await handleCachedJson(request, ctx, cacheControl, async () => {
        try { return { body: JSON.stringify(await readTestnetStatus(env.DB)) }; }
        catch { return null; } // D1 temporarily unavailable; 503, no-store
      }));
    }

    if (url.pathname === '/meta/ethbeat-base.json') {
      return stripBodyIfHead(
        await handleCachedJson(request, ctx, 'public, max-age=3600, s-maxage=86400', async () => {
          const row = await readSnapshot(env.DB, ETHBEAT_BASE_SNAPSHOT_KEY);
          if (row?.body && row.body !== '{}') {
            try {
              const parsed = JSON.parse(row.body) as EthbeatProjectSnapshot;
              if (parsed?.id && parsed?.stage && typeof parsed.isUnderReview === 'boolean') {
                return { body: JSON.stringify(parsed) };
              }
            } catch {
              // Fall back to reviewed static snapshot when stored row is malformed.
            }
          }
          return { body: JSON.stringify(ETHBEAT_BASE_FALLBACK) };
        }),
      );
    }

    return stripBodyIfHead(
      jsonResponse(JSON.stringify({ error: 'Not found' }), 404, { 'Cache-Control': 'no-store' }),
    );
  },
};

import { isPublicDropNoise } from '../../../shared/dropNoise';
import { isGamblingFeedItem } from '../../../shared/gamblingFilter';
import { applyDropEvidence } from '../../../shared/publicDrops';
import type { FeedItem, FeedResponse } from '../../../shared/types';
import {
  encodeFeedCursor,
  FEED_BATCH_SIZE,
  FEED_MAX_BATCHES,
  bindList,
  parseFeedCursor,
  prepareFeedRender,
  resolveFeedItemLogo,
  resolveRadarCard,
  type ClusterFeedRow,
  type FeedCursor,
  type FeedLogoIndex,
  type FeedQueryOptions,
} from './cluster';

/**
 * Stored read model behind /feed.json (migration 0014).
 *
 * A drop is rendered once and kept in `feed_items` until something it was built
 * from changes, so a page read is an index range instead of a full re-render:
 *
 * - Clusters, posts, sources, domain_meta: SQL triggers clear `rev` and bump `gen`.
 * - Known domains, logos, Radar cards: `syncFeedContext` re-checks the recorded
 *   lookups after each seed and clears only the rows whose answers changed.
 * - Render or policy code: `revision` differs on every deploy.
 *
 * Rows that are not current are rendered on the spot by the same code the live
 * query uses, so readers never see an outdated drop while the store refills.
 */

/** `cron_state` key versioning the known domains + logo index that renders depend on. */
export const FEED_CONTEXT_KEY = 'feed_context';

export interface FeedContext {
  allKnownDomains: ReadonlySet<string>;
  logoIndex: FeedLogoIndex | null;
}

export interface FeedItemsOptions extends Omit<FeedQueryOptions, 'logoIndex' | 'contentTs'> {
  /** Identifies the render code; rows stored by any other revision are ignored. */
  revision: string;
  /** Loads the context for a version. Called only when a page has rows to render. */
  loadContext: (version: number | null) => Promise<FeedContext>;
  /** Runs the store write after the response (`ctx.waitUntil`). */
  defer?: (work: Promise<unknown>) => void;
  nowMs?: number;
}

interface PageRow {
  id: string;
  score: number;
  last_seen: number;
  gen: number | null;
  fresh: number | null;
  item: string | null;
  ctx_version: number | null;
}

/** Everything a render read from the shared context, small enough to re-check in bulk. */
interface ContextDeps {
  /** Domains looked up and found / not found in the registry. */
  known: string[];
  unknown: string[];
  project: string;
  domain?: string;
  ticker?: string;
  risk: boolean;
  /** Fingerprint of the logo and Radar card the index resolved to. */
  radar: string;
}

interface StoredRender {
  id: string;
  gen: number;
  item: string | null;
  ctx: string | null;
  staleAt: number | null;
}

/** Records every registry lookup a render makes, so nobody has to predict them. */
class RecordingSet extends Set<string> {
  readonly answers = new Map<string, boolean>();
  constructor(private readonly source: ReadonlySet<string>) {
    super();
  }
  override has(domain: string): boolean {
    const found = this.source.has(domain);
    this.answers.set(domain, found);
    return found;
  }
}

function radarFingerprint(
  deps: Pick<ContextDeps, 'project' | 'domain' | 'ticker' | 'risk'>,
  logoIndex: FeedLogoIndex | null,
): string {
  const identity = { project: deps.project, domain: deps.domain, ticker: deps.ticker };
  const card = resolveRadarCard(identity, logoIndex);
  const logo = resolveFeedItemLogo({ ...identity, riskLevel: deps.risk ? 'risk' : 'ok' }, logoIndex);
  return JSON.stringify([card?.id ?? null, card?.funding ?? null, card?.tvlUsd ?? null, logo ?? null]);
}

function buildPageSql(sortByNew: boolean, excludeRisk: boolean, hasCursor: boolean): string {
  const [a, b] = sortByNew ? ['c.feed_last_seen', 'c.score'] : ['c.score', 'c.feed_last_seen'];
  // The leading `<=` is implied by the keyset, but only it lets SQLite seek the index.
  const cursorClause = hasCursor
    ? `AND ${a} <= ?5 AND (${a} < ?5 OR (${a} = ?5 AND (${b} < ?6 OR (${b} = ?6 AND c.id > ?7))))`
    : '';
  return `SELECT c.id, c.score, c.feed_last_seen AS last_seen, f.gen,
            (f.rev = ?3 AND (f.stale_at IS NULL OR f.stale_at > ?4)) AS fresh, f.item,
            (SELECT last_run_at FROM cron_state WHERE key = '${FEED_CONTEXT_KEY}') AS ctx_version
     FROM clusters c LEFT JOIN feed_items f ON f.cluster_id = c.id
     WHERE c.feed_last_seen IS NOT NULL AND COALESCE(c.is_drop, 1) = 1
       AND c.feed_last_seen >= ?1 AND c.last_seen >= ?1
       ${excludeRisk ? "AND c.risk_level != 'risk'" : ''} ${cursorClause}
     ORDER BY ${a} DESC, ${b} DESC, c.id ASC
     LIMIT ?2`;
}

/** Renders rows whose stored copy is missing or outdated, then stores the results. */
async function renderRows(
  db: D1Database,
  rows: PageRow[],
  opts: FeedItemsOptions,
): Promise<Map<string, FeedItem | null>> {
  const version = rows[0].ctx_version;
  const ids = rows.map(r => r.id);
  // The page query read `gen` before anything below runs. A write that lands in
  // between bumps it, and the guarded store then discards this render.
  const [context, clusterRes] = await Promise.all([
    opts.loadContext(version),
    db
      .prepare(
        `SELECT id, project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons,
                score, source_count, surf_tier, surf_rank, first_seen, feed_last_seen AS last_seen, is_drop
         FROM clusters WHERE id IN (${bindList(ids)})`,
      )
      .bind(...ids)
      .all<ClusterFeedRow>(),
  ]);
  const clusters = clusterRes.results ?? [];
  const recorder = new RecordingSet(context.allKnownDomains);
  let degraded = false;
  const render = await prepareFeedRender(db, clusters, {
    allKnownDomains: recorder,
    logoIndex: context.logoIndex,
    onDegraded: () => {
      degraded = true;
    },
  });

  const genById = new Map(rows.map(r => [r.id, r.gen]));
  const rendered = new Map<string, FeedItem | null>();
  const stored: StoredRender[] = [];
  for (const c of clusters) {
    recorder.answers.clear();
    const { item, candidate, staleAt } = render(c);
    rendered.set(c.id, item);
    const gen = genById.get(c.id);
    if (gen == null) continue;
    const identity = {
      project: candidate?.project ?? '',
      domain: candidate?.domain,
      ticker: candidate?.ticker,
      risk: candidate?.risk.level === 'risk',
    };
    const deps: ContextDeps = {
      known: [...recorder.answers].filter(([, found]) => found).map(([domain]) => domain),
      unknown: [...recorder.answers].filter(([, found]) => !found).map(([domain]) => domain),
      ...identity,
      radar: radarFingerprint(identity, context.logoIndex),
    };
    stored.push({ id: c.id, gen, item: item && JSON.stringify(item), ctx: JSON.stringify(deps), staleAt });
  }
  if (stored.length > 0 && !degraded) {
    const work = storeRenders(db, stored, opts.revision, version).catch(err => {
      console.error('feed-items:store', err);
    });
    if (opts.defer) opts.defer(work);
    else await work;
  }
  return rendered;
}

/** One statement for the whole page. Rows that changed since they were read are left alone. */
async function storeRenders(
  db: D1Database,
  renders: StoredRender[],
  revision: string,
  ctxVersion: number | null,
): Promise<void> {
  await db
    .prepare(
      `UPDATE feed_items SET item = r.item, ctx = r.ctx, stale_at = r.stale_at, rev = ?2
       FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.gen') AS gen,
                    json_extract(value, '$.item') AS item, json_extract(value, '$.ctx') AS ctx,
                    json_extract(value, '$.staleAt') AS stale_at
             FROM json_each(?1)) AS r
       WHERE feed_items.cluster_id = r.id AND feed_items.gen = r.gen
         AND (SELECT last_run_at FROM cron_state WHERE key = '${FEED_CONTEXT_KEY}') IS ?3`,
    )
    .bind(JSON.stringify(renders), revision, ctxVersion)
    .run();
}

/** Same contract as `queryFeed`, served from the stored read model. */
export async function queryFeedItems(db: D1Database, opts: FeedItemsOptions): Promise<FeedResponse> {
  const rawLimit = Number(opts.limit);
  const limit = Math.min(100, Math.max(1, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 100));
  const since = Number.isFinite(opts.since) ? Number(opts.since) : 0;
  const nowMs = opts.nowMs ?? Date.now();
  const sortByNew = opts.sort === 'new';
  const keyset = (r: PageRow): FeedCursor =>
    sortByNew ? { a: r.last_seen, b: r.score, id: r.id } : { a: r.score, b: r.last_seen, id: r.id };

  const items: FeedItem[] = [];
  let cursor = parseFeedCursor(opts.cursor, sortByNew);
  let next: FeedCursor | null = null;

  for (let batch = 0; batch < FEED_MAX_BATCHES; batch++) {
    const binds: (string | number)[] = [since, FEED_BATCH_SIZE, opts.revision, nowMs];
    if (cursor) binds.push(cursor.a, cursor.b, cursor.id);
    const page: D1Result<PageRow> = await db
      .prepare(buildPageSql(sortByNew, opts.risk === 'exclude', cursor !== null))
      .bind(...binds)
      .all<PageRow>();
    const rows = page.results ?? [];
    const outdated = rows.filter(r => r.fresh !== 1);
    const rendered = outdated.length > 0 ? await renderRows(db, outdated, opts) : null;

    next = null;
    for (const row of rows) {
      const item = row.fresh === 1 ? (row.item && (JSON.parse(row.item) as FeedItem)) : rendered?.get(row.id);
      // Stored JSON can predate the current publication policy. Filtering
      // before counting the row preserves pagination for eligible siblings.
      if (!item || (row.fresh === 1 && (isGamblingFeedItem(item) || isPublicDropNoise(item)))) continue;
      // Hourly decay moves the score without touching the stored item.
      item.score = row.score;
      items.push(row.fresh === 1 ? applyDropEvidence(item) : item);
      if (items.length >= limit) {
        next = keyset(row);
        break;
      }
    }
    if (next || rows.length < FEED_BATCH_SIZE) break;
    cursor = next = keyset(rows[rows.length - 1]);
  }

  const res: FeedResponse = { generatedAt: items.reduce((max, it) => Math.max(max, it.lastSeen), 0), items };
  if (next) res.cursor = encodeFeedCursor(sortByNew, next);
  return res;
}

/**
 * Publishes a new shared context: clears the stored drops whose registry, logo,
 * or Radar answers differ under it. Bumping the version first makes stores from
 * readers still holding the previous context fail, so none can slip in after
 * the check. Safe to repeat after a failure. Returns how many rows were cleared.
 */
export async function syncFeedContext(db: D1Database, context: FeedContext, nowMs: number): Promise<number> {
  await db
    .prepare(
      `INSERT INTO cron_state (key, last_run_at) VALUES (?1, ?2)
       ON CONFLICT(key) DO UPDATE SET last_run_at = MAX(cron_state.last_run_at + 1, excluded.last_run_at)`,
    )
    .bind(FEED_CONTEXT_KEY, nowMs)
    .run();
  const res = await db
    .prepare('SELECT cluster_id, ctx FROM feed_items WHERE rev IS NOT NULL')
    .all<{ cluster_id: string; ctx: string }>();
  const changed: string[] = [];
  for (const row of res.results ?? []) {
    const deps = JSON.parse(row.ctx) as ContextDeps;
    if (
      deps.known.some(domain => !context.allKnownDomains.has(domain)) ||
      deps.unknown.some(domain => context.allKnownDomains.has(domain)) ||
      deps.radar !== radarFingerprint(deps, context.logoIndex)
    ) {
      changed.push(row.cluster_id);
    }
  }
  if (changed.length > 0) {
    await db
      .prepare(
        `UPDATE feed_items SET gen = gen + 1, rev = NULL, item = NULL
         WHERE cluster_id IN (SELECT value FROM json_each(?1))`,
      )
      .bind(JSON.stringify(changed))
      .run();
  }
  return changed.length;
}

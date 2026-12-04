import type { AirdropFeed, Card } from '../../../shared/types';
import { listSnapshotsByPrefix, readSnapshot, sha1Hex } from './db';
import { ON_FAILURE, ON_SUCCESS, SNAPSHOT_COLUMNS } from './snapshotSql';

export const D1_MAX_SQL_BYTES = 95_000;
export const D1_CHUNK_TARGET_BYTES = 65_000;

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).byteLength;
}

export function sqlQuote(str: string): string {
  return `'${str.replace(/\0/g, '').replace(/'/g, "''")}'`;
}

export function buildErrorTelemetrySql(key: string, errMsg: string, nowMs: number): string {
  const safeNowMs = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  return `INSERT INTO snapshots ${SNAPSHOT_COLUMNS} VALUES (${sqlQuote(key)}, '{}', '"empty"', 0, 0, ${sqlQuote(errMsg)}, ${safeNowMs}) ${ON_FAILURE};`;
}

export async function buildSuccessSnapshotSql(key: string, section: unknown, nowMs: number): Promise<string> {
  const safeNowMs = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  const body = JSON.stringify(section);
  const etag = `"${await sha1Hex(body)}"`;
  return `INSERT INTO snapshots ${SNAPSHOT_COLUMNS} VALUES (${sqlQuote(key)}, ${sqlQuote(body)}, ${sqlQuote(etag)}, ${safeNowMs}, 1, NULL, ${safeNowMs}) ${ON_SUCCESS};`;
}

interface ChunkedAirdropManifest {
  chunked: true;
  chunks: number;
  tge: AirdropFeed['tge'];
  counts: AirdropFeed['counts'];
  fetchedAt: number;
}

interface AirdropChunkPayload {
  cards: Card[];
}

function buildStaleChunksCleanupSql(key: string, keptKeys: readonly string[], nowMs: number): string {
  const safeNowMs = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  const prefix = `${key}:chunk:`;
  const prefixEnd = `${key}:chunk;`;
  const notInClause = keptKeys.length > 0 ? ` AND key NOT IN (${keptKeys.map(sqlQuote).join(', ')})` : '';
  return `DELETE FROM snapshots WHERE key >= ${sqlQuote(prefix)} AND key < ${sqlQuote(prefixEnd)}${notInClause} AND fetched_at <= ${safeNowMs};`;
}

/**
 * Keeps every D1 statement under the 100 KB per-statement SQL limit: when an
 * AirdropFeed fits in one row, returns `[upsert, staleChunkDelete]`; otherwise
 * splits `feed.cards` into bounded `<key>:chunk:<idx>` upserts followed by the
 * manifest upsert at `<key>` (chunks-first so partial readers stay consistent)
 * and a stale-chunk cleanup DELETE.
 */
export async function splitAirdropFeedForD1(
  key: string,
  feed: AirdropFeed,
  nowMs: number,
  maxSqlBytes = D1_MAX_SQL_BYTES,
  targetChunkBytes = D1_CHUNK_TARGET_BYTES,
): Promise<string[]> {
  const singleSql = await buildSuccessSnapshotSql(key, feed, nowMs);
  if (utf8ByteLength(singleSql) <= maxSqlBytes) {
    return [singleSql, buildStaleChunksCleanupSql(key, [], nowMs)];
  }

  const chunkStatements: string[] = [];
  const chunkKeys: string[] = [];
  let currentCards: Card[] = [];

  const flushChunk = async (cards: Card[]) => {
    const chunkKey = `${key}:chunk:${chunkStatements.length}`;
    const sql = await buildSuccessSnapshotSql(chunkKey, { cards } satisfies AirdropChunkPayload, nowMs);
    if (utf8ByteLength(sql) > maxSqlBytes) {
      throw new Error(`Snapshot ${chunkKey} exceeds D1 statement limit (${utf8ByteLength(sql)} > ${maxSqlBytes} bytes)`);
    }
    chunkKeys.push(chunkKey);
    chunkStatements.push(sql);
  };

  for (const card of feed.cards) {
    if (currentCards.length === 0) {
      currentCards.push(card);
      continue;
    }
    const candidate = [...currentCards, card];
    const probeSql = await buildSuccessSnapshotSql(
      `${key}:chunk:${chunkStatements.length}`,
      { cards: candidate } satisfies AirdropChunkPayload,
      nowMs,
    );
    if (utf8ByteLength(probeSql) > targetChunkBytes) {
      await flushChunk(currentCards);
      currentCards = [card];
    } else {
      currentCards = candidate;
    }
  }
  if (currentCards.length > 0) {
    await flushChunk(currentCards);
  }

  const manifest: ChunkedAirdropManifest = {
    chunked: true,
    chunks: chunkStatements.length,
    tge: feed.tge,
    counts: feed.counts,
    fetchedAt: feed.fetchedAt,
  };
  const manifestSql = await buildSuccessSnapshotSql(key, manifest, nowMs);
  if (utf8ByteLength(manifestSql) > maxSqlBytes) {
    throw new Error(`Snapshot manifest ${key} exceeds D1 statement limit (${utf8ByteLength(manifestSql)} > ${maxSqlBytes} bytes)`);
  }

  return [...chunkStatements, manifestSql, buildStaleChunksCleanupSql(key, chunkKeys, nowMs)];
}

export async function readChunkedAirdropFeed(
  db: D1Database,
  key: string,
  maxAgeMs: number,
  nowMs: number,
  opts: { requireOk?: boolean; requireNonEmpty?: boolean } = {},
): Promise<{ feed: AirdropFeed; fetchedAt: number } | null> {
  const row = await readSnapshot(db, key);
  if (!row || !row.body || row.body === '{}') return null;
  if (opts.requireOk && row.ok !== 1) return null;
  if (nowMs - row.fetched_at > maxAgeMs) return null;

  const parsed = JSON.parse(row.body) as Partial<AirdropFeed> & Partial<ChunkedAirdropManifest>;
  if (!parsed || typeof parsed !== 'object') return null;

  let feed: AirdropFeed;
  if (parsed.chunked === true) {
    if (!Number.isInteger(parsed.chunks) || (parsed.chunks ?? 0) <= 0) return null;
    const chunkPrefix = `${key}:chunk:`;
    const chunkRows = await listSnapshotsByPrefix(db, chunkPrefix);
    const byKey = new Map(chunkRows.map(c => [c.key, c]));
    const cards: Card[] = [];
    for (let i = 0; i < parsed.chunks!; i++) {
      const chunkRow = byKey.get(`${chunkPrefix}${i}`);
      if (!chunkRow || chunkRow.ok !== 1 || chunkRow.fetched_at !== row.fetched_at) return null;
      const chunkPayload = JSON.parse(chunkRow.body) as Partial<AirdropChunkPayload>;
      if (!Array.isArray(chunkPayload?.cards)) return null;
      cards.push(...chunkPayload.cards);
    }
    feed = {
      cards,
      tge: Array.isArray(parsed.tge) ? parsed.tge : [],
      counts:
        parsed.counts && typeof parsed.counts.active === 'number' && typeof parsed.counts.preToken === 'number'
          ? parsed.counts
          : { active: cards.length, preToken: cards.filter(c => !c.b?.includes('token')).length },
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : row.fetched_at,
    };
  } else {
    if (!Array.isArray(parsed.cards)) return null;
    feed = parsed as AirdropFeed;
  }

  if (opts.requireNonEmpty && feed.cards.length === 0 && (feed.tge?.length ?? 0) === 0) {
    return null;
  }
  return { feed, fetchedAt: row.fetched_at };
}

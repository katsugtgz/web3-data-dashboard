import { freshness } from '../../../shared/freshness';
import { MARKET_SECTIONS_ORDER } from '../../../shared/constants';
import { SNAPSHOT_COLUMNS, ON_SUCCESS, ON_FAILURE } from './snapshotSql';
import type { HealthSnapshotStatus } from '../../../shared/types';
import { sha1Hex } from './hash';

export { sha1Hex };

export interface SnapshotRow {
  key: string;
  body: string;
  etag: string;
  fetched_at: number;
  ok: number;
  error: string | null;
}

export async function upsertSnapshot(db: D1Database, key: string, bodyObj: unknown, nowMs: number): Promise<string> {
  const body = JSON.stringify(bodyObj);
  const etag = `"${await sha1Hex(body)}"`;
  await db
    .prepare(
      `INSERT INTO snapshots ${SNAPSHOT_COLUMNS} VALUES (?1, ?2, ?3, ?4, 1, NULL, ?4) ${ON_SUCCESS}`,
    )
    .bind(key, body, etag, nowMs)
    .run();
  return etag;
}

export async function markSnapshotError(db: D1Database, key: string, error: unknown, nowMs: number): Promise<void> {
  const msg = (error instanceof Error ? error.message : String(error)).slice(0, 400);
  const body = '{}';
  const etag = `"${await sha1Hex(body)}"`;
  // The attempt clock orders failures even if no newer success was written.
  // Keep the last good payload, validator and fetched_at untouched on error.
  await db
    .prepare(
      `INSERT INTO snapshots ${SNAPSHOT_COLUMNS} VALUES (?1, ?2, ?3, 0, 0, ?5, ?4) ${ON_FAILURE}`,
    )
    .bind(key, body, etag, nowMs, msg)
    .run();
}

export async function readSnapshot(db: D1Database, key: string): Promise<SnapshotRow | null> {
  const row = await db
    .prepare('SELECT key, body, etag, fetched_at, ok, error FROM snapshots WHERE key = ?1')
    .bind(key)
    .first<SnapshotRow>();
  return row ?? null;
}

export async function listSnapshots(db: D1Database): Promise<SnapshotRow[]> {
  const res = await db
    .prepare('SELECT key, body, etag, fetched_at, ok, error FROM snapshots ORDER BY key ASC')
    .all<SnapshotRow>();
  return res.results ?? [];
}

export async function listSnapshotsByPrefix(db: D1Database, prefix: string): Promise<SnapshotRow[]> {
  if (!prefix) {
    return listSnapshots(db);
  }
  const end = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
  const res = await db
    .prepare('SELECT key, body, etag, fetched_at, ok, error FROM snapshots WHERE key >= ?1 AND key < ?2 ORDER BY key ASC')
    .bind(prefix, end)
    .all<SnapshotRow>();
  return res.results ?? [];
}

export interface SnapshotMetaRow {
  last_attempt_at?: number | null;
  key: string;
  fetched_at: number;
  ok: number;
  error: string | null;
}

export interface SnapshotMetaWithLenRow extends SnapshotMetaRow {
  body_len: number;
}

/** Metadata-only snapshot lookup (skips transferring full body blob). */
export async function readSnapshotMeta(db: D1Database, key: string): Promise<SnapshotMetaWithLenRow | null> {
  const row = await db
    .prepare('SELECT key, fetched_at, ok, error, length(body) AS body_len FROM snapshots WHERE key = ?1')
    .bind(key)
    .first<SnapshotMetaWithLenRow>();
  return row ?? null;
}

/** /health only: skips the (large) body column so the no-store endpoint does
 *  not read both full payloads on every request. */
export async function listSnapshotMeta(db: D1Database): Promise<SnapshotMetaRow[]> {
  // Legacy first failures used the hash of '{}' and put the attempt in fetched_at.
  // Interpret that sentinel here without reading/replacing any snapshot payload.
  const res = await db
    .prepare(`SELECT key, CASE WHEN ok = 0 AND etag = '"bf21a9e8fbc5a3846fb05b4fa0859e0917b2202f"'
       THEN 0 ELSE fetched_at END AS fetched_at, ok, error, last_attempt_at
       FROM snapshots ORDER BY key ASC`)
    .all<SnapshotMetaRow>();
  return res.results ?? [];
}

export function toHealthMap(
  rows: SnapshotMetaRow[], now = Date.now(),
): Record<string, HealthSnapshotStatus> {
  const out: Record<string, HealthSnapshotStatus> = {};
  for (const r of rows) {
    out[r.key] = {
      fetchedAt: r.fetched_at,
      lastAttemptAt: r.last_attempt_at ?? null,
      status: freshness(r.key, r.fetched_at, !r.ok, now),
      ok: r.ok === 1,
      error: r.error,
    };
  }
  return out;
}

/** Only browser-facing snapshot feeds are required. Auxiliary ingestion snapshots are diagnostic. */
export function snapshotsReady(snapshots: Record<string, HealthSnapshotStatus>): boolean {
  return ['airdrops', ...MARKET_SECTIONS_ORDER.map(id => 'markets:' + id)].every(key => snapshots[key]?.status === 'fresh');
}

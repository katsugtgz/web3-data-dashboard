import { ICEROOT_TESTNET_SNAPSHOT_KEY, parseIceRootTestnetSnapshot } from '../../../shared/iceRoot';
import { DAILY_SAMPLE_MS, ZENITH_TESTNET_SNAPSHOT_KEY, parseZenithTestnetSnapshot } from '../../../shared/zenith';
import type { TestnetSample, TestnetStatus } from '../../../shared/testnetStatus';
import { runIfDue } from '../lib/cronGate';
import { markSnapshotError, upsertSnapshot } from '../lib/db';
import { fetchIceRootTestnet } from './iceRoot';
import { fetchZenithTestnet } from './zenith';

/** A single D1 lease shared by both providers; a failed source consumes its daily attempt. */
export function sampleTestnetsIfDue(db: D1Database, scheduledAt: number, fetchImpl: typeof fetch = fetch, clock = Date.now): Promise<boolean> {
  // The initial production gate was consumed by a local fetch-option exception
  // before either provider sent a request. A single version bump allows one
  // recovery sample without editing D1; only this gate is used going forward.
  return runIfDue(db, 'meta_testnets_v2', DAILY_SAMPLE_MS, scheduledAt, async () => {
    // Scheduled events can be delivered late; record the actual observation clock.
    const now = clock();
    const sample = async (key: string, load: (now: number, fn: typeof fetch) => Promise<unknown>) => {
      try { await upsertSnapshot(db, key, await load(now, fetchImpl), now); }
      catch (error) {
        try { await markSnapshotError(db, key, error, now); }
        catch { console.error('meta-testnet: failed to persist sample status', key); }
      }
    };
    await Promise.all([
      sample(ZENITH_TESTNET_SNAPSHOT_KEY, fetchZenithTestnet),
      sample(ICEROOT_TESTNET_SNAPSHOT_KEY, fetchIceRootTestnet),
    ]);
  });
}
/** Two primary keys in one D1 statement; public GETs never trigger upstream fetches. */
export async function readTestnetStatus(db: D1Database): Promise<TestnetStatus> {
  type Row = { key: string; body: string; ok: number; last_attempt_at: number | null };
  const data = await db.prepare('SELECT key, body, ok, last_attempt_at FROM snapshots WHERE key IN (?1, ?2)')
    .bind(ZENITH_TESTNET_SNAPSHOT_KEY, ICEROOT_TESTNET_SNAPSHOT_KEY).all<Row>();
  const rows = data.results ?? [];
  function load<T>(key: string, parse: (v: unknown) => T | null): TestnetSample<T> {
    const row = rows.find(entry => entry.key === key);
    if (!row) return { snapshot: null, refreshFailed: false, lastAttemptAt: null };
    let snapshot: T | null = null;
    try { snapshot = parse(JSON.parse(row.body)); } catch { /* corrupt cache is not a healthy sample */ }
    return { snapshot, refreshFailed: row.ok !== 1 || snapshot === null, lastAttemptAt: row.last_attempt_at };
  }
  return {
    zenith: load(ZENITH_TESTNET_SNAPSHOT_KEY, parseZenithTestnetSnapshot),
    iceroot: load(ICEROOT_TESTNET_SNAPSHOT_KEY, parseIceRootTestnetSnapshot),
  };
}

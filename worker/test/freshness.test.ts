import { expect, test } from 'bun:test';
import { buildMarketsPayload } from '../src/index';
import { listSnapshotMeta, markSnapshotError, toHealthMap, upsertSnapshot } from '../src/lib/db';
import { createTestD1 } from './helpers';

const T = 1_800_000_000_000;
const key = 'markets:defi';
const section = { id: 'defi', title: 'DeFi', blurb: '', rows: [], source: 'DeFiLlama', sourceUrl: 'https://defillama.com', fetchedAt: T, stale: false };

test('old successful data is stale; timeout changes attempt but never the successful timestamp; then recovery', async () => {
  const { db } = createTestD1();
  const health = async (now: number) => toHealthMap(await listSnapshotMeta(db), now)[key];
  await markSnapshotError(db, key, 'timeout', T-1000);
  expect(await health(T)).toMatchObject({ ok: false, fetchedAt: 0, status: 'unavailable', lastAttemptAt: T-1000 });
  await upsertSnapshot(db, key, section, T);
  expect(await health(T+5*86400_000)).toMatchObject({ ok: true, fetchedAt: T, status: 'stale', lastAttemptAt: T });
  expect(await health(T+90*60000)).toMatchObject({ status: 'fresh' });
  await markSnapshotError(db, key, 'timeout', T+5000);
  await markSnapshotError(db, key, 'older failure', T+3000);
  await upsertSnapshot(db, key, section, T+2000); // completes after newer timeout
  expect(await health(T+5100)).toMatchObject({ ok: false, fetchedAt: T+2000, status: 'stale', error: 'timeout', lastAttemptAt: T+5000 });
  const payload = JSON.parse((await buildMarketsPayload(db, T+5100))!.body);
  expect(payload.sections[0]).toMatchObject({ fetchedAt: T+2000, stale: true, refreshFailed: true });
  await upsertSnapshot(db, key, section, T+6000);
  expect(await health(T+6010)).toMatchObject({ ok: true, fetchedAt: T+6000, status: 'fresh', lastAttemptAt: T+6000 });
});

test('legacy first-failure placeholder is unavailable without guessing a previous attempt time', async () => {
  const { db } = createTestD1();
  await db.prepare("INSERT INTO snapshots(key,body,etag,fetched_at,ok,error) VALUES(?1,'{}',?2,?3,0,'failed')").bind(key, '"bf21a9e8fbc5a3846fb05b4fa0859e0917b2202f"', T).run();
  expect(toHealthMap(await listSnapshotMeta(db), T)[key]).toMatchObject({ fetchedAt: 0, status: 'unavailable', lastAttemptAt: null });
});

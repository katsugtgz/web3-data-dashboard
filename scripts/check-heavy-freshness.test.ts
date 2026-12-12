import { expect, test } from 'bun:test';
import { checkHeavyFreshness } from './check-heavy-freshness.mts';

const now = Date.UTC(2026, 11, 12);
const keys = ['markets:defi', 'markets:yields', 'airdrops:asso7878', 'airdrops:arndxt', 'airdrops:defillama'] as const;

test('checks heavy inputs independently of aggregate Worker health', async () => {
  const endpoint = 'https://worker.example/health';
  const calls: string[] = [];
  const snapshots = Object.fromEntries(keys.map(key => [key, { fetchedAt: now - 11 * 3_600_000, ok: true }]));
  const read = async (url: URL, options: RequestInit) => {
    calls.push(url.href);
    expect(options).toMatchObject({ method: 'GET', redirect: 'error' });
    return Response.json({ ok: true, ready: false, snapshots });
  };
  const report = await checkHeavyFreshness(endpoint, now, read);
  expect(calls).toEqual([endpoint]);
  expect(report.fresh).toBe(false);
  expect(report.snapshots).toEqual(keys.map(key => ({ key, status: 'stale', ageMinutes: 660 })));
});

test('honors the 90-minute boundary, failed attempts and missing auxiliary snapshots', async () => {
  const snapshots = Object.fromEntries(keys.map(key => [key, { fetchedAt: now - 90 * 60_000, ok: true }]));
  const read = async () => Response.json({ ok: false, snapshots });
  const endpoint = 'https://worker.example/health';
  expect((await checkHeavyFreshness(endpoint, now, read)).fresh).toBe(true);
  snapshots['markets:defi'].ok = false;
  delete snapshots['airdrops:arndxt'];
  const result = await checkHeavyFreshness(endpoint, now, read);
  expect(result.fresh).toBe(false);
  expect(result.snapshots.filter(row => row.status !== 'fresh')).toEqual([
    { key: 'markets:defi', status: 'stale', ageMinutes: 90 },
    { key: 'airdrops:arndxt', status: 'unavailable', ageMinutes: null },
  ]);
});

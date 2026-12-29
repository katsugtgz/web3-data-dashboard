import { expect, spyOn, test } from 'bun:test';
import type { SourceHealth } from '../shared/types';
import { checkSourceHealth } from './check-source-health.mts';

const now = Date.UTC(2026, 11, 29);
const day = 86_400_000;
const endpoint = 'https://worker.example/sources.json';
const source = (status: SourceHealth['status'] = 'down', lastOkAt: number | null = now - 11 * day) => ({
  id: 'x:DarkLord_gr', platform: 'x', handle: 'DarkLord_gr', status, lastOkAt,
});

function readSources(rows: unknown) {
  return async () => Response.json(rows);
}

test('flags an old down source for review without claiming the handle is deleted or changing it', async () => {
  const rows = [source()];
  const before = JSON.stringify(rows);
  const calls: string[] = [];
  const report = await checkSourceHealth(endpoint, now, async (url, options) => {
    calls.push(url.href);
    expect(options).toMatchObject({ method: 'GET', redirect: 'error' });
    return Response.json(rows);
  });
  expect(calls).toEqual([endpoint]);
  expect(report).toEqual({
    observedAt: now,
    sourceCount: 1,
    reviewRequired: true,
    sourcesNeedingReview: [{ ...source(), lastSuccessAgeHours: 264, reason: 'last_success_7d_or_older' }],
  });
  expect(JSON.stringify(rows)).toBe(before);
});

test('uses the inclusive seven-day last-success boundary only for down status', async () => {
  const result = await checkSourceHealth(endpoint, now, readSources([
    { ...source('down', now - 7 * day), id: 'x:boundary' },
    { ...source('down', now - 7 * day + 1), id: 'x:recent' },
    { ...source('degraded'), id: 'x:degraded' },
    { ...source('ok'), id: 'x:recovered' },
  ]));
  expect(result.sourcesNeedingReview.map(row => row.id)).toEqual(['x:boundary']);
});

test('never invents an outage age for a down source with no known successful read', async () => {
  const result = await checkSourceHealth(endpoint, now, readSources([source('down', null)]));
  expect(result.sourcesNeedingReview).toEqual([
    { ...source('down', null), lastSuccessAgeHours: null, reason: 'last_success_unknown' },
  ]);
});

test('returns no review requirement after recovery, even when the successful timestamp is old', async () => {
  const result = await checkSourceHealth(endpoint, now, readSources([source('ok')]));
  expect(result.reviewRequired).toBe(false);
  expect(result.sourcesNeedingReview).toEqual([]);
});

test('rejects unavailable or invalid source metadata rather than reporting a clear monitor', async () => {
  for (const rows of [null, {}, [], [{ ...source(), status: 'unknown' }], [source('down', now + 1)],
    [source('down', -1)], [source('down', 0)], [source(), source()],
    [{ ...source(), lastOkAt: 'yesterday' }], [{ ...source(), id: '' }], [{ status: 'down' }]]) {
    await expect(checkSourceHealth(endpoint, now, readSources(rows))).rejects.toThrow('source metadata');
  }
});

test('rejects unsuccessful HTTP responses and propagates read failures', async () => {
  await expect(checkSourceHealth(endpoint, now, async () => new Response('private error', { status: 503 })))
    .rejects.toThrow('HTTP 503');
  await expect(checkSourceHealth(endpoint, now, async () => { throw new Error('network unavailable'); }))
    .rejects.toThrow('network unavailable');
});

test('only reads the exact HTTPS source report URL and rejects invalid observation times', async () => {
  for (const url of ['http://worker.example/sources.json', 'https://user:secret@worker.example/sources.json',
    'https://worker.example/health', `${endpoint}?refresh=1`, `${endpoint}#fragment`]) {
    let called = false;
    await expect(checkSourceHealth(url, now, async () => { called = true; return Response.json([]); }))
      .rejects.toThrow('Expected an HTTPS Worker /sources.json URL');
    expect(called).toBe(false);
  }
  for (const time of [NaN, Infinity, -1]) {
    await expect(checkSourceHealth(endpoint, time, readSources([source()])))
      .rejects.toThrow('observation time');
  }
});


test('observes the clock after receiving a source success newer than the request start', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(now);
  try {
    const result = await checkSourceHealth(endpoint, undefined, async () => {
      clock.mockReturnValue(now + 2000);
      return Response.json([source('ok', now + 1000)]);
    });
    expect(result.observedAt).toBe(now + 2000);
    expect(result.reviewRequired).toBe(false);
    // Explicit test clocks remain authoritative, even if the real clock moves.
    await expect(checkSourceHealth(endpoint, now, readSources([source('ok', now + 1000)])))
      .rejects.toThrow('source metadata');
  } finally {
    clock.mockRestore();
  }
});

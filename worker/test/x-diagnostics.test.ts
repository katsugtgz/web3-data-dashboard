
import { expect, test } from 'bun:test';
import { applyMigrations, createTestD1, MIGRATION_FILES } from './helpers';
import { decodeXFailureMask, encodeXFailureMask, type XFailureReason } from '../../shared/xSourceHealth';
import worker from '../src/index';
import { querySourcesHealth } from '../src/normalize/cluster';
import { pollXBatch } from '../src/sources/x';

const now = Date.parse('2026-12-30T16:00:00Z');
const handle = 'FixtureAlerts';

test('actual HTTP denial is persisted as sanitized diagnostics on the existing source update', async () => {
  const { db, sqlite, queries } = createTestD1();
  sqlite.query("INSERT INTO sources (id, platform, handle, trust, enabled, status, last_ok_at, last_seen_id) VALUES (?, 'x', ?, 0.8, 1, 'down', ?, '111110')").run('x:' + handle, handle, now - 3600000);
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response('private upstream response TOKEN:DO_NOT_STORE', { status: 403 });
  }) as unknown as typeof fetch;
  try {
    const result = await pollXBatch(db, 1, now, null, undefined, 'https://mirror.example');
    expect(result).toMatchObject({ degraded: 1, failures: { http_403: 1 } });
    const health = await querySourcesHealth(db);
    expect(health[0]).toMatchObject({ xFailureReasons: ['http_403'], xLastAttemptAt: now, lastOkAt: now - 3600000 });
    expect(calls).toHaveLength(2);
    expect(queries.filter(q => /^\s*UPDATE sources/i.test(q))).toHaveLength(1);
    expect(JSON.stringify(health)).not.toContain('TOKEN:DO_NOT_STORE');
  } finally {
    globalThis.fetch = original;
    sqlite.close();
  }
});


function seedSource(t: ReturnType<typeof createTestD1>, platform = 'x', suffix = handle) {
  t.sqlite.query("INSERT INTO sources (id, platform, handle, trust, enabled, status, last_ok_at, last_seen_id) VALUES (?, ?, ?, 0.8, 1, 'down', ?, '111110')").run(platform + ':' + suffix, platform, suffix, now - 3600000);
}

function timelines(postedAt: number) {
  const date = new Date(postedAt).toUTCString();
  return `<rss><channel><item><title>Fixture points campaign</title><link>https://x.com/${handle}/status/111111</link><pubDate>${date}</pubDate></item></channel></rss>`;
}
const rssEmpty = '<rss><channel></channel></rss>';
const nextEmpty = '<script id="__NEXT_DATA__">{"props":{"pageProps":{"timeline":{"entries":[]}}}}</script>';

test('every observed failure class is bounded, persisted, and makes exactly the preexisting request and row-write count', async () => {
  const cases: Array<[XFailureReason, (url: string) => Response]> = [
    ['http_401', () => new Response('PRIVATE_RESPONSE', { status: 401 })],
    ['http_403', () => new Response('PRIVATE_RESPONSE', { status: 403 })],
    ['rate_limited', () => new Response('PRIVATE_RESPONSE', { status: 429 })],
    ['upstream_5xx', () => new Response('PRIVATE_RESPONSE', { status: 503 })],
    ['upstream_http', () => new Response('PRIVATE_RESPONSE', { status: 404 })],
    ['timeout', () => { throw new DOMException('PRIVATE_ERROR', 'TimeoutError'); }],
    ['transport', () => { throw new Error('PRIVATE_ERROR'); }],
    ['empty', url => new Response(url.endsWith('/rss') ? rssEmpty : nextEmpty)],
    ['invalid_payload', () => new Response('<html>PRIVATE_RESPONSE</html>')],
    ['parser_rejected', url => new Response(url.endsWith('/rss')
      ? '<rss><channel><item><title>PRIVATE_RESPONSE</title></item></channel></rss>'
      : '<script id="__NEXT_DATA__">INVALID_PRIVATE_JSON</script>')],
    ['stale', url => new Response(url.endsWith('/rss') ? timelines(now - 15 * 86400000)
      : '<script id="__NEXT_DATA__">{"props":{"pageProps":{"timeline":{"entries":[{"content":{"tweet":{"id_str":"111111","created_at":"2026-12-01T00:00:00Z","full_text":"stale"}}}]}}}}</script>')],
  ];
  const original = globalThis.fetch;
  try {
    for (const [reason, responder] of cases) {
      const t = createTestD1();
      seedSource(t);
      let calls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL) => { calls++; return responder(String(input)); }) as unknown as typeof fetch;
      const summary = await pollXBatch(t.db, 1, now, null, undefined, 'https://mirror.example');
      expect(summary.failures).toEqual({ [reason]: 1 });
      const health = await querySourcesHealth(t.db);
      expect(health[0].xFailureReasons).toEqual([reason]);
      expect(health[0].xLastAttemptAt).toBe(now);
      expect(health[0].lastOkAt).toBe(now - 3600000);
      expect(calls).toBe(2);
      expect(t.queries.filter(q => /^\s*UPDATE sources/i.test(q))).toHaveLength(1);
      expect(JSON.stringify(health)).not.toContain('PRIVATE');
      t.sqlite.close();
    }
  } finally { globalThis.fetch = original; }
});

test('optional failed comparisons are recorded if cached data cannot prove coverage, then cleared on fresh success', async () => {
  const t = createTestD1();
  seedSource(t);
  seedSource(t, 'telegram', 'control');
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => ++calls === 1
    ? new Response(timelines(now - 2 * 86400000))
    : new Response('UNEXPOSED', { status: 403 })) as unknown as typeof fetch;
  try {
    const failed = await pollXBatch(t.db, 1, now);
    expect(failed).toMatchObject({ degraded: 1, failures: { http_403: 1, stale_evidence: 1 } });
    const before = await querySourcesHealth(t.db);
    const x = before.find(x => x.platform === 'x')!;
    expect(x.xFailureReasons).toEqual(['stale_evidence', 'http_403']);
    expect(x.xLastAttemptAt).toBe(now);
    expect(x.lastOkAt).toBe(now - 3600000);
    expect(calls).toBe(4); // unchanged: all existing mirror comparisons, no syndication
    expect(before.find(x => x.platform === 'telegram')).not.toHaveProperty('xFailureReasons');
    globalThis.fetch = (async () => { calls++; return new Response(timelines(now - 30000)); }) as unknown as typeof fetch;
    expect((await pollXBatch(t.db, 1, now + 300000)).degraded).toBe(0);
    const recovered = (await querySourcesHealth(t.db)).find(x => x.platform === 'x')!;
    expect(recovered).toMatchObject({ status: 'ok', xFailureReasons: [], xLastAttemptAt: now + 300000, lastOkAt: now + 300000 });
    expect(calls).toBe(5);
  } finally { globalThis.fetch = original; t.sqlite.close(); }
});

test('processing failure persists only its classification, not exception message', async () => {
  const t = createTestD1();
  seedSource(t);
  expect((await pollXBatch(t.db, 1, now, null, async () => { throw new Error('PRIVATE_LOCAL_DETAILS'); })).failures).toEqual({ processing: 1 });
  expect((await querySourcesHealth(t.db))[0].xFailureReasons).toEqual(['processing']);
  t.sqlite.close();
});

test('pre-migration fallback preserves old source writes and API shape; additive migration and rollback cannot mislabel old attempts', async () => {
  const t = createTestD1(MIGRATION_FILES.slice(0, -1));
  seedSource(t);
  const before = (await querySourcesHealth(t.db))[0];
  expect(before).not.toHaveProperty('xFailureReasons');
  const result = await pollXBatch(t.db, 1, now, null, async () => []);
  expect(result).toMatchObject({ degraded: 1, failures: { empty: 1 } });
  expect(t.sqlite.query('SELECT last_polled_at, fail_count FROM sources').get()).toEqual({ last_polled_at: now, fail_count: 1 });
  expect((await querySourcesHealth(t.db))[0]).not.toHaveProperty('xLastAttemptAt');
  applyMigrations(t.sqlite, MIGRATION_FILES.slice(-1));
  expect(t.sqlite.query('SELECT x_failure_mask,x_failure_recorded_at FROM sources').get()).toEqual({ x_failure_mask: null, x_failure_recorded_at: null });
  expect((await querySourcesHealth(t.db))[0]).not.toHaveProperty('xFailureReasons');
  await pollXBatch(t.db, 1, now + 300000, null, async () => []);
  expect((await querySourcesHealth(t.db))[0].xFailureReasons).toEqual(['empty']);
  // An older Worker updating the existing poll timestamp must not expose the old diagnosis as current.
  t.sqlite.query('UPDATE sources SET last_polled_at = ?').run(now + 400000);
  expect((await querySourcesHealth(t.db))[0]).not.toHaveProperty('xFailureReasons');
  t.sqlite.close();
});

test('public sources.json serializes only finite allowlisted diagnostics and leaves non-X sources unchanged', async () => {
  const t = createTestD1();
  seedSource(t);
  seedSource(t, 'telegram', 'control');
  seedSource(t, 'x', 'broken');
  seedSource(t, 'x', 'future');
  t.sqlite.query('UPDATE sources SET x_failure_mask = ?, x_failure_recorded_at = ?, last_polled_at = ? WHERE id = ?')
    .run(encodeXFailureMask(['http_403', 'timeout']), now, now, 'x:' + handle);
  t.sqlite.query('UPDATE sources SET x_failure_mask = ?, x_failure_recorded_at = ?, last_polled_at = ? WHERE handle IN (?, ?)')
    .run(1073741824, now, now, 'broken', 'control');
  const future = Date.now() + 86400000;
  t.sqlite.query('UPDATE sources SET x_failure_mask = ?, x_failure_recorded_at = ?, last_polled_at = ? WHERE handle = ?')
    .run(encodeXFailureMask(['http_403']), future, future, 'future');
  expect(decodeXFailureMask('PRIVATE_STRING')).toBeNull();
  expect(decodeXFailureMask(-1)).toBeNull();
  expect(decodeXFailureMask(1.5)).toBeNull();
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const r = await worker.fetch(new Request('https://radar.test/sources.json'), { DB: t.db }, ctx);
  expect(r.status).toBe(200);
  const list = await r.json() as Awaited<ReturnType<typeof querySourcesHealth>>;
  expect(list.find(x => x.handle === handle)).toMatchObject({ xFailureReasons: ['timeout', 'http_403'], xLastAttemptAt: now });
  expect(list.find(x => x.handle === 'broken')).not.toHaveProperty('xFailureReasons');
  expect(list.find(x => x.handle === 'control')).not.toHaveProperty('xFailureReasons');
  expect(list.find(x => x.handle === 'future')).not.toHaveProperty('xFailureReasons');
  expect(t.queries.filter(q => /^\s*(UPDATE|INSERT|DELETE)/i.test(q))).toHaveLength(0);
  t.sqlite.close();
});


test('pre-fetch local prerequisite failure is recorded without touching the upstream', async () => {
  const t = createTestD1();
  seedSource(t);
  t.sqlite.exec('DROP TABLE known_domains');
  let requests = 0;
  const result = await pollXBatch(t.db, 1, now, null, async () => { requests++; return []; });
  expect(requests).toBe(0);
  expect(result.failures).toEqual({ processing: 1 });
  expect((await querySourcesHealth(t.db))[0]).toMatchObject({ xFailureReasons: ['processing'], xLastAttemptAt: now });
  expect(t.queries.filter(q => /^\s*UPDATE sources/i.test(q))).toHaveLength(1);
  t.sqlite.close();
});

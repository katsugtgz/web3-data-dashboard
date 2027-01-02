import { expect, test } from 'bun:test';
import { fetchXTimelineBestEffort, pollXBatch } from '../src/sources/x';
import { createTestD1 } from './helpers';

const now = Date.parse('2026-12-12T12:00:00Z');
const hour = 3_600_000;
const handle = 'FixtureAlerts';

function item(id: string, hoursAgo: number, text = 'Example points campaign') {
  return `<item><title>${text}</title><link>https://x.com/${handle}/status/${id}</link>
    <pubDate>${new Date(now - hoursAgo * hour).toUTCString()}</pubDate></item>`;
}

const rss = (...items: string[]) => new Response(`<rss><channel>${items.join('')}</channel></rss>`);

async function withResponses(
  responses: (() => Response)[] | ((url: string, init?: RequestInit) => Response | Promise<Response>),
  verify: (requests: string[]) => Promise<void>,
) {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(String(input));
    if (typeof responses === 'function') return responses(String(input), init);
    return responses[requests.length - 1]?.() ?? new Response(null, { status: 503 });
  }) as unknown as typeof fetch;
  try {
    await verify(requests);
  } finally {
    globalThis.fetch = original;
  }
}

test('a public mirror inside the 14-day window cannot mask a newer post on the next mirror', async () => {
  const old = item('111111', 5 * 24);
  await withResponses([
    () => rss(old),
    () => rss(old, item('111112', 2)),
  ], async requests => {
    const posts = await fetchXTimelineBestEffort(handle, now);
    expect(posts.map(p => p.idStr)).toContain('111112');
    expect(posts.filter(p => p.idStr === '111111')).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(requests[0]).not.toBe(requests[1]);
  });
});

test('stop on a matching 24h item anywhere in the feed; keep a useful pinned feed private', async () => {
  await withResponses([
    () => rss(item('111111', 240), item('111112', 24)),
    () => rss(item('111113', 336)),
  ], async requests => {
    expect(await fetchXTimelineBestEffort(handle, now)).toHaveLength(2);
    expect(requests).toHaveLength(1);
    expect(await fetchXTimelineBestEffort(handle, 'https://mirror.example', now)).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toBe('https://mirror.example/FixtureAlerts/rss');
  });
});

test('an explicit repost or tolerated clock skew is not proof this handle has a recent post', async () => {
  await withResponses([
    () => rss(item('111111', 1).replace(handle, 'OtherAuthor'), item('111112', -0.1)),
    () => rss(item('111113', 2).replace(handle, handle.toLowerCase())),
  ], async requests => {
    const posts = await fetchXTimelineBestEffort(handle, now);
    expect(posts.map(p => p.idStr)).toEqual(['111111', '111112', '111113']);
    expect(requests).toHaveLength(2);
  });
});

test('a later timeout and stale or denied replies cannot erase a useful feed or trigger syndication', async () => {
  const signals = new Set<AbortSignal | null | undefined>();
  let n = 0;
  await withResponses((_url, init) => {
    signals.add(init?.signal);
    n++;
    if (n === 1) return rss(item('111111', 335));
    if (n === 2) throw new DOMException('timeout', 'TimeoutError');
    if (n === 3) return rss(item('111110', 337));
    return new Response(null, { status: 429 });
  }, async requests => {
    expect((await fetchXTimelineBestEffort(handle, now)).map(p => p.idStr)).toEqual(['111111']);
    expect(requests).toHaveLength(4);
    expect(requests.every(url => url.endsWith('/rss'))).toBe(true);
    expect(signals.size).toBe(2);
  });
});

test('the four RSS attempts include every redirect; syndication never follows a redirect', async () => {
  const modes: (string | undefined)[] = [];
  await withResponses((_url, init) => {
    modes.push(init?.redirect);
    return new Response(null, { status: 302, headers: { location: '/redirected' } });
  }, async requests => {
    await expect(fetchXTimelineBestEffort(handle, now)).rejects.toMatchObject({
      failures: ['transport', 'upstream_http'],
    });
    expect(requests).toHaveLength(5);
    expect(requests.at(-1)).toBe('https://syndication.twitter.com/srv/timeline-profile/screen-name/FixtureAlerts');
    expect(new Set(modes)).toEqual(new Set(['manual']));
  });
});

function sourceDb(handles: string[]) {
  const { db, sqlite } = createTestD1();
  for (const h of handles) {
    sqlite.query(`INSERT INTO sources
      (id, platform, handle, trust, enabled, last_seen_id, last_ok_at)
      VALUES (?, 'x', ?, 0.8, 1, '111110', ?)`).run('x:' + h, h, now - hour);
  }
  return { db, sqlite };
}

test('a denied origin is not retried by a concurrent sibling or fallback until the next batch', async () => {
  // Same hash bucket intentionally, so a post-response Set alone would still hit the host three times.
  const { db, sqlite } = sourceDb(['TestA', 'TestE', 'TestI']);
  await withResponses(async () => {
    await Promise.resolve();
    return new Response('slow down', { status: 429 });
  }, async requests => {
    const batch = await pollXBatch(db, 3, now);
    expect(batch).toMatchObject({ polled: 3, degraded: 3, failures: { rate_limited: 3 } });
    expect(new Set(requests.map(s => new URL(s).origin)).size).toBe(5);
    expect(requests).toHaveLength(5);
    expect(sqlite.query('SELECT DISTINCT last_ok_at,last_seen_id,next_poll_at FROM sources').all()).toEqual([
      { last_ok_at: now - hour, last_seen_id: '111110', next_poll_at: now + 300_000 },
    ]);
    expect((await pollXBatch(db, 3, now + hour)).degraded).toBe(3);
    expect(requests).toHaveLength(10);
  });
});

test('an oversized batch still spends at most fifteen timeline fetches and leaves unpolled sources alone', async () => {
  const { db, sqlite } = sourceDb(['TestA', 'TestB', 'TestC', 'TestD']);
  await withResponses(() => new Response(null, { status: 503 }), async requests => {
    expect(await pollXBatch(db, 12, now)).toMatchObject({ polled: 3, degraded: 3, failures: { upstream_http: 3 } });
    expect(requests).toHaveLength(15);
    expect(sqlite.query('SELECT COUNT(*) AS n FROM sources WHERE last_polled_at IS NULL').get()).toEqual({ n: 1 });
  });
});

test('overlap keeps complete posts, filters noise, and advances only through the ten actually processed drops', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const drop = (seq: number) => item(String(111110 + seq), seq <= 10 ? 96 : 1,
    `Proto${seq} testnet airdrop quest live at https://xproto${seq}.xyz/quest`);
  const earlier = Array.from({ length: 10 }, (_, i) => drop(i + 1));
  const later = [item('111111', 96, 'different text'), drop(11),
    item('111122', 1, 'Preview of a Polymarket betting market https://polymarket.com')];
  await withResponses([() => rss(...earlier), () => rss(...later), () => rss(...later)], async requests => {
    const first = await pollXBatch(db, 1, now);
    expect(first).toMatchObject({ insertedPosts: 10, degraded: 0 });
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '111120' });
    expect(await pollXBatch(db, 1, now + 60_000)).toMatchObject({ insertedPosts: 1, degraded: 0 });
    expect(sqlite.query('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 11 });
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '111122' });
    expect(requests).toHaveLength(3);
  });
});

test('a combined backlog cannot exceed the D1 100-bind limit or jump an unresolved recent post', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const boundedDb = {
    ...db,
    prepare(sql: string) {
      if (/\?(?:10[1-9]|1[1-9]\d|[2-9]\d\d)/.test(sql)) throw new Error('over 100 bound parameters');
      return db.prepare(sql);
    },
  } as D1Database;
  const page = (start: number) => rss(...Array.from({ length: 60 }, (_, i) => {
    const id = String(111111 + start + i);
    const entry = item(id, 1, `Proto${id} testnet airdrop live https://t.co/link${id}`);
    return start ? entry : entry.replace(handle, 'OtherAuthor');
  }));
  await withResponses([() => page(0), () => page(60)], async requests => {
    expect(await pollXBatch(boundedDb, 1, now)).toMatchObject({ insertedPosts: 10, degraded: 0 });
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '111110' });
    expect(requests.filter(r => r.startsWith('https://t.co/'))).toHaveLength(8);
  });
});

test('cached duplicate within 14 days cannot prove recent X coverage; fresh matching post recovers', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const old = item('111110', 48);
  await withResponses([
    () => rss(old),
    () => rss(item('111111', 1)),
  ], async requests => {
    const cached = await pollXBatch(db, 1, now, null, undefined, 'https://mirror.example');
    expect(cached).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 1, failures: { stale_evidence: 1 } });
    expect(sqlite.query('SELECT status,last_ok_at,last_seen_id,next_poll_at FROM sources').get()).toEqual({
      status: 'degraded', last_ok_at: now - hour, last_seen_id: '111110', next_poll_at: now + 300_000,
    });
    expect((await pollXBatch(db, 1, now + 60_000, null, undefined, 'https://mirror.example')).polled).toBe(0);
    const recovered = await pollXBatch(db, 1, now + 300_000, null, undefined, 'https://mirror.example');
    expect(recovered.degraded).toBe(0);
    expect(sqlite.query('SELECT status,last_ok_at,last_seen_id,next_poll_at FROM sources').get()).toEqual({
      status: 'ok', last_ok_at: now + 300_000, last_seen_id: '111111', next_poll_at: null,
    });
    expect(requests).toHaveLength(2);
  });
});

test('reachable but quiet X source stays degraded rather than down; keeps historical backfill and healthy non-X rows', async () => {
  const { db, sqlite } = sourceDb([handle]);
  sqlite.query("UPDATE sources SET first_fail_at = ?, fail_count = 8 WHERE platform = 'x'").run(now - 25 * hour);
  sqlite.query("INSERT INTO sources (id, platform, handle, trust, enabled, status, last_ok_at) VALUES ('telegram:control', 'telegram', 'control', 0.8, 1, 'ok', ?)").run(now - 60000);
  await withResponses([
    () => rss(item('111111', 48, 'Proto1 testnet airdrop quest live at https://xproto1.xyz/quest')),
  ], async () => {
    expect(await pollXBatch(db, 1, now, null, undefined, 'https://mirror.example')).toMatchObject({
      insertedPosts: 1, degraded: 1, failures: { stale_evidence: 1 },
    });
    expect(sqlite.query("SELECT status,last_ok_at,last_seen_id,next_poll_at FROM sources WHERE platform = 'x'").get()).toEqual({
      status: 'degraded', last_ok_at: now - hour, last_seen_id: '111111', next_poll_at: now + 6 * hour,
    });
    expect(sqlite.query("SELECT status,last_ok_at FROM sources WHERE platform = 'telegram'").get()).toEqual({
      status: 'ok', last_ok_at: now - 60000,
    });
  });
});

test('reposts, GUID-only items and future-skewed items cannot establish current X coverage', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const repost = item('111111', 1).replace(handle, 'OtherAuthor');
  const guid = item('111112', 1).replace('<link>https://x.com/' + handle + '/status/111112</link>', '<guid>status/111112</guid>');
  await withResponses([() => rss(repost, guid, item('111113', -0.1))], async () => {
    expect(await pollXBatch(db, 1, now, null, undefined, 'https://mirror.example')).toMatchObject({
      degraded: 1, failures: { stale_evidence: 1 },
    });
    expect(sqlite.query('SELECT status,last_ok_at,last_seen_id FROM sources').get()).toEqual({
      status: 'degraded', last_ok_at: now - hour, last_seen_id: '111110',
    });
    expect(sqlite.query('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 0 });
  });
});


test('unproven high IDs do not skip later own-account historical or fresh lower IDs', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const repost = item('99999999', 1, 'FakeProto testnet airdrop at https://fakeproto.xyz/quest').replace(handle, 'OtherAuthor');
  const future = item('99999998', -0.1, 'FutureProto testnet airdrop at https://futureproto.xyz/quest');
  const real = item('111111', 1, 'RealProto testnet airdrop at https://realproto.xyz/quest');
  await withResponses([() => rss(repost, future), () => rss(real)], async () => {
    expect(await pollXBatch(db, 1, now, null, undefined, 'https://mirror.example')).toMatchObject({
      insertedPosts: 0, degraded: 1,
    });
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '111110' });
    expect(await pollXBatch(db, 1, now + 300_000, null, undefined, 'https://mirror.example')).toMatchObject({
      insertedPosts: 1, degraded: 0,
    });
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '111111' });
    expect(sqlite.query('SELECT post_url FROM posts').all()).toEqual([{ post_url: 'https://x.com/FixtureAlerts/status/111111' }]);
  });
});

test('injected post with no explicit account evidence cannot ingest or advance the cursor', async () => {
  const { db, sqlite } = sourceDb([handle]);
  const result = await pollXBatch(db, 1, now, null, async () => [{
    idStr: '99999999', postUrl: `https://x.com/${handle}/status/99999999`,
    postedAt: now - hour, text: 'FakeProto testnet airdrop live at https://fakeproto.xyz/quest',
    urls: ['https://fakeproto.xyz/quest'],
  }]);
  expect(result).toMatchObject({ insertedPosts: 0, degraded: 1, failures: { stale_evidence: 1 } });
  expect(sqlite.query('SELECT last_seen_id,last_ok_at FROM sources').get()).toEqual({
    last_seen_id: '111110', last_ok_at: now - hour,
  });
});

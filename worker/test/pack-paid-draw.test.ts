import { expect, mock, test } from 'bun:test';
import type { FeedItem, FeedResponse } from '../../shared/types';
import legacyPack from '../../shared/test-fixtures/pack-paid-draw-2026-12-31.json';
import worker, { bodyEtag, buildCacheKey } from '../src/index';
import { parseDropPost } from '../src/normalize/parse';
import { classifyDropRelevance } from '../src/normalize/text';
import { createTestD1, MIGRATION_FILES } from './helpers';

const PACK = legacyPack as FeedItem;
const REVISION = 'pack-regression-rev';

const rawPack = [
  'A New Year reward for BNB Chain: a giveaway with $50,000 in Gacha vouchers.',
  'Eligible users who completed at least 3 draws on the $4.44 VICE PACK may claim a separate voucher for free.',
  'The qualification cutoff predates the January redemption deadline.',
].join('\n');

const quest = {
  id: 'control-testnet-quest',
  project: 'Cedar Testnet',
  summary: 'Join the free Cedar testnet. Use test tokens from the faucet and complete a quest to earn protocol points.',
  url: 'https://cedar.example/testnet',
  taskTypes: ['testnet', 'quest', 'points'],
} as const;
const raffle = {
  id: 'control-free-raffle',
  project: 'Maple Protocol',
  summary: 'Maple Protocol testnet quest includes a free raffle with a $500 prize pool. No purchase is required.',
  url: 'https://maple.example/quest',
  taskTypes: ['testnet', 'quest'],
} as const;

test('raw ingest identifies a priced historical draw as gambling even though the later claim is free', () => {
  expect(classifyDropRelevance({text: rawPack, taskTypes: ['other'], urls: []}))
    .toEqual({isDrop: false, reason: 'gambling-or-betting'});
  expect(parseDropPost(rawPack).isRelevantDrop).toBe(false);
});

for (const control of [quest, raffle]) {
  test(`raw ingest keeps ${control.id}`, () => {
    expect(parseDropPost(`${control.summary} ${control.url}`, [control.url]).isRelevantDrop).toBe(true);
  });
}

for (const storage of ['re-rendered D1','same-revision stored JSON','pre-read-model D1 fallback'] as const) {
  test(`/feed.json removes the historical Pack row before pagination: ${storage}`, async () => {
    const fallback = storage === 'pre-read-model D1 fallback';
    const cached = storage === 'same-revision stored JSON';
    const {db, sqlite, queries} = createTestD1(fallback ? MIGRATION_FILES.slice(0, MIGRATION_FILES.indexOf('../migrations/0014_feed_items.sql')) : MIGRATION_FILES);
    const pending: Promise<unknown>[] = [];
    const ctx = {waitUntil(work: Promise<unknown>) { pending.push(work); }} as unknown as ExecutionContext;
    // The Worker deliberately logs its fallback when migration 0014 is absent.
    const log = console.error;
    const logFallback = mock((...args: unknown[]) => { if (args[0] !== 'feed-items:fallback') log(...args); });
    if (fallback) console.error = logFallback;
    try {
      sqlite.query(`INSERT INTO sources (id, platform, handle, lang, trust, enabled)
        VALUES ('telegram:binance_wallet_announcements', 'telegram', 'binance_wallet_announcements', 'en', 0.8, 1)`).run();

      const controls: FeedItem[] = [quest, raffle].map((c, i) => ({
        ...PACK,
        id: c.id,
        project: c.project,
        domain: new URL(c.url).hostname,
        summary: c.summary,
        taskTypes: [...c.taskTypes],
        score: i ? 0.4 : 0.6,
        links: [{url: c.url, known: false}],
        sources: [{platform: 'telegram', handle: 'binance_wallet_announcements', postUrl: `https://t.me/binance_wallet_announcements/${500 + i}`, postedAt: PACK.lastSeen}],
        firstSeen: PACK.firstSeen - (i+1)*1_000,
        lastSeen: PACK.lastSeen - (i+1)*1_000,
        steps: undefined,
        deadline: undefined,
        deadlineAt: undefined,
      }));
      const addCluster = sqlite.query(`INSERT INTO clusters
        (id, project, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count,
          first_seen, last_seen, is_drop, cost, steps, deadline, deadline_updated_at)
        VALUES (?,?,?,?,?,?,'rule','ok','[]',?,1,?,?,1,?,?,?,?)`);
      const addPost = sqlite.query(`INSERT INTO posts
        (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
        VALUES (?,'telegram:binance_wallet_announcements',?,?,?,?,?,?)`);
      const putCached = cached ? sqlite.query('UPDATE feed_items SET rev = ?, item = ? WHERE cluster_id = ?') : null;
      for (const item of [PACK, ...controls]) {
        addCluster.run(item.id, item.project, item.domain ?? null, JSON.stringify(item.chains),
          JSON.stringify(item.taskTypes), item.summary, item.score, item.firstSeen, item.lastSeen, item.cost ?? null,
          JSON.stringify(item.steps ?? []), item.deadline ?? null, item.deadline ? item.lastSeen : null);
        addPost.run(`post-${item.id}`, item.id, item.sources[0].postUrl, item.lastSeen,
          item.id === PACK.id ? rawPack : item.summary, JSON.stringify(item.links.map(l => l.url)), item.firstSeen);
        putCached?.run(REVISION, JSON.stringify(item), item.id);
      }
      const env = {DB: db, CF_VERSION_METADATA: {id: REVISION}};
      for (const sort of ['new', 'score']) {
        const first = new URL('https://radar.test/feed.json');
        first.search = new URLSearchParams({sort, limit: '1', risk: 'exclude'}).toString();
        const res = await worker.fetch(new Request(first.href), env, ctx);
        expect(res.status).toBe(200);
        const page = await res.json() as FeedResponse;
        expect(page.items.map(i => i.id)).toEqual([quest.id]);
        expect(page.cursor).toBeTruthy();

        first.searchParams.set('cursor', page.cursor!);
        const next = await worker.fetch(new Request(first.href), env, ctx);
        expect(next.status).toBe(200);
        expect((await next.json() as FeedResponse).items.map(i => i.id)).toEqual([raffle.id]);
      }
      // Guard against a false green where the pre-rendered test actually rerenders.
      if (cached) expect(queries.some(q => q.includes('LEFT JOIN feed_items f'))).toBe(true);
      if (cached) expect(queries.some(q => q.includes('FROM posts p'))).toBe(false);
      if (fallback) expect(logFallback).toHaveBeenCalledTimes(4);
    } finally {
      await Promise.all(pending);
      if (fallback) console.error = log;
      sqlite.close();
    }
  });
}

test('stale edge body and ETag from the previous publication policy are not reused', async () => {
  const {db, sqlite} = createTestD1();
  const request = new URL('https://radar.test/feed.json');
  const oldKey = `${request.href}?__radar_public=10`;
  const oldBody = JSON.stringify({generatedAt: PACK.lastSeen, items: [PACK]});
  const oldEtag = await bodyEtag(oldBody);
  const store = new Map([[oldKey, new Response(oldBody, {headers: {ETag: oldEtag}})]]);
  const readKeys: string[] = [];
  const pending: Promise<unknown>[] = [];
  const ctx = {waitUntil(work: Promise<unknown>) { pending.push(work); }} as unknown as ExecutionContext;
  const target = globalThis as unknown as {caches?: unknown};
  const existing = target.caches;
  const hadCaches = 'caches' in target;
  target.caches = {default: {
    async match(key: Request) { readKeys.push(key.url); return store.get(key.url)?.clone(); },
    async put(key: Request, value: Response) { store.set(key.url, value); },
  }};
  try {
    const res = await worker.fetch(new Request(request.href, {headers: {'If-None-Match': oldEtag}}), {DB: db}, ctx);
    await Promise.all(pending.splice(0));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({generatedAt: 0, items: []});
    expect(res.headers.get('ETag')).not.toBe(oldEtag);
    expect(readKeys).toEqual([buildCacheKey(request).url]);
    expect(readKeys).not.toContain(oldKey);
    expect(store.has(buildCacheKey(request).url)).toBe(true);
    expect(store.has(oldKey)).toBe(true); // Namespaced, not destructive.
  } finally {
    if (hadCaches) target.caches = existing;
    else delete target.caches;
    sqlite.close();
  }
});

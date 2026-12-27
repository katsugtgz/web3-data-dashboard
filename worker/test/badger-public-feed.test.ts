import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FeedItem, FeedResponse } from '../../shared/types';
import { copyAndValidateSnapshots } from '../../scripts/build-pages.mts';
import { selectFeedOutput } from '../../scripts/snapshot.mts';
import { buildFeedMeta } from '../../src/lib/feedDisplay';
import worker, { type Env } from '../src/index';
import { createTestD1 } from './helpers';

// Two distinct cohorts, adapted from the two deployed card payloads observed
// 2026-12-27. Basis: https://badgerbtc.com/#faq and #tokenomics.
// Keep the old serialized amounts/steps to exercise upgrades without reingest.
const horseshoeId = '86e537b72f7441e9754a52f24182641a75ceb6c8';
const websiteId = '46055df9d0b1070f86729252d90fe64eace0dada';
const now = Date.UTC(2026, 11, 27, 13, 4);
const ref = 'https://x.com/BadgerRGB/status/2135389260392054915';
const oldClaimUrl = 'https://badgerbtc.com/claim';

function priorFeed(): FeedResponse {
  const common = {
    ticker: 'BADGER',
    linkAttribution: 'project' as const,
    summarySource: 'rule' as const,
    sourceCount: 1,
    score: 0.5,
    risk: { level: 'ok' as const, reasons: [] },
    firstSeen: now,
    lastSeen: now,
  };
  return {
    generatedAt: now,
    items: [
      {
        ...common,
        id: horseshoeId,
        project: 'BADGER',
        chains: [],
        taskTypes: ['other'],
        summary: '30M $BADGER exclusively for Horseshoe holders. Separate from the website pool. Eligible holders receive 0.3 $BADGER per Horseshoe, up to 30,000 $BADGER.',
        rewardPool: '30,000 $BADGER',
        links: [{ url: ref, known: false }],
        sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/130986', postedAt: now }],
      },
      {
        ...common,
        id: websiteId,
        project: 'Badgerbtc',
        domain: 'badgerbtc.com',
        verifiedDomain: false,
        chains: ['BNB', 'Solana'],
        taskTypes: ['mint', 'stake'],
        summary: 'If you stake NFT UNSEEN, you get a $BADGER airdrop',
        rewardPool: '50M $BADGER',
        cost: 'Free',
        steps: ['Open Website', 'Fill your BTC Address', 'Claim your $BADGER', 'Submit BTC Address'],
        links: [{ url: oldClaimUrl, known: false }],
        sources: [{ platform: 'telegram', handle: 'PemulungAirdropID', postUrl: 'https://t.me/PemulungAirdropID/96258', postedAt: now }],
      },
    ],
  };
}

function assertPools(items: FeedItem[]) {
  const byId = new Map(items.map(item => [item.id, item]));
  const horseshoe = byId.get(horseshoeId);
  const website = byId.get(websiteId);
  expect(horseshoe?.rewardPool).toMatch(/^(?:30\s*M(?:illion)?|30,000,000)\s+\$?BADGER$/i);
  expect(website?.rewardPool).toMatch(/^(?:50\s*M(?:illion)?|50,000,000)\s+\$?BADGER$/i);
  // The actual card/compact UI metadata must not label the 30,000 cap or
  // 80M combined total as the Horseshoe campaign's Reward pool.
  const uiPool = buildFeedMeta(horseshoe!).find(pill => pill.label === 'Reward pool');
  expect(uiPool?.value).toBe(horseshoe?.rewardPool);
  expect(horseshoe?.sources).not.toHaveLength(0);
}

function assertClosedWebsite(items: FeedItem[]) {
  const website = items.find(item => item.id === websiteId);
  expect(website).toBeDefined();
  expect(website!.cost ?? '').not.toMatch(/\bfree\b/i);
  expect(website!.steps ?? []).toHaveLength(0);
  expect(website!.taskTypes).toEqual(['other']);
  expect(website!.summary).toMatch(/registration (?:has )?closed/i);
  expect(website!.summary).toMatch(/claim[^.]*pending/i);
  expect(website!.links.map(link => link.url)).toContain('https://badgerbtc.com/#faq');
  expect(website!.links.map(link => link.url)).not.toContain(oldClaimUrl);
  expect(buildFeedMeta(website!).map(pill => pill.value)).not.toContain('Free');
  expect(website!.sources).not.toHaveLength(0);
}

function seedLegacy() {
  const { sqlite, db } = createTestD1();
  for (const item of priorFeed().items) {
    const src = item.sources[0];
    const srcId = `telegram:${src.handle.toLowerCase()}`;
    sqlite.query(`INSERT INTO sources (id, platform, handle, lang, trust, enabled)
                   VALUES (?1, 'telegram', ?2, 'en', 0.8, 1)`).run(srcId, src.handle);
    sqlite.query(`INSERT INTO clusters (
      id, project, ticker, domain, chains, task_types, summary, summary_source,
      risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop, reward_pool, cost, steps
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'rule', 'ok', '[]', ?8, 1, ?9, ?9, 1, ?10, ?11, ?12)`).run(
      item.id, item.project, item.ticker!, item.domain ?? null, JSON.stringify(item.chains),
      JSON.stringify(item.taskTypes), item.summary, item.score, now, item.rewardPool!, item.cost ?? null,
      JSON.stringify(item.steps ?? []),
    );
    sqlite.query(`INSERT INTO posts (
      id, source_id, post_url, posted_at, text, urls, cluster_id, created_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?4)`).run(
      `post-${item.id}`, srcId, src.postUrl, now, item.summary, JSON.stringify(item.links.map(link => link.url)), item.id,
    );
    // Old deploy's already materialized representation, as well as stale rich
    // metadata in clusters; a policy rollout must handle both.
    sqlite.query(`UPDATE feed_items SET item = ?1, rev = 'old-policy' WHERE cluster_id = ?2`)
      .run(JSON.stringify(item), item.id);
  }
  return { sqlite, db };
}

async function fetchFeed(env: Env): Promise<FeedResponse> {
  const work: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => work.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const res = await worker.fetch(new Request('https://radar.test/feed.json?sort=new'), env, ctx);
  expect(res.status).toBe(200);
  const json = await res.json() as FeedResponse;
  await Promise.all(work);
  return json;
}

describe('BADGER on Worker and Pages feeds', () => {
  for (const [path, assertFeed] of [
    ['scopes reward pool metadata', assertPools],
    ['removes unverified old website actions', assertClosedWebsite],
  ] as const) {
    test(`Worker ${path} on cold, cached, and migration fallback reads`, async () => {
      const { sqlite, db } = seedLegacy();
      try {
        const env: Env = { DB: db, CF_VERSION_METADATA: { id: 'new-policy' } };
        const first = await fetchFeed(env);
        const warm = await fetchFeed(env);
        expect(warm).toEqual(first);
        sqlite.exec('DROP TABLE feed_items');
        const fallback = await fetchFeed(env);
        for (const feed of [first, warm, fallback]) assertFeed(feed.items);
      } finally {
        sqlite.close();
      }
    });

    test(`Pages ${path} while retaining the last committed snapshot`, async () => {
      const dir = await mkdtemp(join(tmpdir(), 'radar-badger-qa-'));
      try {
        const raw = JSON.stringify(priorFeed());
        await Promise.all([
          writeFile(join(dir, 'feed.json'), raw),
          writeFile(join(dir, 'airdrops.json'), JSON.stringify({ cards: [{ r: 1 }], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: now })),
          writeFile(join(dir, 'markets.json'), JSON.stringify({ generatedAt: now, sections: [{ id: 'crypto', rows: [{ cells: ['Bitcoin'] }] }], sectors: [] })),
          writeFile(join(dir, 'sources.json'), JSON.stringify([{ id: 'telegram:airdropfind', status: 'ok' }])),
        ]);
        const dest = join(dir, 'dist');
        const retained = await selectFeedOutput({ generatedAt: now, items: [] }, 0, async () => JSON.parse(raw));
        await copyAndValidateSnapshots(dir, dest, now);
        const published = JSON.parse(await readFile(join(dest, 'feed.json'), 'utf8')) as FeedResponse;
        expect(await readFile(join(dir, 'feed.json'), 'utf8')).toBe(raw);
        for (const feed of [retained, published]) assertFeed(feed.items);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
});

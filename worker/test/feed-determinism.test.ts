import { describe, expect, test } from 'bun:test';
import { createTestD1 } from './helpers';
import { hasFeedSourcePlatform } from '../../src/lib/feedDisplay';
import { queryFeed } from '../src/normalize/cluster';

function createSqliteD1(): D1Database {
  return createTestD1().db;
}

async function seedCluster(db: D1Database, id: string, score: number, lastSeen: number): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO sources (id, platform, handle, lang, trust, enabled)
       VALUES ('telegram:det', 'telegram', 'det', 'en', 0.8, 1)`,
    )
    .run();
  await db
    .prepare(
      `INSERT INTO clusters (id, project, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
       VALUES (?1, ?2, '[]', '["quest"]', ?2, 'rule', 'ok', '[]', ?3, 1, ?4, ?4, 1)`,
    )
    .bind(id, `Project ${id}`, score, lastSeen)
    .run();
  await db
    .prepare(
      `INSERT INTO posts (id, source_id, post_url, posted_at, text, urls, cluster_id, created_at)
       VALUES (?1, 'telegram:det', ?2, ?3, ?4, '[]', ?5, ?3)`,
    )
    .bind(`p_${id}`, `https://t.me/det/${id}`, lastSeen, `Project ${id} quest live`, id)
    .run();
}

describe('feed response determinism', () => {
  test('empty feed keeps a constant generatedAt so ETags survive cache misses', async () => {
    const db = createSqliteD1();
    const a = await queryFeed(db, new Set());
    const b = await queryFeed(db, new Set());
    expect(a.items).toEqual([]);
    expect(a.generatedAt).toBe(b.generatedAt);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test('contentTs seeds generatedAt on the empty branch and non-empty branch', async () => {
    const db = createSqliteD1();
    const empty = await queryFeed(db, new Set(), { contentTs: 12345 });
    expect(empty.generatedAt).toBe(12345);

    await seedCluster(db, 'c1', 0.5, 777);
    const nonEmpty = await queryFeed(db, new Set(), { contentTs: 999 });
    expect(nonEmpty.items.length).toBe(1);
    expect(nonEmpty.generatedAt).toBe(999);
  });

  test('score/last_seen ties order by id and repeated builds are byte-identical', async () => {
    const db = createSqliteD1();
    // Same score, same lastSeen: only the id tiebreak can stabilize order.
    for (const id of ['zeta', 'alpha', 'midway']) {
      await seedCluster(db, id, 0.5, 1000);
    }
    const first = await queryFeed(db, new Set());
    const second = await queryFeed(db, new Set());
    expect(first.items.map(i => i.id)).toEqual(['alpha', 'midway', 'zeta']);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  test('sort=new ties also order by id', async () => {
    const db = createSqliteD1();
    for (const id of ['beta', 'delta', 'kappa']) {
      await seedCluster(db, id, 0.1, 2000);
    }
    const feed = await queryFeed(db, new Set(), { sort: 'new' });
    expect(feed.items.map(i => i.id)).toEqual(['beta', 'delta', 'kappa']);
  });

  test('excludes 0-post orphan clusters from queryFeed (M-32b)', async () => {
    const db = createSqliteD1();
    await seedCluster(db, 'live_cluster', 0.5, 2000);
    await db
      .prepare(
        `INSERT INTO clusters (id, project, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
         VALUES ('orphan_cluster', 'OrphanProto', '[]', '["quest"]', 'OrphanProto: quest', 'rule', 'ok', '[]', 9.9, 1, 3000, 3000, 1)`,
      )
      .run();

    const feed = await queryFeed(db, new Set());
    expect(feed.items.map(i => i.id)).toEqual(['live_cluster']);
  });
});

test('capped public provenance keeps older supported platforms without extra D1 reads', async () => {
  const { db, sqlite, queries } = createTestD1();
  const cluster = 'mixed-provenance';
  const addPost = async (
    platform: string, handle: string, id: string, url: string, postedAt: number, enabled = 1,
  ) => {
    await db.prepare(
      `INSERT OR IGNORE INTO sources (id, platform, handle, lang, trust, enabled)
       VALUES (?1, ?2, ?3, 'en', 0.8, ?4)`,
    ).bind(`${platform}:${handle}`, platform, handle, enabled).run();
    await db.prepare(
      `INSERT INTO posts (id, source_id, post_url, posted_at, text, urls, cluster_id, created_at)
       VALUES (?1, ?2, ?3, ?4, 'Testnet quest live', '[]', ?5, ?4)`,
    ).bind(id, `${platform}:${handle}`, url, postedAt, cluster).run();
  };

  try {
    await seedCluster(db, cluster, 0.8, 2_000);
    for (let i = 1; i <= 12; i++) {
      await addPost('telegram', `alpha${i}`, `tg-${i}`, `https://t.me/alpha${i}/42`, 2_000 - i);
    }
    const start = queries.length;
    const [allTelegram] = (await queryFeed(db, new Set())).items;
    const dbCalls = queries.length - start;
    expect(allTelegram.sources).toHaveLength(10);
    expect(hasFeedSourcePlatform(allTelegram.sources, 'x')).toBe(false);

    // Newest two posts from this X handle are not usable source URLs.
    await addPost('x', 'old_handle', 'malformed-x', 'javascript:alert(1)', 1_510);
    await addPost('x', 'old_handle', 'credentialed-x', 'https://user:pass@x.com/old_handle/status/8', 1_505);
    await addPost('x', 'old_handle', 'valid-x', 'https://x.com/old_handle/status/7', 1_500);
    await addPost('x', 'old_handle', 'older-x', 'https://x.com/old_handle/status/6', 1_490);
    await addPost('feed', 'rss_source', 'older-feed', 'https://rss.example/post', 1_480);
    await addPost('sheet', 'disabled_sheet', 'disabled', 'https://docs.google.com/spreadsheets/d/old', 1_470, 0);
    await addPost('surf', 'invalid_surf', 'invalid', 'not a link', 1_460);

    const before = queries.length;
    const [item] = (await queryFeed(db, new Set())).items;
    expect(queries.length - before).toBe(dbCalls);
    expect(item.sourceCount).toBe(16);
    expect(item.score).toBe(allTelegram.score);
    expect(item.lastSeen).toBe(allTelegram.lastSeen);
    expect(item.sources).toHaveLength(10);
    expect(item.sources.slice(0, 8)).toEqual(allTelegram.sources.slice(0, 8));
    expect(item.sources.slice(-2)).toEqual([
      { platform: 'x', handle: 'old_handle', postUrl: 'https://x.com/old_handle/status/7', postedAt: 1_500 },
      { platform: 'feed', handle: 'rss_source', postUrl: 'https://rss.example/post', postedAt: 1_480 },
    ]);
    expect(hasFeedSourcePlatform(item.sources, 'x')).toBe(true);
    expect(hasFeedSourcePlatform(item.sources, 'feed')).toBe(true);
    expect(hasFeedSourcePlatform(item.sources, 'telegram')).toBe(true);
    expect(hasFeedSourcePlatform(item.sources, 'sheet')).toBe(false);
    expect(hasFeedSourcePlatform(item.sources, 'surf')).toBe(false);
    expect((await queryFeed(db, new Set())).items[0].sources).toEqual(item.sources);
  } finally {
    sqlite.close();
  }
});

import { describe, expect, test } from 'bun:test';
import { countPublishers, publisherOf, publisherSql } from '../../shared/publishers';
import { ingestPostIntoCluster } from '../src/normalize/cluster';
import { parseDropPost } from '../src/normalize/parse';
import { computeScore, decayClusterScores, refreshClusterEvidence } from '../src/normalize/score';
import { SEED_SOURCES, syncSources, validateSources } from '../src/sources/registry';
import { createTestD1 } from './helpers';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const HOUR = 3_600_000;
const score = (trustMax: number, sourceCount: number, over: Partial<Parameters<typeof computeScore>[0]> = {}) =>
  computeScore({ trustMax, sourceCount, lastSeen: NOW, nowMs: NOW, riskLevel: 'ok', ...over });

describe('computeScore', () => {
  test('stays between 0 and 1 for every input', () => {
    for (const trust of [0, 0.5, 0.9, 1, 3])
      for (const count of [0, 1, 9, 500])
        for (const surfTier of [null, 'S'] as const) {
          const value = score(trust, count, { surfTier });
          expect(value).toBeGreaterThan(0);
          expect(value).toBeLessThanOrEqual(1);
        }
  });

  test('a lone source scores its own trust, and each input only moves the score its own way', () => {
    expect(score(0.6, 1)).toBe(0.6);
    expect(score(0.6, 2)).toBeGreaterThan(score(0.6, 1));
    expect(score(0.7, 2)).toBeGreaterThan(score(0.6, 2));
    expect(score(0.6, 2, { surfTier: 'S' })).toBeGreaterThan(score(0.6, 2, { surfTier: 'B' }));
    expect(score(0.6, 2, { lastSeen: NOW - 48 * HOUR })).toBeCloseTo(score(0.6, 2) / Math.E, 3);
  });

  test('a few weak reposts do not outrank a strong first-hand source', () => {
    expect(score(0.9, 1)).toBeGreaterThan(score(0.55, 4));
  });
});

describe('publishers', () => {
  test('one owner on two platforms is one publisher', () => {
    expect(countPublishers(['x:airdrops_io', 'telegram:airdrops_io', 'feed:airdrops_io_rss'])).toBe(1);
    expect(countPublishers(['x:AlphaInsiders', 'telegram:Alpha_Insiders', 'x:base'])).toBe(2);
  });

  test('the SQL form agrees for every registered source', async () => {
    const db = createTestD1().db;
    await syncSources(db);
    const rows = await db.prepare(`SELECT id, ${publisherSql('id')} AS publisher FROM sources`).all<{ id: string; publisher: string }>();
    expect(rows.results?.length).toBe(SEED_SOURCES.length);
    for (const row of rows.results ?? []) expect(row.publisher).toBe(publisherOf(row.id));
  });

  test('a repost by the same owner is not a second confirmation; another owner is', async () => {
    const db = createTestD1().db;
    await syncSources(db);
    const known = new Map([['novaprotocol.xyz', 'Nova Protocol']]);
    const post = (sourceId: string, n: number) =>
      ingestPostIntoCluster(
        db,
        {
          postId: `${sourceId}:${n}`, sourceId, sourceTrust: 0.8, postUrl: `https://t.me/c/${n}`, postedAt: NOW - HOUR,
          text: 'Nova Protocol testnet live https://novaprotocol.xyz',
        },
        { knownDomains: known }, { byDomain: new Map(), byTicker: new Map() }, known, new Set<string>(), NOW,
      );
    const count = async (id: string) =>
      (await db.prepare('SELECT source_count FROM clusters WHERE id = ?1').bind(id).first<{ source_count: number }>())?.source_count;
    const { clusterId } = await post('telegram:airdrops_io', 1);
    await post('x:airdrops_io', 2);
    expect(await count(clusterId)).toBe(1);
    await post('x:base', 3);
    expect(await count(clusterId)).toBe(2);
  });
});

test('the evidence refresh drops credit for a lowered trust and for posts that are gone', async () => {
  const db = createTestD1().db;
  const config = (trust: number) =>
    validateSources([
      { platform: 'telegram', handle: 'chan_one', trust, enabled: true },
      { platform: 'telegram', handle: 'chan_two', trust: 0.7, enabled: true },
    ]);
  await syncSources(db, config(0.9));
  const add = async (id: string, sources: string[]) => {
    await db
      .prepare(
        `INSERT INTO clusters (id, project, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, trust_max)
         VALUES (?1, 'Nova', '[]', '[]', 's', 'rule', 'ok', '[]', 0.9, 1, ?2, ?2, 0.9)`,
      )
      .bind(id, NOW)
      .run();
    for (const s of sources)
      await db
        .prepare(`INSERT INTO posts (id, source_id, post_url, posted_at, text, urls, cluster_id, created_at) VALUES (?1, ?2, 'https://t.me/a/1', ?3, 't', '[]', ?4, ?3)`)
        .bind(`${id}:${s}`, s, NOW, id)
        .run();
  };
  await add('only', ['telegram:chan_one']);
  await add('both', ['telegram:chan_one', 'telegram:chan_two']);

  const rescore = async () => {
    await refreshClusterEvidence(db);
    await decayClusterScores(db, NOW);
  };
  const rows = async () => (await db.prepare('SELECT id, source_count, trust_max, score FROM clusters ORDER BY id').all()).results;

  await syncSources(db, config(0.6));
  await rescore();
  expect(await rows()).toEqual([
    { id: 'both', source_count: 2, trust_max: 0.7, score: 0.85 },
    { id: 'only', source_count: 1, trust_max: 0.6, score: 0.6 },
  ]);

  await db.prepare(`DELETE FROM posts WHERE id = 'both:telegram:chan_two'`).run();
  await rescore();
  expect((await rows())?.[0]).toEqual({ id: 'both', source_count: 1, trust_max: 0.6, score: 0.6 });
});

test('reads the dotted dates campaign bots write', () => {
  const deadline = (when: string) =>
    parseDropPost(`Join the Morfi on TaskON\nDuration: Live now until ${when}\nRewards: 200USDT`, [], { knownDomains: new Map() }).deadline;
  expect(deadline('Jan.17.2027')).toBe('Jan 17, 2027');
  expect(deadline('Dec.31')).toBe('Dec 31');
});

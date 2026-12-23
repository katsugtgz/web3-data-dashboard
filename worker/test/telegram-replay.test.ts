import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createTestD1 } from './helpers';
import { parseDropPost } from '../src/normalize/parse';
import { ingestPostIntoCluster, buildSurfIndex, queryFeed } from '../src/normalize/cluster';
import { classifyDropRelevance } from '../src/normalize/text';
import { runIfDue } from '../src/lib/cronGate';
import {
  replayTelegramPosts,
  TELEGRAM_REPLAY_INTERVAL_MS,
  TELEGRAM_REPLAY_KEY,
} from '../src/sources/telegramReplay';
import { parseTelegramHtml } from '../src/sources/telegram';

const NOW = Date.parse('2026-12-24T01:00:00Z');
const page = async (handle: string, msg: number) =>
  readFileSync(new URL(`./fixtures/telegram-replay/${handle}-${msg}.html`, import.meta.url), 'utf8');

const RALLY_CARD = 'legacy-rally';
const LIGHTER_CARD = 'legacy-lighter';

async function seed() {
  const ctx = createTestD1();
  const { sqlite, db } = ctx;
  for (const handle of ['infomindao', 'airdropfind']) {
    sqlite.query(`INSERT INTO sources (id, platform, handle, lang, trust) VALUES (?, 'telegram', ?, 'id', 0.6)`)
      .run(`telegram:${handle}`, handle);
  }
  sqlite.query(`INSERT INTO known_domains (domain, project, origin) VALUES ('arkada.gg', 'Lighter', 'surf')`).run();
  const card = (id: string, project: string, domain: string) =>
    sqlite.query(
      `INSERT INTO clusters (id, project, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
       VALUES (?, ?, ?, '[]', '["quest"]', ?, 'rule', 'ok', '[]', 0.5, 2, ?, ?, 1)`,
    ).run(id, project, domain, `${project} campaign`, NOW - 86_400_000, NOW - 3_600_000);
  card(RALLY_CARD, 'Rally', 'rally.fun');
  card(LIGHTER_CARD, 'Lighter', 'arkada.gg');
  const post = (handle: string, msg: number, cluster: string) =>
    sqlite.query(
      `INSERT INTO posts (id, source_id, post_url, posted_at, text, urls, cluster_id, created_at) VALUES (?, ?, ?, ?, 'x', '[]', ?, ?)`,
    ).run(`telegram:${handle}:${msg}`, `telegram:${handle}`, `https://t.me/${handle}/${msg}`, NOW - 86_400_000, cluster, NOW);
  post('infomindao', 42472, RALLY_CARD);
  post('infomindao', 42475, RALLY_CARD);
  post('airdropfind', 130869, RALLY_CARD);
  post('infomindao', 42480, LIGHTER_CARD);
  post('airdropfind', 130867, LIGHTER_CARD);
  return { sqlite, db };
}

const projectOf = (sqlite: Awaited<ReturnType<typeof seed>>['sqlite'], post: string) =>
  (sqlite.query(
    'SELECT c.id, c.project FROM posts p JOIN clusters c ON c.id = p.cluster_id WHERE p.id = ?',
  ).get(`telegram:${post}`) as { id: string; project: string } | null);

describe('participation calls without airdrop vocabulary', () => {
  test('accepts the reviewed contest, tournament, mission, ambassador and staker-vote posts', async () => {
    const posts = [
      ...(await parseTelegramHtml(await page('infomindao', 42447), 'infomindao', NOW)),
      ...(await parseTelegramHtml(await page('infomindao', 42485), 'infomindao', NOW)),
    ];
    for (const id of [42447, 42481, 42483, 42485, 42491]) {
      const post = posts.find(p => p.msgNum === id)!;
      expect({ id, drop: parseDropPost(post.text, post.urls).isRelevantDrop }).toEqual({ id, drop: true });
    }
  });

  test.each([
    ['listing news', 'DAWN on CoinBase. The Solana network contract address for Dawn (DAWN)', ['https://x.com/CoinbaseAssets/status/1'], undefined],
    ['funding news', 'Variational | Circle Commits 300M - Omni moves to Arc and becomes its flagship venue', ['https://x.com/variational_io/status/1'], undefined],
    ['bare Discord link', 'Blink Trade Discord is Live Join here', ['https://discord.com/invite/abc'], undefined],
    ['contest results without entry', 'Our design competition is over. Thanks to everyone.', ['https://example-project.org/'], 'example-project.org'],
    ['contest with no destination', 'Join the tournament tonight, it will be fun for all of the community members', [], undefined],
    ['ambassador banter', 'Our ambassador program changed how people join the ecosystem', ['https://x.com/a/status/1'], undefined],
    ['space mission', 'NASA says the lunar mission is live on television', ['https://x.com/a/status/1'], undefined],
    ['staker vote without a proposal', 'JUP stakers may vote again next year', ['https://x.com/a/status/1'], undefined],
  ] as const)('still rejects %s', (_name, text, urls, projectDomain) => {
    expect(classifyDropRelevance({ text, urls: [...urls], projectDomain, taskTypes: ['other'] }).isDrop).toBe(false);
  });

  test('gambling still wins over contest wording', () => {
    expect(
      classifyDropRelevance({
        text: 'Join our online casino poker tournament and register now',
        urls: ['https://example-project.org/'],
        projectDomain: 'example-project.org',
        taskTypes: ['other'],
      }),
    ).toEqual({ isDrop: false, reason: 'gambling-or-betting' });
  });
});

describe('one-time Telegram replay', () => {
  test('ingests missed posts and moves mislabelled ones to the right project', async () => {
    const { sqlite, db } = await seed();
    const results = await replayTelegramPosts(db, NOW, async () => null, page);
    expect(results).toHaveLength(9);

    expect(projectOf(sqlite, 'infomindao:42481')?.project).toBe('Polkadot');
    expect(projectOf(sqlite, 'infomindao:42483')?.project).toBe('Clash of Coins');
    expect(projectOf(sqlite, 'infomindao:42491')?.project).toBe('ZenO');
    expect(projectOf(sqlite, 'infomindao:42447')?.project).toBe('Lebrel');
    expect(projectOf(sqlite, 'infomindao:42485')).not.toBeNull();

    const x1 = projectOf(sqlite, 'infomindao:42480');
    expect(x1?.project).toBe('X1 EcoChain');
    expect(projectOf(sqlite, 'airdropfind:130867')).toEqual(x1);
    expect(sqlite.query('SELECT 1 FROM clusters WHERE id = ?').get(LIGHTER_CARD)).toBeNull();

    const gen = projectOf(sqlite, 'infomindao:42475');
    expect(gen?.project).toBe('GenLayer');
    expect(projectOf(sqlite, 'airdropfind:130869')).toEqual(gen);
    expect(projectOf(sqlite, 'infomindao:42472')?.id).toBe(RALLY_CARD);

    const feed = await queryFeed(db, new Set<string>(), { limit: 50, sort: 'new' });
    const names = feed.items.map(i => i.project);
    for (const name of ['Polkadot', 'Clash of Coins', 'ZenO', 'Lebrel', 'X1 EcoChain', 'GenLayer', 'Rally']) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain('Lighter');
  });

  test('is idempotent and leaves poll cursors alone', async () => {
    const { sqlite, db } = await seed();
    sqlite.query(`UPDATE sources SET last_seen_id = '42499' WHERE handle = 'infomindao'`).run();
    await replayTelegramPosts(db, NOW, async () => null, page);
    const snapshot = () => sqlite.query('SELECT id, cluster_id FROM posts ORDER BY id').all();
    const before = snapshot();
    await replayTelegramPosts(db, NOW, async () => null, page);
    expect(snapshot()).toEqual(before);
    expect(sqlite.query(`SELECT last_seen_id FROM sources WHERE handle = 'infomindao'`).get()).toEqual({ last_seen_id: '42499' });
  });

  test('a failed page writes nothing and the gate retries, then never repeats', async () => {
    const { sqlite, db } = await seed();
    let calls = 0;
    const run = (now: number, fetcher: typeof page) =>
      runIfDue(db, TELEGRAM_REPLAY_KEY, TELEGRAM_REPLAY_INTERVAL_MS, now, async () => {
        calls++;
        await replayTelegramPosts(db, now, async () => null, fetcher);
      });
    const down = async (handle: string, msg: number) => {
      if (handle === 'airdropfind') throw new Error('HTTP 429');
      return page(handle, msg);
    };
    await expect(run(NOW, down)).rejects.toThrow('HTTP 429');
    expect(sqlite.query('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 5 });
    expect(await run(NOW + 120_000, page)).toBe(true);
    expect(await run(NOW + 30 * 86_400_000, page)).toBe(false);
    expect(calls).toBe(2);
  });
});

test('Arkada is a quest host, never a project identity', async () => {
  const { db } = createTestD1();
  const parsed = parseDropPost(
    'Arkada Quest - X1 EcoChain: Join the Last Epoch! Complete it before the snapshot',
    ['https://app.arkada.gg/en/campaign/x1ecochain-last-epoch'],
    { knownDomains: new Map([['arkada.gg', 'Lighter']]) },
  );
  expect(parsed.projectDomain).toBeUndefined();
  expect(parsed.project).toBe('X1 EcoChain');
  const res = await ingestPostIntoCluster(
    db,
    { postId: 'telegram:a:1', sourceId: 'telegram:a', sourceTrust: 0.6, postUrl: 'https://t.me/a/1', postedAt: NOW, text: 'x' },
    {}, buildSurfIndex(null), new Map(), undefined, NOW, parsed,
  );
  expect(res.isNewCluster).toBe(true);
});

import { expect, test } from 'bun:test';
import { collectLiveTelegramPosts } from '../../scripts/snapshot.mts';
import { isPublicDropNoise } from '../../shared/dropNoise';
import type { FeedItem } from '../../shared/types';
import { parseTelegramHtml, pollTelegramBatch } from '../src/sources/telegram';
import { createTestD1 } from './helpers';

const CHANNEL = 'infomindao';
const NOW = Date.parse('2026-11-30T06:00:00Z');
const RECAP = 'https://t.me/infomindao/42169';
const fixture = () => Bun.file(new URL('./fixtures/wingfo-recap-42169.html', import.meta.url)).text();

test('actual Wingfo recap indexes 16 project posts, never indexes categories or insight links', async () => {
  const posts = await parseTelegramHtml(await fixture(), CHANNEL, NOW);
  const recap = posts.find(p => p.postUrl === RECAP)!;
  expect(recap.urls).toHaveLength(23);
  expect(recap.recap?.children.map(c => [c.msgId, c.label, c.section])).toEqual([
    ['42167', 'CYBER THRONE', 'update'], ['42166', 'POLYESTER', 'update'], ['42164', 'ODDI', 'update'],
    ['42155', 'VOICE', 'update'], ['42150', 'SPIKE', 'update'], ['42149', 'SPACERZ', 'update'],
    ['42145', 'STARTALE', 'update'], ['42141', 'RALLY', 'update'], ['42137', 'SYNDICATE', 'update'],
    ['42134', 'LOAF', 'update'], ['42133', 'ASCENDANTS', 'update'], ['42126', 'RETIUM', 'update'],
    ['42125', 'SWEEP', 'update'], ['42168', 'KACHI', 'new'], ['42159', 'TRAC NETWORK', 'new'],
    ['42158', 'NESI', 'new'],
  ]);
  expect(posts.filter(p => recap.recap!.children.some(c => c.msgId === p.msgId))).toHaveLength(8);
});

test('poll uses one preview and native child IDs, supports a warm cursor, and never creates a recap item', async () => {
  const { db, sqlite, queries } = createTestD1();
  const html = await fixture();
  let requests = 0;
  try {
    sqlite.run(
      "INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)",
      [`telegram:${CHANNEL}`, 'telegram', CHANNEL, 'en', 0.8, 1, '42167'],
    );
    const poll = (preview = html) => pollTelegramBatch(db, 1, NOW, undefined, async handle => {
      expect(handle).toBe(CHANNEL);
      requests++;
      return preview;
    });
    expect((await poll()).errors).toBe(0);
    const persisted = () => sqlite.query('SELECT id,post_url,posted_at FROM posts ORDER BY id').all() as {
      id: string; post_url: string; posted_at: number;
    }[];
    const posts = persisted();
    expect(posts.map(p => p.id)).toEqual(['42150', '42166', '42167', '42168'].map(id => 'telegram:infomindao:' + id));
    expect(posts.every(p => p.post_url === `https://t.me/infomindao/${p.id.split(':').at(-1)}`)).toBe(true);
    expect(posts.every(p => p.posted_at < Date.parse('2026-11-29T17:01:16Z'))).toBe(true);
    // A subsequent, genuinely new recap may link exactly the same originals.
    const beforeRetry = queries.length;
    const retry = await poll(html.replace('data-post="infomindao/42169"', 'data-post="infomindao/42170"'));
    expect(retry.errors).toBe(0);
    expect(retry.insertedPosts).toBe(0);
    expect(queries.slice(beforeRetry).some(q => /(?:insert into|update)\s+posts\b/i.test(q))).toBe(false);
    expect(requests).toBe(2); // one normal channel preview per poll; no link fetches
    expect(persisted()).toEqual(posts);
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '42170' });
  } finally { sqlite.close(); }
});

test('mismatched recap labels cannot replay an unrelated known-good old post; normal new sources are independent', async () => {
  const { db, sqlite } = createTestD1();
  try {
    sqlite.run(
      "INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)",
      [`telegram:${CHANNEL}`, 'telegram', CHANNEL, 'en', 0.8, 1, '42167'],
    );
    const html = (await fixture())
      .replace('>CYBER THRONE</a>', '>DIFFERENT PROJECT</a>')
      .replace('>KACHI</a>', '>UNRELATED PROJECT</a>');
    expect((await pollTelegramBatch(db, 1, NOW, undefined, async () => html)).errors).toBe(0);
    expect(sqlite.query('SELECT id FROM posts ORDER BY id').all()).toEqual(
      ['42150', '42166', '42168'].map(id => ({ id: 'telegram:infomindao:' + id })),
    );
  } finally { sqlite.close(); }
});

test('Pages Telegram fallback and public sanitization keep the original projects, not old parent artifacts', async () => {
  const html = await fixture();
  const collection = await collectLiveTelegramPosts([{ handle: CHANNEL }], NOW, async () => html);
  const posts = collection.channelPosts.get(CHANNEL)!.posts;
  expect(posts.map(p => p.postUrl)).not.toContain(RECAP);
  expect(posts.map(p => p.postUrl)).toContain('https://t.me/infomindao/42168');
  const oldParent = { project: 'RESEARCH', summary: 'AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON LIST AIRDROP', sources: [{ platform: 'telegram', postUrl: RECAP }] } as FeedItem;
  expect(isPublicDropNoise(oldParent)).toBe(true);
  const rewrittenSummary = { ...oldParent, summary: 'A collection of project updates and activities.' };
  expect(isPublicDropNoise(rewrittenSummary)).toBe(true);
  expect(isPublicDropNoise({
    ...rewrittenSummary,
    sources: [...rewrittenSummary.sources, {
      ...oldParent.sources[0],
      postUrl: 'https://t.me/infomindao/42168',
    }],
  })).toBe(false);
  expect(isPublicDropNoise({
    ...oldParent, project: 'Research DAO', summary: 'Research DAO testnet faucet is open',
    sources: [{ ...oldParent.sources[0], postUrl: 'https://t.me/other_channel/42169' }],
  })).toBe(false);
});

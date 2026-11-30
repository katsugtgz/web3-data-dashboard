import { expect, test } from 'bun:test';
import { previewWingfoRecaps } from '../../scripts/preview-wingfo.mts';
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

test('a new recap never re-ingests older native posts, including bursts of qualifying originals', async () => {
  const { db, sqlite, queries } = createTestD1();
  const oldIds = Array.from({length: 16}, (_, i) => 42140 + i);
  const widget = (id: number, body: string, hour: string) =>
    `<div class="tgme_widget_message" data-post="infomindao/${id}"><div class="tgme_widget_message_text">${body}</div><a class="tgme_widget_message_date"><time datetime="2026-11-29T${hour}:00Z"></time></a></div>`;
  const original = (id: number) => widget(id, `New Waitlist: PROJ${id}<br/>Join the waitlist: <a href="https://proj${id}.xyz/waitlist">Apply</a>`, '08:00');
  const recap = (id: number) => widget(id, 'AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON<br/>SUMMARY AIRDROP<br/>[NEW]<br/>' +
    oldIds.map(n => `- <a href="https://t.me/infomindao/${n}">PROJ${n}</a>`).join('<br/>'), '17:00');
  let requests = 0;
  try {
    sqlite.run("INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)",
      [`telegram:${CHANNEL}`, 'telegram', CHANNEL, 'en', .8, 1, '42167']);
    const poll = (html: string) => pollTelegramBatch(db, 1, NOW, undefined, async () => { requests++; return html; });
    const html = oldIds.map(original).join('');
    const result = await poll(html + original(42168) + recap(42169));
    expect(result.errors).toBe(0);
    expect(result.ingestedResults.map(i => i.parsed.project)).toEqual(['Proj42168']);
    expect(sqlite.query('SELECT id FROM posts').all()).toEqual([{id: 'telegram:infomindao:42168'}]);
    const start = queries.length;
    const repeat = await poll(html + recap(42170));
    expect(repeat.insertedPosts).toBe(0);
    expect(queries.some(sql => /SELECT id FROM posts WHERE id IN/i.test(sql))).toBe(false);
    expect(queries.slice(start).filter(sql => /(?:insert|update|delete).*posts\b/i.test(sql))).toEqual([]);
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({last_seen_id: '42170'});
    expect(queries.slice(start)).toHaveLength(2); // source selection and cursor/health update only
    expect(requests).toBe(2);
  } finally { sqlite.close(); }
});

test('offline preview distinguishes four candidates, unavailable rows, and mismatched labels', async () => {
  const html = await fixture();
  const [recap] = await previewWingfoRecaps(html, NOW);
  expect(recap.children.filter(c => c.status === 'missing_from_capture')).toHaveLength(8);
  expect(recap.children.filter(c => c.status === 'candidate').map(c => c.msgId)).toEqual(['42167','42166','42150','42168']);
  expect(recap.children.filter(c => c.status === 'not_supported')).toHaveLength(4);
  const [edited] = await previewWingfoRecaps(html.replace('>CYBER THRONE</a>', '>DIFFERENT PROJECT</a>'), NOW);
  expect(edited.children.find(c => c.msgId === '42167')?.status).toBe('not_supported');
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

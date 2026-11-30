import { expect, test } from 'bun:test';
import replay from './fixtures/kor-chatter.json';
import { parseDropPost } from '../src/normalize/parse';
import { isPublicDropNoise } from '../../shared/dropNoise';
import worker from '../src/index';
import { pollTelegramBatch } from '../src/sources/telegram';
import { createTestD1 } from './helpers';
import type { FeedItem, FeedResponse } from '../../shared/types';

const [kor, chatter] = replay;
const parse = (p: typeof kor) => parseDropPost(p.text, p.urls, { postUrl: p.postUrl, sourceLang: p.lang });

test('captured Chinese KOR Launchpool is a branded capital-required staking opportunity', () => {
  const parsed = parse(kor);
  expect(parsed).toMatchObject({
    project: 'KOR Protocol', projectDomain: 'korprotocol.io', ticker: 'KOR',
    chains: [], taskTypes: ['stake'], cost: 'Staking required (capital needed)', deadline: '2026-12-04T14:00:00Z',
    isRelevantDrop: true,
  });
  expect(parsed.summary).toContain('Gate Launchpool');
  expect(parsed.summary).toContain('Staking required');
  expect(parsed.urls).toEqual(['https://www.gate.com/help/annlist/others/102569']);
  const boilerplate = parse({ ...kor, text: kor.text + '\nChannel updates: Ethereum, Solana, and Arbitrum.' });
  expect(boilerplate.chains).toEqual([]);
  const edited = parse({ ...kor, text: 'Polymarket casino | ' + kor.text });
  expect(edited.isRelevantDrop).toBe(false);
  const repost = parse({ ...kor, postUrl: 'https://t.me/other_channel/114' });
  expect(repost).toMatchObject({ project: 'KOR Protocol', isRelevantDrop: true });
  expect(repost.urls).not.toContain('https://www.gate.com/help/annlist/others/102569');
  expect(repost.cost).toBeUndefined();
});

test('Indonesian chat is rejected at ingest and when serving old stored feed data', () => {
  expect(parse(chatter).isRelevantDrop).toBe(false);
  expect(parse({ ...chatter, text: 'Siapa mau ngerjain airdrop lagi?' }).isRelevantDrop).toBe(false);
  const old = { project:'Web3 Project', summary:chatter.text, links: [], sources: [] } as unknown as FeedItem;
  expect(isPublicDropNoise(old)).toBe(true);
  expect(isPublicDropNoise({ ...old, summary: 'Web3 Project: other', sources: [{
    platform: 'telegram', postUrl:chatter.postUrl, handle:'airdropalphs', postedAt:1,
  }] })).toBe(true);
  expect(parseDropPost('Cara garap airdrop Galxe: daftar dan klaim di halaman resmi', ['https://example.xyz/claim'], {sourceLang:'id'}).isRelevantDrop).toBe(true);
});


test('fresh KOR ingestion feeds both public sorts and a persisted chatter row stays hidden', async () => {
  const { db, sqlite } = createTestD1();
  const now = Date.parse('2026-11-30T12:00:00Z');
  try {
    for (const [handle, lang] of [['knto_alpha', 'zh'], ['airdropalphs', 'id']]) {
      await db.prepare('INSERT INTO sources (id,platform,handle,lang,trust,enabled) VALUES (?1, ?2, ?3, ?4, 0.8, 1)')
        .bind('telegram:' + handle, 'telegram', handle, lang).run();
    }
    const html = `<div class="tgme_widget_message" data-post="knto_alpha/114">
      <div class="tgme_widget_message_text">${kor.text.replaceAll('\n', '<br/>')}</div>
      <a class="tgme_widget_message_date"><time datetime="2026-11-29T14:34:57Z">post</time></a></div>`;
    const polled = await pollTelegramBatch(db, 1, now, undefined, async () => html);
    expect(polled.errors).toBe(0);
    expect(polled.ingestedResults.map(r => r.parsed.project)).toEqual(['KOR Protocol']);
    // Simulate the already-stored historical row that keeps the raw positive verdict.
    await db.prepare(`INSERT INTO clusters (id, project, chains, task_types, summary, summary_source, risk_level,
        risk_reasons, score, source_count, first_seen, last_seen, is_drop)
      VALUES ('stale-chatter','Web3 Project','[]','["other"]','Web3 Project: other','rule','ok','[]',100,1,?1,?1,1)`).bind(now).run();
    await db.prepare(`INSERT INTO posts (id,source_id,cluster_id,post_url,posted_at,text,urls,created_at)
      VALUES ('telegram:airdropalphs:2768','telegram:airdropalphs','stale-chatter',?1,?2,?3,'[]',?2)`)
      .bind(chatter.postUrl, now, chatter.text).run();
    for (const path of ['/feed.json', '/feed.json?sort=new']) {
      const response = await worker.fetch(new Request('https://radar.test' + path), { DB: db }, {
        waitUntil() {},
      } as unknown as ExecutionContext);
      const feed = (await response.json()) as FeedResponse;
      expect(feed.items.map(i => i.project)).toEqual(['KOR Protocol']);
      expect(feed.items[0]).toMatchObject({ chains: [], taskTypes: ['stake'], cost: 'Staking required (capital needed)', rewardPool: '36,000,000 KOR' });
      expect(feed.items[0].sources[0].postUrl).toBe(kor.postUrl);
      expect(feed.items[0].links.map(l => l.url)).toEqual(['https://www.gate.com/help/annlist/others/102569']);
      expect(feed.items[0].summary).not.toMatch(/Knto|\bother\b/i);
    }
  } finally {
    sqlite.close();
  }
});

import { expect, test } from 'bun:test';
import { createTestD1 } from './helpers';
import { parseDropPost } from '../src/normalize/parse';
import { pollTelegramBatch } from '../src/sources/telegram';
import { SEED_SOURCES } from '../src/sources/registry';
import { countPublishers } from '../../shared/publishers';
import { queryFeed } from '../src/normalize/cluster';

const handle = 'airdrop_alert_dot_com';
const now = Date.parse('2027-01-02T16:00:00Z');
const orbinum = {
  id: '3791', iso: '2027-01-01T17:36:43Z', guide: 'https://airdropalert.com/airdrops/orbinum-network-testnet/',
  // Synthetic minimal paraphrase of the verified public announcement; title/guide preserve actual identity.
  text: '🚨 ORBINUM AIRDROP ALERT 📣<br>Privacy blockchain for confidential on-chain transactions.<br>Season 1 allocates up to 20M ORB.<br>➜ Complete free testnet quests.<br>➜ Earn ORB Credits with quizzes and streaks.',
};
const real = {
  id: '3792', iso: '2027-01-01T18:47:05Z', guide: 'https://airdropalert.com/airdrops/real-finance-testnet/',
  // Primary testnet terms plus a separate promotional giveaway; only the former may supply metadata.
  text: '🚨 REAL FINANCE AIRDROP ALERT 📣<br>Season 0 offers up to $200K in testnet rewards, split between tokenized gold and $ASSET.<br>➜ Mint your free Genesis Passport.<br>➜ Complete daily, weekly and social quests.<br>🎁 Additional 500 $USDC giveaway until January 30.<br>💡Free to participate, no deposit required.',
};
const mixed = {
  id: '3790', iso: '2027-01-01T17:26:51Z', guide: 'https://airdropalert.com/airdrops/binance-campaigns/',
  text: '🚨 BINANCE AIRDROP ALERT 📣<br>January guide features 12 campaigns including stablecoin holding and Simple Earn.<br>Free $USDC rewards through Snowball Game.',
};
function parse(p: typeof real) {
  return parseDropPost(p.text.replaceAll('<br>', '\n'), p.guide ? [p.guide] : [], { sourceLang: 'en', postUrl: `https://t.me/${handle}/${p.id}`, postedAt: Date.parse(p.iso) });
}

test('publisher-specific mixed guide and generic no-guide messages do not become Free drop cards', () => {
  expect(parse(mixed).isRelevantDrop).toBe(false);
  expect(parse({ ...real, id: '3793', guide: '', text: 'Leaving a bad farm is free. Seven checks. Airdrop.' }).isRelevantDrop).toBe(false);
  const ambiguousStake = parse({ ...orbinum, id: '3800', text: orbinum.text + '<br>⚡ Stake $ORB to access resources.' });
  expect(ambiguousStake.isRelevantDrop).toBe(false);
  const freePassportOnly = parse({ ...real, text: real.text.replace('💡Free to participate, no deposit required.', '') });
  expect(freePassportOnly.isRelevantDrop).toBe(false);
  expect(parse({ ...orbinum, text: orbinum.text + '<br>Minimum stake is 100 ORB.' }).isRelevantDrop).toBe(false);
  expect(parse({ ...real, guide: 'https://airdropalert.com/airdrops/other-project-testnet/' }).isRelevantDrop).toBe(false);
  for (const extra of ['Free to participate; pay 10 USDC to claim.', 'Complete testnet quests, then buy 10 tokens.', 'Then lock 10 tokens.', 'Then burn 10 tokens.', 'Then bridge real tokens.', 'This campaign is not free to participate.', 'Free participation ended.', 'Then supply 10 USDC.']) {
    expect(parse({ ...orbinum, text: orbinum.text + '<br>' + extra }).isRelevantDrop).toBe(false);
  }
  expect(parse({ ...orbinum, text: orbinum.text.replace('ORBINUM', 'ART'), guide: 'https://airdropalert.com/airdrops/partial-testnet/' }).isRelevantDrop).toBe(false);
  expect(parseDropPost(real.text.replaceAll('<br>', '\n'), [real.guide, 'https://t.me/untrusted_fixture/42'], { postUrl: `https://t.me/${handle}/3792` }).isRelevantDrop).toBe(false);
  const untrusted = parseDropPost(real.text.replaceAll('<br>', '\n'), [real.guide, 'https://unverified-fixture.example/claim'], {
    postUrl: `https://t.me/${handle}/3792`,
  });
  expect(untrusted.isRelevantDrop).toBe(false);
  // Do not change parser eligibility or metadata rules for unrelated sources.
  expect(parseDropPost(mixed.text.replaceAll('<br>', '\n'), [mixed.guide], { postUrl: 'https://t.me/other_source/3790' }).isRelevantDrop).toBe(true);
});

test('verified single-guide free testnet qualification remains attributable; footer giveaway is not the testnet reward or deadline', () => {
  expect(parse(orbinum)).toMatchObject({ project: 'ORBINUM', isRelevantDrop: true, cost: 'Free' });
  for (const extra of ['Fee-free.', 'Participate without fees.', 'No fees.']) {
    expect(parse({ ...orbinum, text: orbinum.text + '<br>' + extra }).isRelevantDrop).toBe(true);
  }
  const r = parse(real);
  expect(r).toMatchObject({ project: 'REAL FINANCE', isRelevantDrop: true, cost: 'Free' });
  expect(r.rewardPool).toBeUndefined();
  expect(r.deadline).toBeUndefined();
  expect(r.summary).not.toContain('500 $USDC');
  const multiLine = parse({ ...real, text: real.text.replace('giveaway until January 30.', 'giveaway!<br>Ends January 30.<br>Complete 3 tasks for the giveaway.') });
  expect(multiLine).toMatchObject({ project: 'REAL FINANCE', isRelevantDrop: true, cost: 'Free' });
  expect(multiLine.deadline).toBeUndefined();
  expect(multiLine.summary).not.toContain('Complete 3 tasks');
  const endedPromotion = parse({ ...real, text: real.text.replace('Additional 500 $USDC giveaway until January 30.', 'Additional free giveaway ended.') });
  expect(endedPromotion).toMatchObject({ project: 'REAL FINANCE', isRelevantDrop: true, cost: 'Free' });
  expect(endedPromotion.summary).not.toContain('giveaway ended');
  expect(parse({ ...real, text: real.text + '<br>The testnet is not free to participate.' }).isRelevantDrop).toBe(false);
  expect(countPublishers(['telegram:' + handle, 'x:airdropalertcom', 'feed:airdropalert_calendar'])).toBe(1);
  expect(SEED_SOURCES.find(s => s.platform === 'telegram' && s.handle === handle)?.enabled).toBe(true);
});

test('verified guide-only headline does not inherit a mismatched ticker identity or enrichment', () => {
  const parsed = parseDropPost(real.text.replaceAll('<br>', '\n'), [real.guide], {
    postUrl: `https://t.me/${handle}/3792`,
    surfByTicker: new Map([['ASSET', { name: 'Unrelated Asset', ticker: 'ASSET', tier: 'S', cardRank: 1 }]]),
  });
  expect(parsed).toMatchObject({ project: 'REAL FINANCE', isRelevantDrop: true });
  expect(parsed.ticker).toBeUndefined();
});

test('normal Telegram poll keeps complete source text, publishes only two verified sample cards, and advances cursor normally', async () => {
  const { db, sqlite } = createTestD1();
  const cfg = SEED_SOURCES.find(s => s.platform === 'telegram' && s.handle === handle)!;
  expect(cfg.enabled).toBe(true);
  sqlite.query("INSERT INTO sources (id,platform,handle,lang,trust,enabled) VALUES(?, 'telegram', ?, 'en', ?, 1)").run('telegram:' + handle, handle, cfg.trust);
  const entries = [mixed, orbinum, real, { ...real, id: '3793', iso: '2027-01-02T14:59:42Z', guide: '', text: 'Leaving a bad farm is free. Airdrop.' }];
  const html = entries.map(p => `<div class="tgme_widget_message" data-post="${handle}/${p.id}"><div class="tgme_widget_message_text">${p.text}${p.guide ? '<br><a href="' + p.guide + '">Guide</a>' : ''}</div><a class="tgme_widget_message_date"><time datetime="${p.iso}">12:00</time></a></div>`).join('');
  let requests = 0;
  const result = await pollTelegramBatch(db, 1, now, null, async () => { requests++; return html; });
  expect(result).toMatchObject({ polled: 1, insertedPosts: 2, errors: 0 });
  expect(requests).toBe(1);
  const stored = sqlite.query('SELECT post_url,text FROM posts ORDER BY post_url').all() as {post_url:string;text:string}[];
  expect(stored.map(p => p.post_url)).toEqual([`https://t.me/${handle}/3791`, `https://t.me/${handle}/3792`]);
  expect(stored[1].text).toContain('500 $USDC giveaway'); // audit retains original source context
  expect(sqlite.query("SELECT last_seen_id FROM sources WHERE platform='telegram'").get()).toEqual({ last_seen_id:'3793' });
  const cards = (await queryFeed(db, new Set(), { since: now - 86400000 })).items;
  expect(cards.map(c => c.project.toUpperCase()).sort()).toEqual(['ORBINUM','REAL FINANCE']);
  expect(cards.every(c => c.sourceCount === 1)).toBe(true);
  const realCard = cards.find(c => c.project.toUpperCase() === 'REAL FINANCE')!;
  expect(realCard.rewardPool).toBeUndefined();
  expect(realCard.deadline).toBeUndefined();
  sqlite.close();
});

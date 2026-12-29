import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TYPE_MAP, TYPES } from '../../shared/constants';
import { findGamblingAirdropViolations, isGamblingPost, isGamblingPostDigestAware } from '../../shared/gamblingFilter';
import type { AirdropFeed, Card, FeedResponse } from '../../shared/types';
import { checkNoGamblingInDir } from '../../scripts/check-no-gambling.mts';
import worker from '../src/index';
import { upsertSnapshot } from '../src/lib/db';
import { queryFeed } from '../src/normalize/cluster';
import { parseDropPost } from '../src/normalize/parse';
import { classifyDropRelevance } from '../src/normalize/text';
import { extractDefiLlamaTokenlessAirdrops, mergeCuratedAirdropFeeds } from '../src/sources/curated';
import {
  parseAirdropAlertEvents,
  parseGalxeCampaignsToAirdropFeed,
  parseMerklOpportunities,
  parsePendlePoints,
  parseWpCalendarToAirdropFeed,
} from '../src/sources/feeds';
import { parseArndxtSheet } from '../src/sources/sheets';
import { createTestD1 } from './helpers';

const NOW = Date.parse('2026-11-24T12:00:00Z');
const EXEC_CTX = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

function makeCard(overrides: Partial<Card> & { n: string }): Card {
  return {
    r: 1,
    t: null,
    g: 'A',
    b: ['live'],
    x: null,
    img: '',
    f: '$10M',
    raiseNum: 10_000_000,
    tk: '1/1',
    h: 100,
    u: 'today',
    fit: ['zero'],
    best: { n: 'Complete testnet', ty: 'testnet', c: 'Free', m: '5 min' },
    costNum: 0,
    taskTypes: ['testnet'],
    tasks: [{ title: 'Complete testnet', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: 5, url: 'https://clean.xyz/' }],
    sc: 75,
    sub: [8, 8, null],
    url: 'https://clean.xyz/',
    ...overrides,
  };
}

describe('gambling / betting / casino end-to-end hard filters', () => {
  test('UI constants do not expose Betting airdrop type filter', () => {
    expect(TYPES).not.toContain('Betting');
    expect(Object.hasOwn(TYPE_MAP, 'Betting')).toBe(false);
  });

  test('DefiLlama, arndxt, curated merge, AirdropAlert, Galxe, Pendle, and Merkl strip all gambling/casino/betting entries', () => {
    // 1. DefiLlama tokenless extraction
    const llama = extractDefiLlamaTokenlessAirdrops(
      [
        { name: 'CleanDex', slug: 'cleandex', symbol: '-', category: 'Dexes', chains: ['Base'], tvl: 50_000_000, url: 'https://cleandex.xyz' },
        { name: 'CasinoFi', slug: 'casinofi', symbol: '-', category: 'Gambling', chains: ['Base'], tvl: 80_000_000, url: 'https://casinofi.xyz' },
        { name: 'Polymarket', slug: 'polymarket', symbol: '-', category: 'Prediction Market', chains: ['Polygon'], tvl: 300_000_000, url: 'https://polymarket.com' },
        { name: 'LottoPool', slug: 'lottopool', symbol: '-', category: 'Lottery', chains: ['Arbitrum'], tvl: 25_000_000, url: 'https://lottopool.xyz' },
        { name: 'DisguisedBet', slug: 'disguised', symbol: '-', category: 'DeFi', chains: ['Solana'], tvl: 40_000_000, url: 'https://disguised.bet', description: 'On-chain sportsbook and casino' },
      ],
      NOW,
    );
    expect(llama.cards.map(c => c.n)).toEqual(['CleanDex']);

    // 2. arndxt sheet
    const arndxtCsv = [
      'Project,Website,Total fundraised,TGE (approx),TGE reasoning (brief),Airdrop tasks,Airdrop score (1-5)',
      'Polymarket,https://polymarket.com,$100M,Q4 2026,Prediction market leader,Trade prediction markets,5',
      'Yeet,https://yeet.com,$7.75M,Q4 2026,Crypto casino waitlist,Join waitlist,4',
      'CleanL2,https://cleanl2.xyz,$40M,Q4 2026,ZK rollup testnet,Run testnet swaps,5',
    ].join('\n');
    const arndxt = parseArndxtSheet(arndxtCsv, NOW);
    expect(arndxt.cards.map(c => c.n)).toEqual(['CleanL2']);

    // 3. AirdropAlert calendar & events
    const wpCal = parseWpCalendarToAirdropFeed(
      [
        { id: 1, title: { rendered: 'Rollbit Casino Airdrop' }, link: 'https://airdropalert.com/rollbit', content: { rendered: '<a href="https://rollbit.com">Rollbit</a>' } },
        { id: 2, title: { rendered: 'CleanProto TGE' }, link: 'https://airdropalert.com/cleanproto', content: { rendered: '<a href="https://cleanproto.xyz">CleanProto</a>' } },
      ],
      NOW,
    );
    expect(wpCal.tge.map(t => t.n)).toEqual(['CleanProto TGE']);

    const aaEvents = parseAirdropAlertEvents(
      {
        events: [
          { listing: 10, type: 'tge', p: 'Stake Casino', title: 'Wager event', html: 'Casino airdrop', url: 'https://airdropalert.com/airdrops/stake-casino', d: '2026-11-30' },
          { listing: 11, type: 'tge', p: 'CleanApp', title: 'Claim opens', html: 'Mainnet airdrop', url: 'https://airdropalert.com/airdrops/cleanapp', d: '2026-11-30' },
        ],
      },
      NOW,
    );
    expect(aaEvents.cards.map(c => c.n)).toEqual(['CleanApp']);

    // 4. Galxe curated campaigns
    const galxe = parseGalxeCampaignsToAirdropFeed(
      {
        data: {
          campaigns: {
            list: [
              {
                id: 'g1',
                name: 'Casino Slots Bonus Quest',
                type: 'Points',
                status: 'Active',
                startTime: Math.floor(NOW / 1000) - 3600,
                endTime: Math.floor(NOW / 1000) + 86400,
                participants: { participantsCount: 5000 },
                space: { id: 's1', name: 'BetFury', alias: 'betfury', followersCount: 50000, isVerified: true, links: '{"HomePage":"https://betfury.io"}' },
              },
              {
                id: 'g2',
                name: 'Testnet Voyage',
                type: 'Points',
                status: 'Active',
                startTime: Math.floor(NOW / 1000) - 3600,
                endTime: Math.floor(NOW / 1000) + 86400,
                participants: { participantsCount: 5000 },
                space: { id: 's2', name: 'CleanLayer', alias: 'cleanlayer', followersCount: 50000, isVerified: true, links: '{"HomePage":"https://cleanlayer.xyz"}' },
              },
            ],
          },
        },
      },
      NOW,
    );
    expect(galxe.cards.map(c => c.n)).toEqual(['CleanLayer']);

    // 5. Pendle & Merkl
    const pendle = parsePendlePoints(
      [
        { name: 'PT-Polymarket', protocol: 'Polymarket', address: '0x1', chainId: 1, expiry: '2027-01-01T00:00:00Z', categoryIds: ['points'], details: { liquidity: 5_000_000 } },
        { name: 'PT-Ethena', protocol: 'Ethena', address: '0x2', chainId: 1, expiry: '2027-01-01T00:00:00Z', categoryIds: ['points'], details: { liquidity: 5_000_000 } },
      ],
      NOW,
    );
    expect(pendle.cards.map(c => c.n)).toEqual(['Ethena']);

    const merkl = parseMerklOpportunities(
      [
        { status: 'LIVE', tvl: 500_000, protocol: { id: 'azuro', name: 'Azuro' }, name: 'Azuro Betting LP', depositUrl: 'https://azuro.org/lp', action: 'PROVIDE' },
        { status: 'LIVE', tvl: 500_000, protocol: { id: 'morpho', name: 'Morpho' }, name: 'Morpho USDC Vault', depositUrl: 'https://morpho.org/vault', action: 'PROVIDE' },
      ],
      NOW,
    );
    expect(merkl.cards.map(c => c.n)).toEqual(['Morpho']);

    // 6. mergeCuratedAirdropFeeds final hard gate
    const merged = mergeCuratedAirdropFeeds(
      [
        {
          cards: [
            makeCard({ n: 'Yeet', url: 'https://comingsoon.yeet.com/' }),
            makeCard({ n: 'Kalshi', url: 'https://kalshi.com/', best: { n: 'Predict', ty: 'predictions', c: 'Free', m: '5 min' }, taskTypes: ['predictions'] }),
            makeCard({ n: 'CleanProto', url: 'https://cleanproto.xyz/' }),
          ],
          tge: [{ n: 'predict.fun', t: 'PREDICT', s: 'Claimable', d: 'TBA', url: 'https://predict.fun/' }],
          counts: { active: 3, preToken: 3 },
          fetchedAt: NOW,
        },
      ],
      NOW,
    );
    expect(merged.cards.map(c => c.n)).toEqual(['CleanProto']);
    expect(merged.tge).toEqual([]);
    expect(findGamblingAirdropViolations(merged)).toEqual([]);
  });

  test('drops parser and relevance classifier hard-reject casino, sportsbook, and betting posts', () => {
    const casinoPost = parseDropPost('Yeet Crypto Casino Airdrop Waitlist is live! Register at https://comingsoon.yeet.com/ to farm points');
    expect(casinoPost.isRelevantDrop).toBe(false);

    const polymarketPost = parseDropPost('Polymarket airdrop confirmed! Place bets on prediction markets https://polymarket.com/?r=ref');
    expect(polymarketPost.isRelevantDrop).toBe(false);

    const sportsbookPost = parseDropPost('New airdrop: wager $50 on decentralized sportsbook slots & roulette https://fastspin.xyz/airdrop');
    expect(sportsbookPost.isRelevantDrop).toBe(false);

    // Worm prediction market waitlist has zero betting keywords; domain worm.wtf must still reject it.
    const wormPost = parseDropPost('New Waitlist: Worm · Submit email · Done', ['https://worm.wtf/waitlist']);
    expect(wormPost.isRelevantDrop).toBe(false);
    expect(
      classifyDropRelevance({
        text: 'New Waitlist: Worm · Submit email · Done',
        urls: ['https://worm.wtf/waitlist'],
        projectDomain: 'worm.wtf',
        taskTypes: ['waitlist'],
      }),
    ).toEqual({ isDrop: false, reason: 'gambling-or-betting' });

    const rel = classifyDropRelevance({
      text: 'Complete quests and bet on sportsbook odds for airdrop rewards',
      urls: ['https://example.bet/quest'],
      projectDomain: 'example.bet',
      taskTypes: ['quest'],
    });
    expect(rel).toEqual({ isDrop: false, reason: 'gambling-or-betting' });

    // Clean staking / testnet drop must still pass
    const cleanPost = parseDropPost('Aztec testnet & staking airdrop live! Claim faucet at https://testnet.stake.aztec.network/faucet');
    expect(cleanPost.isRelevantDrop).toBe(true);
  });

  test('classifies the public My Age Time Tower announcement as gambling', () => {
    // https://t.me/AppMyAge/172
    const text = `The first $AGE game is live in My Age: Time Tower. Eight floors, one cracked glass on each, and wins of up to x248.

Pick a stake from 1,000 to 10,000 $AGE and start climbing. Every floor has hourglasses, and the glass of one of them is cracked. Pick a whole one, and you climb higher while your win grows. Pick the cracked one, and your stake burns.

You can take your win on any floor, or risk it and keep climbing. The top floor pays out automatically.

There are two modes. In Normal, each floor has three hourglasses and the top pays x24.86. In Risky, there are two, and the top pays x248.

Part of all the $AGE staked in the tower burns, so the more players climb it, the fewer tokens remain in circulation by the listing.

Play in @MyAgeApp : Games on the Home screen.`;
    const urls = ['https://t.me/MyAgeApp'];
    const input = { text, urls };

    expect(classifyDropRelevance({ ...input, taskTypes: ['stake'] })).toEqual({
      isDrop: false,
      reason: 'gambling-or-betting',
    });
    expect(isGamblingPost(input)).toBe(true);
  });

  test('keeps ordinary staking and a roundup with a single Time Tower mention', () => {
    const text = 'Stake ETH in the Aztec validator pool to earn airdrop rewards.';
    const url = 'https://stake.aztec.network/';
    expect(parseDropPost(text, [url]).isRelevantDrop).toBe(true);
    expect(isGamblingPostDigestAware({
      text: 'My Age staking update: lock $AGE for 30 days to earn validator rewards.',
      urls: ['https://t.me/MyAgeApp'],
    })).toBe(false);
    expect(isGamblingPostDigestAware({
      text: 'Explore Time Tower, a free puzzle game.',
    })).toBe(false);

    const roundup = ['Weekly roundup', 'My Age: Time Tower is live', text.repeat(12)].join('\n');
    expect(isGamblingPostDigestAware({ text: roundup })).toBe(false);
  });

  test('live Worker /airdrops.json and /feed.json strip stale pre-deploy gambling entries at read time', async () => {
    const { db } = createTestD1();
    const staleAirdrops: AirdropFeed = {
      cards: [
        makeCard({ r: 1, n: 'Polymarket', url: 'https://polymarket.com/', best: { n: 'Bet', ty: 'predictions', c: '$200', m: '10 min' }, taskTypes: ['predictions'] }),
        makeCard({ r: 2, n: 'Yeet', url: 'https://comingsoon.yeet.com/' }),
        makeCard({ r: 3, n: 'Variational', url: 'https://omni.variational.io/' }),
        makeCard({ r: 4, n: 'UrlLessProto', url: null, tasks: [{ title: 'Open', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: 5, url: null }] }),
      ],
      tge: [
        { n: 'predict.fun', t: 'PREDICT', s: 'Claimable', d: 'TBA', url: 'https://predict.fun/' },
        { n: 'Ritual', t: 'RITUAL', s: 'Claimable', d: '2026-10-26', url: 'https://ritual.net/' },
      ],
      counts: { active: 3, preToken: 3 },
      fetchedAt: NOW,
    };
    await upsertSnapshot(db, 'airdrops', staleAirdrops, NOW);

    const res = await worker.fetch(new Request('https://radar.test/airdrops.json'), { DB: db }, EXEC_CTX);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AirdropFeed;
    expect(body.cards.filter(c=>!c.opportunity).map(c => c.n)).toEqual(['Variational', 'GIWA']);
    expect(body.cards[1].source).toBe('GIWA Documentation');
    expect(body.cards[0].r).toBe(1);
    expect(body.tge.map(t => t.n)).toEqual(['Ritual']);
    expect(findGamblingAirdropViolations(body)).toEqual([]);

    // Legacy pre-deploy gambling cluster stored in D1 must be filtered out of queryFeed / /feed.json
    await db
      .prepare(`INSERT INTO sources (id, platform, handle, lang, trust, enabled) VALUES ('telegram:ch1', 'telegram', 'ch1', 'en', 0.8, 1)`)
      .run();
    await db
      .prepare(
        `INSERT INTO clusters (id, project, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
         VALUES
           ('c-gamble', 'Rollbit', 'rollbit.com', '[]', '["quest"]', 'Rollbit crypto casino wager airdrop', 'rule', 'ok', '[]', 95, 1, ?1, ?1, 1),
           ('83b3cc44d162f343cfbb2ad82656326b278178dc', 'Worm', 'worm.wtf', '[]', '["social","waitlist"]', 'New Waitlist: Worm · Submit email · Done', 'rule', 'ok', '[]', 91, 1, ?1, ?1, 1),
           ('2ce90fe947dcb72c31e4c128ccac02abaffb37be', 'Tria', 'tria.so', '["Ethereum"]', '["social","waitlist"]', 'New Airdrops : Tria (Hyperliquid & Decibel Perps) Reward : $10K pool x 9 rounds + daily $50 Gacha draw · Open Explore, Tap Tria Grand Prix Banner', 'rule', 'ok', '[]', 88, 1, ?1, ?1, 1),
           ('c-tria-waitlist', 'Tria', 'tria.so', '["Ethereum"]', '["waitlist"]', 'New Waitlist: Tria · Submit email for early access waitlist', 'rule', 'ok', '[]', 80, 1, ?1, ?1, 1),
           ('c-conso', 'CONSO', NULL, '[]', '["points"]', 'Earn points: play crypto price prediction activities.', 'rule', 'ok', '[]', 87, 1, ?1, ?1, 1),
           ('c-clean', 'NovaChain', 'novachain.xyz', '["Base"]', '["testnet"]', 'NovaChain testnet live', 'rule', 'ok', '[]', 85, 1, ?1, ?1, 1)`,
      )
      .bind(NOW)
      .run();
    await db
      .prepare(
        `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
         VALUES
           ('p1', 'telegram:ch1', 'c-gamble', 'https://t.me/ch1/1', ?1, 'Rollbit casino airdrop', '["https://rollbit.com/airdrop"]', ?1),
           ('p-worm', 'telegram:ch1', '83b3cc44d162f343cfbb2ad82656326b278178dc', 'https://t.me/ch1/3', ?1, 'New Waitlist: Worm · Submit email · Done', '["https://worm.wtf/waitlist"]', ?1),
           ('p-tria-gp', 'telegram:ch1', '2ce90fe947dcb72c31e4c128ccac02abaffb37be', 'https://t.me/ch1/4', ?1, 'Tria Grand Prix daily $50 Gacha draw on Perps', '["https://join.tria.so/GRANDPRIX"]', ?1),
           ('p-tria-wl', 'telegram:ch1', 'c-tria-waitlist', 'https://t.me/ch1/5', ?1, 'New Waitlist: Tria · Submit email for early access waitlist', '["https://tria.so/waitlist"]', ?1),
           ('p-conso', 'telegram:ch1', 'c-conso', 'https://t.me/ch1/6', ?1, 'Try Predict Prices and Lucky Spin if you want', '[]', ?1),
           ('p2', 'telegram:ch1', 'c-clean', 'https://t.me/ch1/2', ?1, 'NovaChain testnet', '["https://novachain.xyz/testnet"]', ?1)`,
      )
      .bind(NOW)
      .run();

    const feed = await queryFeed(db, new Set(['novachain.xyz']));
    expect(feed.items.map(i => i.id)).toEqual(['c-clean', 'c-tria-waitlist']);

    const feedRes = await worker.fetch(new Request('https://radar.test/feed.json'), { DB: db }, EXEC_CTX);
    expect(feedRes.status).toBe(200);
    const feedBody = (await feedRes.json()) as FeedResponse;
    expect(feedBody.items.map(i => i.id)).toEqual(['c-clean', 'c-tria-waitlist']);
  });

  test('check-no-gambling script passes on committed data/snapshot and flags dirty directories', async () => {
    expect(await checkNoGamblingInDir('data/snapshot')).toEqual([]);

    const dir = await mkdtemp(join(tmpdir(), 'gambling-check-'));
    try {
      await writeFile(
        join(dir, 'airdrops.json'),
        JSON.stringify({
          cards: [makeCard({ n: 'Yeet', url: 'https://comingsoon.yeet.com/' })],
          tge: [],
          counts: { active: 1, preToken: 1 },
          fetchedAt: NOW,
        }),
      );
      await writeFile(join(dir, 'feed.json'), JSON.stringify({ generatedAt: NOW, items: [] }));
      const violations = await checkNoGamblingInDir(dir);
      expect(violations.length).toBeGreaterThan(0);

      // Worm waitlist and Tria Grand Prix paid Gacha draw in feed.json must be caught,
      // while an ordinary Tria waitlist without a draw passes cleanly.
      await writeFile(
        join(dir, 'airdrops.json'),
        JSON.stringify({ cards: [makeCard({ n: 'CleanProto' })], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: NOW }),
      );
      await writeFile(
        join(dir, 'feed.json'),
        JSON.stringify({
          generatedAt: NOW,
          items: [
            {
              id: '83b3cc44d162f343cfbb2ad82656326b278178dc',
              project: 'Worm',
              domain: 'worm.wtf',
              chains: [],
              taskTypes: ['social', 'waitlist'],
              summary: 'New Waitlist: Worm · Submit email · Done',
              links: [{ url: 'https://worm.wtf/waitlist', known: false }],
              sources: [],
              sourceCount: 1,
              score: 0.91,
              risk: { level: 'ok', reasons: [] },
              firstSeen: NOW,
              lastSeen: NOW,
            },
            {
              id: '2ce90fe947dcb72c31e4c128ccac02abaffb37be',
              project: 'Tria',
              domain: 'tria.so',
              chains: ['Ethereum'],
              taskTypes: ['social', 'waitlist'],
              summary: 'New Airdrops : Tria (Hyperliquid & Decibel Perps) Reward : daily $50 Gacha draw · Tria Grand Prix',
              links: [{ url: 'https://join.tria.so/GRANDPRIX', known: false }],
              sources: [],
              sourceCount: 1,
              score: 0.19,
              risk: { level: 'ok', reasons: [] },
              firstSeen: NOW,
              lastSeen: NOW,
            },
            {
              id: 'tria-waitlist-clean',
              project: 'Tria',
              domain: 'tria.so',
              chains: ['Ethereum'],
              taskTypes: ['waitlist'],
              summary: 'New Waitlist: Tria · Submit email to join early access waitlist',
              links: [{ url: 'https://tria.so/waitlist', known: false }],
              sources: [],
              sourceCount: 1,
              score: 0.5,
              risk: { level: 'ok', reasons: [] },
              firstSeen: NOW,
              lastSeen: NOW,
            },
          ],
        }),
      );
      expect(await checkNoGamblingInDir(dir)).toHaveLength(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

test('public source health and recommendations suppress retired gambling feeds, not ordinary channels', async () => {
  const {db,sqlite}=createTestD1();
  try {
    for (const handle of ['polymarket','testnet_gems']) {
      await db.prepare('INSERT INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?,?,?,?,?,1)').bind('telegram:'+handle,'telegram',handle,'en',0.8).run();
      await db.prepare('INSERT INTO source_candidates(handle,mentions,first_seen,last_seen,from_sources) VALUES(?,?,?,?,?)').bind(handle,2,NOW,NOW,'["telegram:normal","telegram:ordinary"]')
        .run();
    }
    for (const path of ['/sources.json','/sources/candidates.json']) {
      const res=await worker.fetch(new Request('https://radar.test'+path), { DB: db }, EXEC_CTX);
      expect(res.status).toBe(200);
      expect((await res.json() as {handle:string}[]).map(s=>s.handle)).toEqual(['testnet_gems']);
    }
  } finally {
    sqlite.close();
  }
});

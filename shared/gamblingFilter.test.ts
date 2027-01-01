import { describe, expect, test } from 'bun:test';
import paidPackSnapshot from './test-fixtures/pack-paid-draw-2026-12-31.json';
import type { AirdropFeed, Card, FeedItem, Tge } from './types';
import {
  filterGamblingAirdropFeed,
  filterGamblingFeedItems,
  findGamblingAirdropViolations,
  findGamblingFeedViolations,
  isGamblingCard,
  isGamblingCategory,
  isGamblingDomain,
  isGamblingFeedItem,
  isGamblingPost,
  isGamblingPostDigestAware,
  isGamblingProjectName,
  isGamblingTask,
  isGamblingTaskUrl,
  isGamblingText,
  isGamblingTge,
} from './gamblingFilter';

function makeCard(overrides: Partial<Card> & { n: string }): Card {
  return {
    r: 1,
    t: null,
    g: 'A',
    b: ['live'],
    x: null,
    img: '',
    f: '$10.00M',
    raiseNum: 10_000_000,
    tk: '1/1',
    h: 500,
    u: 'today',
    fit: ['zero'],
    best: { n: 'Testnet', ty: 'testnet', c: 'Free', m: '5 min' },
    costNum: 0,
    taskTypes: ['testnet'],
    tasks: [{ title: 'Testnet', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: 5, url: 'https://proto.xyz/testnet' }],
    sc: 75,
    sub: [8, 8, null],
    url: 'https://proto.xyz/',
    ...overrides,
  };
}

function makeFeedItem(overrides: Partial<FeedItem> & { id: string; project: string }): FeedItem {
  return {
    chains: ['Base'],
    taskTypes: ['testnet'],
    summary: 'Complete testnet tasks to qualify for the airdrop.',
    links: [{ url: 'https://proto.xyz/testnet', known: true }],
    sources: [{ platform: 'telegram', handle: 'alpha', postUrl: 'https://t.me/alpha/1', postedAt: 1_700_000_000_000 }],
    sourceCount: 1,
    score: 80,
    risk: { level: 'ok', reasons: [] },
    firstSeen: 1_700_000_000_000,
    lastSeen: 1_700_000_000_000,
    ...overrides,
  };
}

describe('gambling / betting / casino hard filter', () => {
  test('isGamblingDomain catches casinos, sportsbooks, prediction markets, gambling TLDs & subdomains without false positives', () => {
    for (const bad of [
      'https://comingsoon.yeet.com/',
      'https://polymarket.com/?r=cryptorank',
      'https://competition.delphi.fyi/',
      'https://kalshi.com/march-matchups',
      'https://stake.com/casino',
      'https://stake.us/',
      'https://rollbit.com/',
      'https://shuffle.com/',
      'https://bc.game/airdrop',
      'https://roobet.com/',
      'https://betfury.io/',
      'https://sx.bet/',
      'https://app.azuro.org/',
      'https://beta.melee.markets/',
      'https://ticket.42.space/',
      'https://beta.xo.market/?r=1',
      'https://beta.myriad.markets/',
      'https://testnet.outcome.market/events',
      'https://predictions.blinq.fi/?ref=x',
      'https://predict.fun/',
      'https://upshot.cards/',
      'https://beta.touch.market/',
      'https://world.xyz/?ref=x',
      'https://app.kairos.trade/',
      'https://catalyst.markets/',
      'https://forecastprotocol.xyz/',
      'https://www.hit.one/',
      'https://www.tf.xyz/join',
      'https://worm.wtf/waitlist',
      'https://www.worm.wtf/',
      'https://cool.bet/airdrop',
      'https://moon.casino/bonus',
      'https://degen.poker/',
      'https://casino.example.org/',
      'https://bet.drift.trade/',
      'https://sportsbook.example.xyz/',
      'https://predictions.example.com/',
    ]) {
      expect(isGamblingDomain(bad)).toBe(true);
    }

    // Legitimate Web3 domains (staking subdomains, beta subdomains, normal DeFi/L2) must NEVER match.
    for (const good of [
      'https://testnet.stake.aztec.network/',
      'https://stake.bracket.fi/',
      'https://app.drosera.io/stake',
      'https://beta.panoptic.xyz/',
      'https://beta.loafmarkets.com/',
      'https://www.base.org/names',
      'https://jup.ag/lend/earn',
      'https://omni.variational.io/',
      'https://app.aave.com/',
      'https://www.montecarlo.trade/',
      'https://app.rabbithole.gg/raffle',
      'https://wheel.dogeos.com/',
      'https://play.immutable.com/',
      'https://alphabot.app/',
      'https://arbitrum.io/',
      'https://wormhole.com/',
    ]) {
      expect(isGamblingDomain(good)).toBe(false);
    }
  });

  test('isGamblingTaskUrl flags prediction/betting/casino subpaths on otherwise clean hosts', () => {
    expect(isGamblingTaskUrl('https://www.coinbase.com/predictions')).toBe(true);
    expect(isGamblingTaskUrl('https://jup.ag/prediction')).toBe(true);
    expect(isGamblingTaskUrl('https://jup.ag/prediction/world-cup')).toBe(true);
    expect(isGamblingTaskUrl('https://app.justbeep.it/prediction-market')).toBe(true);
    expect(isGamblingTaskUrl('https://example.com/casino/lobby')).toBe(true);
    expect(isGamblingTaskUrl('https://example.com/sportsbook')).toBe(true);
    expect(isGamblingTaskUrl('https://example.com/parlays')).toBe(true);
    expect(isGamblingTaskUrl('https://jup.ag/lend/earn')).toBe(false);
    expect(isGamblingTaskUrl('https://www.base.org/names')).toBe(false);
    expect(isGamblingTaskUrl('https://app.rabbithole.gg/raffle')).toBe(false);
  });

  test('isGamblingCategory catches English and CJK gambling/betting/casino/prediction categories', () => {
    for (const bad of [
      'Gambling',
      'Prediction Market',
      'Prediction Markets',
      'Casino',
      'Betting',
      'Lottery',
      'GambleFi',
      'Sportsbook',
      '\u535a\u5f69',
      '\u8d4c\u535a',
      '\u5f69\u7968',
      '\u9884\u6d4b\u5e02\u573a',
      '\u9884\u6d4b',
    ]) {
      expect(isGamblingCategory(bad)).toBe(true);
    }
    for (const good of ['DeFi', 'Dexes', 'Derivatives', 'Lending', 'Liquid Staking', 'Gaming', 'Layer2', 'Bridge', '\u4ea4\u6613\u7c7b']) {
      expect(isGamblingCategory(good)).toBe(false);
    }
  });

  test('isGamblingText and isGamblingProjectName catch casino/betting/prediction copy without false positives on staking/beta/games', () => {
    expect(isGamblingText('Crypto casino airdrop: wager $100 on slots and roulette to earn tokens')).toBe(true);
    expect(isGamblingText('Decentralized sportsbook and betting protocol on Arbitrum')).toBe(true);
    expect(isGamblingText('Trade binary prediction markets and sports parlays for points')).toBe(true);
    expect(isGamblingText('Online poker & blackjack provably fair casino rewards')).toBe(true);
    expect(isGamblingText('World Cup Predict Arena')).toBe(true);
    expect(isGamblingText('\u535a\u5f69\u7a7a\u6295\u4e0b\u6ce8\u8d62\u5956\u52b1')).toBe(true);

    expect(isGamblingText('Stake ETH on Aztec testnet to earn validator rewards')).toBe(false);
    expect(isGamblingText('Public beta trading competition on perp DEX')).toBe(false);
    expect(isGamblingText('Play Pudgy World Telegram game and mint free SBT')).toBe(false);
    expect(isGamblingText('Early Access Raffle on RabbitHole')).toBe(false);
    expect(isGamblingText('Wheel of Doge daily testnet quest')).toBe(false);

    expect(isGamblingProjectName('Polymarket')).toBe(true);
    expect(isGamblingProjectName('OnRake')).toBe(true);
    expect(isGamblingProjectName('Kalshi')).toBe(true);
    expect(isGamblingProjectName('Yeet')).toBe(true);
    expect(isGamblingProjectName('Rollbit')).toBe(true);
    expect(isGamblingProjectName('BetFury')).toBe(true);
    expect(isGamblingProjectName('SolBet')).toBe(true);
    expect(isGamblingProjectName('MegaCasino')).toBe(true);
    expect(isGamblingProjectName('predict.fun')).toBe(true);
    expect(isGamblingProjectName('XO Market')).toBe(true);

    expect(isGamblingProjectName('Arbitrum')).toBe(false);
    expect(isGamblingProjectName('Aztec')).toBe(false);
    expect(isGamblingProjectName('Base')).toBe(false);
    expect(isGamblingProjectName('Jupiter')).toBe(false);
    expect(isGamblingProjectName('BetterSwap')).toBe(false);
    expect(isGamblingProjectName('BetaFinance')).toBe(false);
    expect(isGamblingProjectName('Bracket Labs')).toBe(false);
    expect(isGamblingProjectName('Monaco')).toBe(false);
  });

  test('filterGamblingAirdropFeed drops casino/betting/prediction cards & TGEs, strips prediction tasks from multi-product protocols, and re-ranks cleanly', () => {
    const feed: AirdropFeed = {
      cards: [
        makeCard({ r: 1, n: 'Variational', url: 'https://omni.variational.io/' }),
        makeCard({
          r: 2,
          n: 'Polymarket',
          url: 'https://polymarket.com/?r=cryptorank',
          best: { n: 'Interaction', ty: 'predictions', c: '$200', m: '10 min' },
          taskTypes: ['predictions'],
          tasks: [{ title: 'Interaction', type: 'predictions', status: 'OPEN', cost: 200, timeMinutes: 10, url: 'https://polymarket.com/' }],
        }),
        makeCard({
          r: 3,
          n: 'Yeet',
          url: 'https://comingsoon.yeet.com/',
          best: { n: 'Waitlist Form', ty: 'form', c: 'Free', m: '1 min' },
          taskTypes: ['form'],
          tasks: [{ title: 'Waitlist Form', type: 'form', status: 'OPEN', cost: 0, timeMinutes: 1, url: 'https://comingsoon.yeet.com/' }],
        }),
        makeCard({
          r: 4,
          n: 'UnknownCasinoProto',
          url: 'https://unknownproto.xyz/',
          description: 'On-chain crypto casino with slots, roulette, and sportsbook wagering',
          best: { n: 'Wager to earn', ty: 'trading', c: '$20', m: '10 min' },
          taskTypes: ['trading'],
          tasks: [{ title: 'Wager to earn', type: 'trading', status: 'OPEN', cost: 20, timeMinutes: 10, url: 'https://unknownproto.xyz/' }],
        }),
        makeCard({
          r: 5,
          n: 'Base',
          b: ['live'],
          url: 'https://www.base.org/names',
          tk: '2/2',
          best: { n: 'Basenames', ty: 'mainnet', c: 'Free', m: '3 min' },
          taskTypes: ['mainnet', 'predictions'],
          tasks: [
            { title: 'Basenames', type: 'mainnet', status: 'OPEN', cost: 0, timeMinutes: 3, url: 'https://www.base.org/names' },
            { title: 'Coinbase Predict', type: 'predictions', status: 'OPEN', cost: 0, timeMinutes: 5, url: 'https://www.coinbase.com/predictions' },
          ],
        }),
        makeCard({
          r: 6,
          n: 'Jupiter',
          b: ['live', 'token'],
          url: 'https://gum.jup.net/waitlist',
          tk: '2/3',
          best: { n: 'Waitlist', ty: 'form', c: 'Free', m: '1 min' },
          taskTypes: ['form', 'mainnet', 'predictions'],
          tasks: [
            { title: 'Waitlist', type: 'form', status: 'OPEN', cost: 0, timeMinutes: 1, url: 'https://gum.jup.net/waitlist' },
            { title: 'Prediction Market', type: 'mainnet', status: 'OPEN', cost: 10, timeMinutes: 5, url: 'https://jup.ag/prediction' },
            { title: 'World Cup Challenge', type: 'predictions', status: 'CLOSED', cost: 0, timeMinutes: 5, url: 'https://jup.ag/prediction/world-cup' },
          ],
        }),
      ],
      tge: [
        { n: 'GenLayer', t: 'GEN', s: 'Eligibility check', d: 'TBA', url: 'https://genlayer.com' } as Tge,
        { n: 'predict.fun', t: 'PREDICT', s: 'Claimable', d: '2026-11-18', url: 'https://docs.google.com/forms/d/e/abc' } as Tge,
        { n: 'Rollbit', t: 'RLB', s: 'Claimable', d: 'TBA', url: 'https://rollbit.com/claim' } as Tge,
      ],
      counts: { active: 6, preToken: 5 },
      fetchedAt: 1_700_000_000_000,
    };

    const clean = filterGamblingAirdropFeed(feed);
    expect(clean.cards.map(c => c.n)).toEqual(['Variational', 'Base', 'Jupiter']);
    expect(clean.cards.map(c => c.r)).toEqual([1, 2, 3]);
    expect(clean.counts).toEqual({ active: 3, preToken: 2 });
    expect(clean.tge.map(t => t.n)).toEqual(['GenLayer']);

    const base = clean.cards.find(c => c.n === 'Base')!;
    expect(base.taskTypes).toEqual(['mainnet']);
    expect(base.tasks?.map(t => t.title)).toEqual(['Basenames']);
    expect(base.tk).toBe('1/1');

    const jup = clean.cards.find(c => c.n === 'Jupiter')!;
    expect(jup.taskTypes).toEqual(['form']);
    expect(jup.tasks?.map(t => t.title)).toEqual(['Waitlist']);
    expect(jup.tk).toBe('1/1');

    expect(findGamblingAirdropViolations(clean)).toEqual([]);
    expect(findGamblingAirdropViolations(feed).length).toBeGreaterThanOrEqual(5);
  });

  test('isGamblingCard, isGamblingTask, isGamblingTge, isGamblingPost, and filterGamblingFeedItems work consistently', () => {
    expect(isGamblingTask({ title: 'World Cup', type: 'predictions', url: 'https://example.com' })).toBe(true);
    expect(isGamblingTask({ title: 'Swap ETH', type: 'mainnet', url: 'https://example.com/swap' })).toBe(false);
    expect(isGamblingTge({ n: 'predict.fun', t: 'PREDICT', s: 'Claimable', url: null })).toBe(true);
    expect(isGamblingTge({ n: 'Ritual', t: 'RITUAL', s: 'Claimable', url: 'https://ritual.net' })).toBe(false);

    const polymarketCard = makeCard({ n: 'Polymarket', url: 'https://polymarket.com' });
    expect(isGamblingCard(polymarketCard)).toBe(true);

    expect(
      isGamblingPost({
        project: 'Rollbit',
        domain: 'rollbit.com',
        text: 'Rollbit airdrop live! Wager on casino slots.',
        urls: ['https://rollbit.com/airdrop'],
      }),
    ).toBe(true);

    expect(
      isGamblingPost({
        project: 'NovaChain',
        domain: 'novachain.xyz',
        text: 'NovaChain testnet & faucet airdrop live on Monad https://novachain.xyz/testnet',
        urls: ['https://novachain.xyz/testnet'],
      }),
    ).toBe(false);

    const items = [
      makeFeedItem({ id: '1', project: 'NovaChain', domain: 'novachain.xyz' }),
      makeFeedItem({
        id: '2',
        project: 'Yeet',
        domain: 'yeet.com',
        summary: 'Yeet waitlist live for crypto casino rewards',
        links: [{ url: 'https://comingsoon.yeet.com/', known: false }],
      }),
      makeFeedItem({
        id: '3',
        project: 'UnknownBet',
        domain: 'unknownbet.xyz',
        summary: 'Place sports bets and casino spins to farm points',
        links: [{ url: 'https://unknownbet.xyz/', known: false }],
      }),
    ];

    expect(isGamblingFeedItem(items[0])).toBe(false);
    expect(isGamblingFeedItem(items[1])).toBe(true);
    expect(isGamblingFeedItem(items[2])).toBe(true);

    const filtered = filterGamblingFeedItems(items);
    expect(filtered.map(i => i.id)).toEqual(['1']);
    expect(findGamblingFeedViolations({ items: filtered })).toEqual([]);
    expect(findGamblingFeedViolations({ items }).length).toBe(2);
  });
});

test('normal public URL variants reject encoded and hash-routed gambling without blocking testnet and forecasts', () => {
  for (const url of [
    'https://jup.ag/%70redictions',
    'https://jup.ag/#/prediction/world-cup',
    'https://jup.ag/#!/prediction/world-cup',
    'https://t.me/s/Polymarket/123',
  ]) expect(isGamblingTaskUrl(url)).toBe(true);
  for (const url of [
    'https://test.giwater.finance/gacha',
    'https://jup.ag/#/lend/earn',
    'https://docs.example.net/posts#predictions',
    'https://docs.example.net/faucet?campaign=free',
  ]) expect(isGamblingTaskUrl(url)).toBe(false);
});

test('public provenance fields do not send clients to gambling sources', () => {
  const clean = makeFeedItem({id:'faucet',project:'Safe faucet'});
  expect(isGamblingFeedItem(clean)).toBe(false);
  expect(isGamblingFeedItem({...clean,sources:[{...clean.sources[0],postUrl:'https://t.me/s/Polymarket/123'}]})).toBe(true);
  expect(isGamblingCard(makeCard({n:'Safe-looking campaign', ogImage:'https://polymarket.com/share.png'}))).toBe(true);
  expect(isGamblingCard(makeCard({n:'Network faucet', ogImage:'https://example.com/share.png'}))).toBe(false);
});

test('Jupiter paid random packs are filtered without blocking Jupiter Lend or test-only GIWATER', () => {
  const base = makeCard({ n: 'Jupiter', url: 'https://jup.ag/' });
  const lending = { ...base.tasks![0], url: 'https://jup.ag/lend/earn' };
  const paidPack = { ...lending, title: 'Gacha', type: 'mint', url: 'https://jup.ag/?refId=example', cost: 25 };
  const testPack = { ...paidPack, url: 'https://test.giwater.finance/gacha' };
  expect(isGamblingTask(paidPack)).toBe(true);
  expect(isGamblingTask({ ...paidPack, title: '  GACHA  ' })).toBe(true);
  expect(isGamblingTask(testPack)).toBe(false);
  expect(isGamblingTaskUrl('https://jup.ag/gacha/packs/ejup_poke_25')).toBe(true);
  expect(isGamblingTaskUrl('https://jup.ag/gacha/packs/troll-community')).toBe(false);
  const feed = {cards:[{...base,tasks:[lending,paidPack]}],tge:[],counts:{active:1,preToken:1},fetchedAt:1};
  expect(filterGamblingAirdropFeed(feed).cards[0].tasks).toEqual([lending]);
});

test('replaces a selected paid Jupiter task without rewriting a retained best action', () => {
  const referral = 'https://jup.ag/?refId=campaign';
  const lending = { title: 'Jupiter Lend', type: 'liquidity', url: 'https://jup.ag/lend/earn', status: 'OPEN', cost: 1, timeMinutes: 5 };
  const paidPack = { ...lending, title: 'Gacha', type: 'mint', url: referral, cost: 25 };
  const mixed = makeCard({
    n: 'Jupiter', url: referral, tasks: [paidPack, lending], costNum: 25,
    best: { n: ' GACHA ', ty: ' Mint ', c: '$25', m: '3 min' },
  });
  const feed = { cards: [mixed], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: 1 };
  const replaced = filterGamblingAirdropFeed(feed).cards[0];
  expect(replaced).toMatchObject({
    url: lending.url, costNum: 1, tasks: [lending], best: { n: 'Jupiter Lend', ty: 'liquidity', c: '$1', m: '5 min' },
  });
  const safeBest = { n: ' jupiter LEND ', ty: 'Liquidity', c: '$1', m: '5 min' };
  const retained = filterGamblingAirdropFeed({ ...feed, cards: [{ ...mixed, best: safeBest, costNum: 1, url: lending.url }] }).cards[0];
  expect(retained.best).toBe(safeBest);
  expect(retained.costNum).toBe(1);
  expect(retained.url).toBe(lending.url);

  const freePack = { ...paidPack, cost: 0, url: 'https://jup.ag/gacha/packs/troll-community' };
  const freeBest = { n: 'Gacha', ty: 'mint', c: 'Free', m: '3 min' };
  const retainedFree = filterGamblingAirdropFeed({
    ...feed,
    cards: [{ ...mixed, best: freeBest, costNum: 0, url: freePack.url, tasks: [paidPack, freePack, lending] }],
  }).cards[0];
  expect(retainedFree.best).toBe(freeBest);
  expect(retainedFree.url).toBe(freePack.url);
  const replacedPaid = filterGamblingAirdropFeed({
    ...feed, cards: [{ ...mixed, tasks: [paidPack, freePack, lending] }],
  }).cards[0];
  expect(replacedPaid.best.c).toBe('Free');
  expect(replacedPaid.costNum).toBe(0);
  expect(replacedPaid.url).toBe(freePack.url);
});

test('blocks Worm prediction market waitlist (worm.wtf) without betting keywords while allowing Wormhole', () => {
  const wormDrop = makeFeedItem({
    id: '83b3cc44d162f343cfbb2ad82656326b278178dc',
    project: 'Worm',
    domain: 'worm.wtf',
    taskTypes: ['social', 'waitlist'],
    summary: 'New Waitlist: Worm · Submit email · Done',
    links: [{ url: 'https://worm.wtf/waitlist', known: false }],
  });
  const wormholeDrop = makeFeedItem({
    id: 'wormhole-1',
    project: 'Wormhole',
    domain: 'wormhole.com',
    summary: 'Wormhole staking governance portal live.',
    links: [{ url: 'https://wormhole.com/', known: true }],
  });
  expect(isGamblingTaskUrl('https://worm.wtf/waitlist')).toBe(true);
  expect(isGamblingTaskUrl('https://x.com/wormwtf/status/123')).toBe(true);
  expect(isGamblingTaskUrl('https://x.com/wormhole/status/123')).toBe(false);
  expect(isGamblingFeedItem(wormDrop)).toBe(true);
  expect(isGamblingFeedItem(wormholeDrop)).toBe(false);
  expect(filterGamblingFeedItems([wormDrop, wormholeDrop]).map(i => i.id)).toEqual(['wormhole-1']);
  expect(findGamblingFeedViolations({ items: [wormDrop] })).toHaveLength(1);
  expect(isGamblingCard(makeCard({ n: 'Worm', url: 'https://worm.wtf/waitlist' }))).toBe(true);
  expect(isGamblingCard(makeCard({ n: 'Wormhole', url: 'https://wormhole.com/' }))).toBe(false);
});

test('blocks Tria Grand Prix paid Gacha draw and paid-transaction random draws while allowing ordinary Tria waitlist', () => {
  const triaGrandPrix = makeFeedItem({
    id: '2ce90fe947dcb72c31e4c128ccac02abaffb37be',
    project: 'Tria',
    domain: 'tria.so',
    taskTypes: ['social', 'waitlist'],
    summary:
      'New Airdrops : Tria (Hyperliquid & Decibel Perps) Reward : $10K pool x 9 rounds + daily $50 Gacha draw + Ferrari Paddock Club seats · Open Explore, Tap Tria Grand Prix Banner',
    links: [
      { url: 'https://join.tria.so/CLAIM', known: false },
      { url: 'https://join.tria.so/GRANDPRIX', known: false },
    ],
    cost: 'Free',
  });
  const genericPaidDraw = makeFeedItem({
    id: 'paid-draw-1',
    project: 'AcmeDex',
    domain: 'acmedex.xyz',
    taskTypes: ['trade'],
    summary: 'Complete $10,000 daily trading volume to unlock a lucky draw raffle ticket.',
    links: [{ url: 'https://acmedex.xyz/campaign', known: false }],
  });
  const triaWaitlist = makeFeedItem({
    id: 'tria-waitlist-1',
    project: 'Tria',
    domain: 'tria.so',
    taskTypes: ['waitlist'],
    summary: 'New Waitlist: Tria · Submit email to join early access waitlist.',
    links: [{ url: 'https://tria.so/waitlist', known: false }],
    cost: 'Free',
  });

  expect(isGamblingTaskUrl('https://join.tria.so/GRANDPRIX')).toBe(true);
  expect(isGamblingTaskUrl('https://help.tria.so/en/articles/18488476-tria-grand-prix-trading-championship')).toBe(true);
  expect(isGamblingTaskUrl('https://tria.so/waitlist')).toBe(false);
  expect(isGamblingTaskUrl('https://app.tria.so/')).toBe(false);

  expect(isGamblingFeedItem(triaGrandPrix)).toBe(true);
  expect(isGamblingFeedItem(genericPaidDraw)).toBe(true);
  expect(isGamblingFeedItem(triaWaitlist)).toBe(false);
  expect(filterGamblingFeedItems([triaGrandPrix, genericPaidDraw, triaWaitlist]).map(i => i.id)).toEqual([
    'tria-waitlist-1',
  ]);
  expect(findGamblingFeedViolations({ items: [triaGrandPrix, genericPaidDraw, triaWaitlist] })).toHaveLength(2);
});

test('prediction play and paid spins are excluded; research, ordinary missions and free giveaways survive', () => {
  const conso = makeFeedItem({
    id: '070d9c29bed8d9b6df9a03b5c2744b03cb9d0073', project: 'CONSO',
    summary: 'Predict Prices: Play crypto price prediction activities.',
    steps: ['Earn Zaps by keeping your node active', 'Try Predict Prices and Lucky Spin if you want'],
    cost: 'Spend 15 Zaps',
  });
  const spin = { ...conso, id: 'daily-spin', project: 'Rewards Lab', summary: 'Daily missions.', steps: ['Try Lucky Spin'], cost: 'Spend 25 credits' };
  const research = { ...spin, id: 'analytics', summary: 'Use historical prices to test a price prediction model.', steps: ['Compare forecasts and actual prices.'] };
  const freeSpin = { ...spin, id: 'free', cost: 'Free' };
  const timeOnly = { ...spin, id: 'time', cost: 'Spend 15 minutes' };
  const cleanMission = { ...conso, id: 'node', summary: 'Earn Zaps by keeping your node active.', steps: ['Collect daily Zaps'] };
  const safe = [research, freeSpin, timeOnly, cleanMission];
  expect(isGamblingFeedItem(conso)).toBe(true);
  expect(isGamblingFeedItem(spin)).toBe(true);
  for (const cost of ['Spend 15 Zaps', 'spend 2.5 sparks', 'Spend $12.50']) {
    expect(isGamblingFeedItem({ ...spin, cost })).toBe(true);
  }
  for (const cost of ['Spend 0 credits', 'Spend $0.00', 'Spend 5 minutes', 'Spend 12 Tasks']) {
    expect(isGamblingFeedItem({ ...spin, cost })).toBe(false);
  }
  expect(isGamblingFeedItem({ ...conso, summary: 'Daily missions.', cost: 'Free' })).toBe(true);
  expect(isGamblingFeedItem({ ...conso, steps: [], cost: 'Free' })).toBe(true); // No fee is required for a prediction game.
  expect(findGamblingFeedViolations({ items: [conso, spin, ...safe] })).toHaveLength(2);
  expect(filterGamblingFeedItems([conso, spin, ...safe])).toEqual(safe);
});

test('paid-draw requirements are recognized both in raw copy and in normalized cost without treating time or tasks as money', () => {
  const prohibited = [
    'Raffle: Spend 5 Zaps',
    'Raffle: Spend 5 USDC',
    'Raffle: Spend 5 USD',
    'Lucky Spin: spend 15 Zaps to enter',
    'Lucky Spin: spend 2.5 sparks per entry',
    'Raffle: Spend $12.50 to enter',
    'Raffle: Spend 1,250 credits per entry',
  ];
  const harmless = [
    'Free raffle: Spend 5 minutes to register',
    'Free raffle: Spend 15 hours learning',
    'Free raffle: Spend 12 Tasks',
    'Free raffle: Spend 0 credits',
    'Free raffle: Spend $0.00',
  ];
  for (const copy of prohibited) {
    expect(isGamblingText(copy)).toBe(true);
    expect(isGamblingPost({ text: copy })).toBe(true);
    expect(isGamblingFeedItem(makeFeedItem({ id: 'raw', project: 'Example', summary: copy }))).toBe(true);
    expect(isGamblingFeedItem(makeFeedItem({ id: 'step', project: 'Example', steps: [copy] }))).toBe(true);
  }
  for (const copy of harmless) {
    expect(isGamblingText(copy)).toBe(false);
    expect(isGamblingPost({ text: copy })).toBe(false);
  }
});

test('price prediction activities with game or reward vocabulary are not ordinary price forecast research', () => {
  for (const text of [
    'Try price prediction game',
    'Price prediction game',
    'Try Lucky Spin and Predict Prices',
    'Crypto price prediction contest',
    'Predict prices to earn credits',
  ]) {
    expect(isGamblingText(text)).toBe(true);
  }
  for (const text of [
    'Compare the price prediction model with observed prices',
    'Predict prices using historical data and compare forecasts',
    'Build a research tool to predict prices using an open dataset',
    'Price forecast data for ordinary DeFi markets',
  ]) {
    expect(isGamblingText(text)).toBe(false);
  }
});

test('excludes rewarded price-line prediction games and keeps Binance Wallet redemption and referral posts', () => {
  const headline = 'Pulsar – Play, Earn Points and Compete for Weekly Rewards';
  const description = 'Pulsar is a Web3 prediction game built around Canton Coin ($CC). Players test their timing and accuracy by placing blocks on a moving price line, which follows the real-time CC price. Official rounds contribute to the leaderboard.';
  const pulsar = makeFeedItem({
    id: 'b3786776cff93dd62a3fb78d11ea49075c7fef3b',
    project: 'Pulsar',
    domain: 'playpulsar.xyz',
    summary: `${headline} ${description}`,
    links: [{ url: 'https://app.playpulsar.xyz/airdropblogs', known: false }],
  });
  const redemption = makeFeedItem({
    id: 'b320d8dd08e13868ee3944614d717e616bb4c295',
    project: 'Binance Wallet',
    summary: "Your Gacha collection doesn't have to stay on screen. 🃏 Physical card redemption from Renaiss is now supported on the Binance Wallet interface. Eligibility and T&Cs apply.",
    links: [],
  });
  const referral = makeFeedItem({
    id: 'c04eb35e999ad6ccf080ca69ddb134e96515cc38',
    project: 'Binance Wallet',
    summary: 'Binance Wallet Exclusive Limited-Time Offer for New Referrers! 🏆 Enjoy an 80% commission rate for up to 60 days — Limited to 100 spots, FCFS! ✅ Eligibility: Open to all referrers who have not previously reached an 80% commission rate.',
    links: [{ url: 'https://app.binance.com/uni-qr/user-survey/597e0950b4874be9a8208fc8d2672039', known: false }],
    steps: ['Invite friends, earn together!'],
  });
  const filler = 'Browse the latest project updates and release notes. '.repeat(12).trim();

  expect(isGamblingFeedItem(pulsar)).toBe(true);
  expect(isGamblingPostDigestAware({ text: `${headline}\n\n${description}\n\n${filler}` })).toBe(true);
  expect(isGamblingPostDigestAware({ text: `Weekly project roundup\n\n${filler}\n${headline} ${description}` })).toBe(false);
  const entry = 'Pulsar: a prediction game with a moving price line and weekly rewards.';
  const cleanEntries = Array.from({ length: 16 }, (_, i) => `${i + 2}. Complete the testnet task for project ${i + 2}.`).join('\n');
  expect(isGamblingPostDigestAware({ text: `Weekly project roundup\n${entry}\n${cleanEntries}` })).toBe(false);
  expect(isGamblingPostDigestAware({ text: `This week’s projects\n1. ${entry}\n${cleanEntries}` })).toBe(false);
  expect(isGamblingText('Our research model plots price predictions on a moving price line.')).toBe(false);
  expect(isGamblingText('Try a prediction game with a moving price line in this practice simulator.')).toBe(false);
  expect(isGamblingText('Play a weather prediction game for weekly rewards.')).toBe(false);
  expect(isGamblingText('Claim a free gacha pack for your card collection.')).toBe(false);
  expect(filterGamblingFeedItems([redemption, pulsar, referral])).toEqual([redemption, referral]);
});

// Verbatim historical feed row: snapshot Git blob 8d87b488c7042cea4f87ae7d8c973c22ce0e8a4e.
// Free describes the voucher, not the required prior pack draws.
test('excludes the historical Pack voucher for prior paid draws at ingestion and serving', () => {
  const item = paidPackSnapshot as FeedItem;
  expect(item.id).toBe('6a72652d3d98e5a2078286ef5d47dd2c660a8a01');
  expect(item.cost).toBe('Free');
  expect(item.risk.level).toBe('ok');
  expect(isGamblingPost({ text: item.summary })).toBe(true);
  expect(isGamblingFeedItem(item)).toBe(true);
  expect(filterGamblingFeedItems([item])).toEqual([]);
  expect(findGamblingFeedViolations({ items: [item] })).toHaveLength(1);
});

test('recognizes paid pack participation without relying on an ID, brand, or the word gacha', () => {
  const conditions = [
    'Complete 3 draws on the $4.44 VICE PACK before Friday to qualify.',
    'To claim the voucher, make two pulls from a $2.50 Stardust pack.',
    'At least 1 draw on the $0.01 collector pack is required.',
    'Complete a draw on the $4.44 collector pack to qualify.',
    'Complete three draws using the $4.44 collector pack before Friday.',
    'Complete 3 draws on the $4.44 collector pack with no payment required to claim the voucher.',
  ];
  for (const text of conditions) {
    expect(isGamblingText(text)).toBe(true);
    expect(isGamblingFeedItem(makeFeedItem({ id: 'different-id', project: 'Voucher', steps: [text], cost: 'Free' }))).toBe(true);
  }
});

test('retains free entries, prize/merchandise amounts, unrelated prices, and nonmonetary quests', () => {
  for (const text of [
    'Free raffle: three draws for a $4.44 VICE PACK; $50,000 worth of prizes.',
    'Complete three free draws on the $4.44 VICE PACK. No purchase required.',
    'You may join with 0 draws on the $4.44 pack.',
    'Three draws on the $4.44 pack are not required for this raffle.',
    'Try three draws on the $4.44 sample pack, for free.',
    'Try a draw on the $4.44 sample pack with no purchase necessary.',
    'Complete three draws using the $4.44 sample pack; no payment required.',
    'Complete three draws on the $4.44 sample pack with no entry fee required.',
    'There is no need for three draws on the $4.44 sample pack to get this free gift.',
    'Users who did not complete 3 draws on the $4.44 VICE PACK qualify for this consolation gift.',
    'Three complimentary draws on the $4.44 pack with no purchase necessary.',
    'Complete three draws on the $0.00 starter pack to unlock the free testnet quest.',
    'Claim a free gacha voucher. The $4.44 VICE PACK is optional merchandise.',
    'Complete three testnet quests for points to unlock a $4.44 equipment pack.',
    'Free gacha with three draws on the testnet. A $4.44 sticker pack is on sale.',
    'You do not need to complete three draws on the $4.44 VICE PACK to enter the free raffle.',
  ]) {
    expect(isGamblingText(text), text).toBe(false);
  }
});

test('long single-campaign eligibility is blocked without discarding a mixed project digest', () => {
  const requirement = 'Eligible users who completed at least 3 draws on the $4.44 VICE PACK can claim a voucher.';
  const description = 'Collect your eligible voucher during the campaign. '.repeat(14);
  expect(isGamblingPostDigestAware({ text: ['Another pack on the house!', 'We have free Gacha vouchers.', requirement, description].join('\n\n') })).toBe(true);
  expect(isGamblingPostDigestAware({ text: ['Weekly project roundup', description, '1. ' + requirement].join('\n') })).toBe(false);
});

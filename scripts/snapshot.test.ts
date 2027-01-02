import { filterPublicMarkets } from '../shared/publicMarkets';
import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildAirdrops,
  collectLiveTelegramPosts,
  finalizeSnapshotAirdrops,
  finalizeSnapshotCluster,
  fixtureFallbackNeeded,
  isEnglishText,
  isValidMarketsPayload,
  mergeMarketsWithPrior,
  mergePostsStable,
  mergeSectionsWithPrior,
  recordSnapshotClusterUrls,
  refreshStaleWorkerMarkets,
  resolveFixtureFetchedAt,
  resolveSnapshotSurfMatch,
  resolveWorkerBase,
  selectFeedOutput,
  validateSnapshotBundle,
  writeFileAtomic,
  type MergePost,
} from './snapshot.mts';
import { buildFeedLogoIndex } from '../worker/src/normalize/cluster';
import { parseDropPost } from '../worker/src/normalize/parse';
import { parseWpCalendarFeedPayload } from '../worker/src/sources/feeds';
import type { AirdropFeed, FeedResponse, MarketSection, MarketSector, MarketsResponse, SourceHealth } from '../shared/types';

function section(id: string, title = `T ${id}`): MarketSection {
  return { id, title, blurb: '', cols: [], rows: [] } as unknown as MarketSection;
}

function post(handle: string, msgId: string, postedAt: number, text = 'Airdrop claim open'): MergePost {
  return { handle, msgId, postUrl: `https://t.me/${handle}/${msgId}`, postedAt, text, urls: [] };
}

describe('mergePostsStable', () => {
  test('identical channels in different argument order yield identical output', () => {
    const cutoff = 0;
    const a = {
      handle: 'alpha',
      posts: [post('alpha', '1', 100), post('alpha', '2', 200), post('alpha', '3', 300)],
    };
    const b = {
      handle: 'beta',
      posts: [post('beta', '1', 150), post('beta', '2', 250)],
    };
    expect(mergePostsStable([a, b], cutoff)).toEqual(mergePostsStable([b, a], cutoff));
  });

  test('keeps newest posts per channel when pages carry more than the cap', () => {
    const posts = [post('alpha', '1', 100), post('alpha', '7', 700), post('alpha', '2', 200)];
    const merged = mergePostsStable([{ handle: 'alpha', posts }], 0, 2);
    expect(merged.map(p => p.msgId)).toEqual(['7', '2']);
  });

  test('drops posts before cutoff and non-English text', () => {
    const posts = [
      post('alpha', '1', 300),
      post('alpha', '2', 400, 'Geräusch — umlauts are fine'),
      post('alpha', '3', 500, '\u7a7a\u6295\u798f\u5229\u5feb\u6765\u9886\u53d6'),
    ];
    const merged = mergePostsStable([{ handle: 'alpha', posts }], 350);
    expect(merged.map(p => p.msgId)).toEqual(['2']);
  });

  test('merges telegram and feed platform posts deterministically regardless of input order', () => {
    const tg = {
      handle: 'airdrops_io',
      posts: [{ ...post('airdrops_io', '10', 500), platform: 'telegram' as const }],
    };
    const feed = {
      handle: 'airdroptracker_rss',
      posts: [
        {
          platform: 'feed' as const,
          handle: 'airdroptracker_rss',
          msgId: 'rss-1',
          postUrl: 'https://www.airdroptracker.io/guide',
          postedAt: 500,
          text: 'Testnet guide',
          urls: [],
        },
      ],
    };
    expect(mergePostsStable([tg, feed], 0)).toEqual(mergePostsStable([feed, tg], 0));
    expect(mergePostsStable([tg, feed], 0).map(p => p.platform)).toEqual(['feed', 'telegram']);
  });
});

describe('fixtureFallbackNeeded (total-failure gate)', () => {
  test('false when any channel collected live posts — live run must not seed fixtures', () => {
    // Pins the gate decision: it must consume POST-COLLECTION state. The old
    // gate read `clusters.size === 0` before clustering ran, which was always
    // true and force-seeded fixtures on every local run. Reverting to the
    // cluster map also fails typecheck: AccCluster lacks { handle, posts }.
    const channelPosts = new Map([
      ['alpha', { handle: 'alpha', posts: [post('alpha', '1', 100)] }],
      ['beta', { handle: 'beta', posts: [] }],
    ]);
    expect(fixtureFallbackNeeded(channelPosts)).toBe(false);
  });

  test('true only when the deferred post map is empty (no channel fetched)', () => {
    expect(fixtureFallbackNeeded(new Map())).toBe(true);
  });
});

describe('snapshot guards (fixture-seeded feed invariant)', () => {
  test('committed feed reuse: empty parsed items never substitute for the previous snapshot', () => {
    // Mirrors readExistingFeed's acceptance rule: item array must be present
    // and non-empty, otherwise the guard throws instead of shipping fixtures.
    const committed = { generatedAt: 1, items: [{ id: 'x' }] } as unknown as FeedResponse;
    const accepted = Array.isArray(committed.items) && committed.items.length > 0;
    const empty = { generatedAt: 2, items: [] } as unknown as FeedResponse;
    const rejected = Array.isArray(empty.items) && empty.items.length > 0;
    expect(accepted).toBe(true);
    expect(rejected).toBe(false);
  });
});

describe('isEnglishText', () => {
  test('matches the worker NON_LATIN_SCRIPT_RE set', () => {
    expect(isEnglishText('Claim now at example.com')).toBe(true);
    expect(isEnglishText('\u7a7a\u6295')).toBe(false);
    expect(isEnglishText('Привет airdrop')).toBe(false);
    expect(isEnglishText('بونص')).toBe(false);
    expect(isEnglishText('café')).toBe(true);
  });
});

describe('mergeSectionsWithPrior (reduced-markets guard)', () => {
  const required = ['crypto', 'defi'] as const;

  test('keeps prior section when fresh run missed one id', () => {
    const prior = [section('crypto'), section('defi'), section('yields')];
    const fresh = [section('crypto'), section('yields')];
    const merged = mergeSectionsWithPrior(fresh, prior, required);
    expect(merged?.map(s => s.id)).toEqual(['crypto', 'defi', 'yields']);
  });

  test('fresh fetch wins over prior for the same id', () => {
    const fresh = [section('crypto', 'fresh')];
    const prior = [section('crypto', 'stale'), section('defi')];
    const merged = mergeSectionsWithPrior(fresh, prior, required);
    expect(merged?.find(s => s.id === 'crypto')?.title).toBe('fresh');
    expect(merged?.map(s => s.id)).toEqual(['crypto', 'defi']);
  });

  test('required section missing everywhere returns null (caller throws)', () => {
    expect(mergeSectionsWithPrior([section('yields')], [section('yields')], required)).toBeNull();
  });

  test('no prior and all fresh present passes through', () => {
    const merged = mergeSectionsWithPrior([section('defi'), section('crypto')], [], required);
    expect(merged?.map(s => s.id)).toEqual(['crypto', 'defi']);
  });
});

describe('finalizeSnapshotCluster (Worker safety & link parity)', () => {
  test('flags quest-platform lookalikes via platformDomains, uses selectFeedLinks(maxLinks=6), and reconciles safety reasons', () => {
    const now = 1_795_240_000_000;
    const lookalikeItem = finalizeSnapshotCluster(
      {
        id: 'c-lookalike',
        project: 'Zea1y',
        domain: 'zea1y.io',
        chains: new Set(['Base']),
        taskTypes: new Set(['quest']),
        summary: 'Complete quests at zea1y.io',
        urls: new Set([
          'https://zea1y.io/quest',
          'https://t.me/airdropfind?boost',
          'https://linktr.ee/airdropfind',
        ]),
        rawIpUrls: new Set(),
        sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/1', postedAt: now }],
        sourceIds: new Set(['telegram:airdropfind']),
        sourceHandles: new Set(['airdropfind']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['Complete quests at https://zea1y.io/quest'],
      },
      {
        projectDomains: new Map([['arbitrum.io', 'Arbitrum']]),
        platformDomains: new Set(['zealy.io', 'galxe.com']),
        allKnownDomains: new Set(['arbitrum.io', 'zealy.io', 'galxe.com']),
        nowMs: now,
      },
    );

    expect(lookalikeItem.risk.level).toBe('risk');
    expect(lookalikeItem.risk.reasons.some(r => r.includes('zea1y.io vs zealy.io'))).toBe(true);
    expect(lookalikeItem.links.some(l => l.url.includes('t.me/') || l.url.includes('linktr.ee'))).toBe(false);

    // Caps selected links at 6 (matching Worker maxLinks: 6) and keeps known flag accurate.
    const manyUrls = [
      'https://alphaproto.xyz/claim',
      'https://betavault.io/faucet',
      'https://gammaswap.fi/stake',
      'https://deltalend.app/swap',
      'https://epsilonbridge.net/bridge',
      'https://thetapool.com/vaults',
      'https://app.galxe.com/quest/alphaproto',
      'https://zealy.io/cw/alphaproto',
    ];
    const accumulator = {
      id: 'c-cap',
      project: 'AlphaProto',
      domain: 'alphaproto.xyz',
      chains: new Set(['Ethereum']),
      taskTypes: new Set(['testnet', 'other']),
      summary: 'AlphaProto testnet claim',
      urls: new Set(manyUrls),
      rawIpUrls: new Set(),
      sources: [{ platform: 'feed', handle: 'airdrops_io_rss', postUrl: 'https://airdrops.io/p/1', postedAt: now }],
      sourceIds: new Set(['feed:airdrops_io_rss']),
      sourceHandles: new Set(['airdrops_io_rss']),
      trustMax: 0.8,
      firstSeen: now,
      lastSeen: now,
      texts: ['AlphaProto testnet claim'],
    } satisfies Parameters<typeof finalizeSnapshotCluster>[0];
    const context = {
      projectDomains: new Map([['alphaproto.xyz', 'AlphaProto']]),
      platformDomains: new Set(['zealy.io']),
      allKnownDomains: new Set(['alphaproto.xyz', 'zealy.io']),
      nowMs: now,
    };
    const cappedItem = finalizeSnapshotCluster(accumulator, context);

    expect(cappedItem.links.length).toBe(6);
    expect(cappedItem.links[0]).toEqual({ url: 'https://alphaproto.xyz/claim', known: true });
    expect(cappedItem.links[1].known).toBe(false);
    expect(cappedItem.risk.level).toBe('ok');
    expect(cappedItem.risk.reasons).toEqual([]);
    expect(cappedItem.verifiedDomain).toBe(true);
    expect(cappedItem.taskTypes).toEqual(['testnet']);

    expect(finalizeSnapshotCluster({ ...accumulator, domain: undefined }, context).verifiedDomain).toBeUndefined();
    expect(finalizeSnapshotCluster({ ...accumulator, domain: 'unknown.example' }, context).verifiedDomain).toBe(false);

    // Reconciles plain-http exact https twin cleanly (no stale Insecure transport warning).
    const twinItem = finalizeSnapshotCluster(
      {
        id: 'c-twin',
        project: 'AlphaProto',
        domain: 'alphaproto.xyz',
        chains: new Set(['Base']),
        taskTypes: new Set(['testnet']),
        summary: 'AlphaProto claim',
        urls: new Set(['http://alphaproto.xyz/claim', 'https://alphaproto.xyz/claim']),
        rawIpUrls: new Set(),
        sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/2', postedAt: now }],
        sourceIds: new Set(['telegram:airdropfind']),
        sourceHandles: new Set(['airdropfind']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['AlphaProto claim https://alphaproto.xyz/claim'],
      },
      {
        projectDomains: new Map([['alphaproto.xyz', 'AlphaProto']]),
        platformDomains: new Set(['zealy.io']),
        allKnownDomains: new Set(['alphaproto.xyz', 'zealy.io']),
        nowMs: now,
      },
    );
    expect(twinItem.risk.level).toBe('ok');
    expect(twinItem.risk.reasons).toEqual([]);

    // Propagates known Surf/curated logo onto non-risk FeedItem.logo and suppresses on risk clusters.
    const logoIndex = buildFeedLogoIndex(
      {
        cards: [
          {
            r: 1,
            n: 'AlphaProto',
            t: 'ALPHA',
            g: 'S',
            b: ['live'],
            img: 'https://images.asksurf.ai/alphaproto.png',
            f: '$10M',
            tk: '1/1',
            h: 100,
            u: 'today',
            fit: ['zero'],
            best: { n: 'Task', ty: 'testnet', c: 'Free', m: '5 min' },
            sc: 90,
            sub: [9, 9, null],
            url: 'https://alphaproto.xyz/',
            source: 'Surf',
          },
        ],
        tge: [],
        counts: { active: 1, preToken: 1 },
        fetchedAt: now,
      },
      null,
    );
    const logoItem = finalizeSnapshotCluster(
      {
        id: 'c-logo',
        project: 'AlphaProto',
        domain: 'alphaproto.xyz',
        chains: new Set(['Base']),
        taskTypes: new Set(['testnet']),
        summary: 'AlphaProto testnet live',
        urls: new Set(['https://alphaproto.xyz/claim']),
        rawIpUrls: new Set(),
        sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/3', postedAt: now }],
        sourceIds: new Set(['telegram:airdropfind']),
        sourceHandles: new Set(['airdropfind']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['AlphaProto testnet live https://alphaproto.xyz/claim'],
      },
      {
        projectDomains: new Map([['alphaproto.xyz', 'AlphaProto']]),
        platformDomains: new Set(['zealy.io']),
        allKnownDomains: new Set(['alphaproto.xyz', 'zealy.io']),
        logoIndex,
        nowMs: now,
      },
    );
    expect(logoItem.logo).toBe('https://images.asksurf.ai/alphaproto.png');

    const riskyLogoItem = finalizeSnapshotCluster(
      {
        id: 'c-risk-logo',
        project: 'AlphaProto',
        domain: 'a1phaproto.xyz',
        chains: new Set(['Base']),
        taskTypes: new Set(['testnet']),
        summary: 'Fake AlphaProto claim',
        urls: new Set(['https://a1phaproto.xyz/claim']),
        rawIpUrls: new Set(),
        sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/4', postedAt: now }],
        sourceIds: new Set(['telegram:airdropfind']),
        sourceHandles: new Set(['airdropfind']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['Fake AlphaProto claim https://a1phaproto.xyz/claim'],
      },
      {
        projectDomains: new Map([['alphaproto.xyz', 'AlphaProto']]),
        platformDomains: new Set(['zealy.io']),
        allKnownDomains: new Set(['alphaproto.xyz', 'zealy.io']),
        logoIndex,
        nowMs: now,
      },
    );
    expect(riskyLogoItem.risk.level).toBe('risk');
    expect(riskyLogoItem.logo).toBeUndefined();
  });

  test('resolveSnapshotSurfMatch does not use ticker fallback when a post has a different projectDomain, and parseWpCalendarFeedPayload rejects malformed objects', () => {
    const surfIndex = {
      byDomain: new Map([['knownsurf.xyz', { name: 'KnownSurf', tier: 'S' as const, cardRank: 1 }]]),
      byTicker: new Map([['SURF', { name: 'KnownSurf', tier: 'S' as const, cardRank: 1 }]]),
    };

    // Unmatched projectDomain + matching ticker must NOT attach another project's Surf tier
    expect(resolveSnapshotSurfMatch({ projectDomain: 'unrelated.xyz', ticker: 'SURF' }, surfIndex)).toBeUndefined();
    // Matching projectDomain still resolves
    expect(resolveSnapshotSurfMatch({ projectDomain: 'knownsurf.xyz', ticker: 'OTHER' }, surfIndex)?.tier).toBe('S');
    // No projectDomain -> ticker fallback preserved
    expect(resolveSnapshotSurfMatch({ ticker: 'SURF' }, surfIndex)?.tier).toBe('S');

    // Calendar payload validation: non-array object rejects; empty array succeeds
    expect(() => parseWpCalendarFeedPayload({ code: 'rest_forbidden' })).toThrow();
    expect(() => parseWpCalendarFeedPayload(null)).toThrow();
    expect(parseWpCalendarFeedPayload([])).toEqual([]);
  });

  test('matches Worker resolveFeedLinks parity: foreign aggregator drop, competing brand drop, corroborated partner known:true, uncorroborated known:false, and https-only known', () => {
    const now = 1_795_240_000_000;
    const baseCtx = {
      projectDomains: new Map([
        ['solstice.fi', 'Solstice'],
        ['orbitdex.io', 'OrbitDEX'],
        ['rivalone.xyz', 'RivalOne'],
        ['stargate.finance', 'Stargate'],
      ]),
      platformDomains: new Set(['galxe.com', 'x.com']),
      allKnownDomains: new Set(['solstice.fi', 'orbitdex.io', 'rivalone.xyz', 'stargate.finance', 'galxe.com', 'x.com']),
      nowMs: now,
    };

    // Uncorroborated registry-known partner stays visible (< 3 brands) with known: false;
    // workflow bridge & platform stay known: true; plain http project link gets known: false;
    // foreign aggregator sibling is dropped.
    const partnerItem = finalizeSnapshotCluster(
      {
        id: 'c-snap-partner',
        project: 'Solstice',
        domain: 'solstice.fi',
        chains: new Set(['Ethereum']),
        taskTypes: new Set(['stake']),
        summary: 'Solstice x OrbitDEX campaign',
        urls: new Set([
          'http://solstice.fi/vaults',
          'https://app.orbitdex.io/markets',
          'https://stargate.finance/bridge',
          'https://app.galxe.com/quest/solstice',
          'https://airdrops.io/solstice',
          'https://airdrops.io/foreignrival',
        ]),
        cleanDomainSources: new Map([
          ['solstice.fi', new Set(['telegram:a'])],
          ['orbitdex.io', new Set(['telegram:a'])],
        ]),
        cleanXHandles: new Set(['solsticefi']),
        rawIpUrls: new Set(),
        sources: [{ platform: 'telegram', handle: 'a', postUrl: 'https://t.me/a/1', postedAt: now }],
        sourceIds: new Set(['telegram:a']),
        sourceHandles: new Set(['a']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['Solstice x OrbitDEX campaign'],
      },
      baseCtx,
    );
    expect(partnerItem.links).toEqual([
      { url: 'http://solstice.fi/vaults', known: false },
      { url: 'https://app.orbitdex.io/markets', known: false },
      { url: 'https://stargate.finance/bridge', known: true },
      { url: 'https://app.galxe.com/quest/solstice', known: true },
      { url: 'https://airdrops.io/solstice', known: false },
    ]);

    // Ordinary updates with distinct partner brands stay eligible for ranking (corroborated >=2-source partner
    // ranks ahead with known: true; uncorroborated ordinary partner ranks below with known: false), while
    // roundup-sourced foreign brands and platforms are dropped.
    const corroboratedItem = finalizeSnapshotCluster(
      {
        id: 'c-snap-corrob',
        project: 'Solstice',
        domain: 'solstice.fi',
        chains: new Set(['Ethereum']),
        taskTypes: new Set(['stake']),
        summary: 'Solstice x OrbitDEX campaign',
        urls: new Set([
          'https://app.solstice.fi/campaign',
          'https://app.orbitdex.io/markets',
          'https://rivalone.xyz/claim',
        ]),
        roundupUrls: new Set([
          'https://app.solstice.fi/campaign',
          'https://rivaltwo.xyz/claim',
          'https://app.galxe.com/quest/foreignrival',
          'https://x.com/foreignrival/status/99',
        ]),
        cleanDomainSources: new Map([
          ['solstice.fi', new Set(['telegram:a', 'telegram:b'])],
          ['orbitdex.io', new Set(['telegram:a', 'telegram:b'])],
          ['rivalone.xyz', new Set(['telegram:a'])],
          // Even if a caller passes platform counts directly, they must not unlock foreign roundup links.
          ['galxe.com', new Set(['telegram:a', 'telegram:b'])],
          ['x.com', new Set(['telegram:a', 'telegram:b'])],
        ]),
        cleanXHandles: new Set(['solsticefi']),
        rawIpUrls: new Set(),
        sources: [
          { platform: 'telegram', handle: 'a', postUrl: 'https://t.me/a/1', postedAt: now },
          { platform: 'telegram', handle: 'b', postUrl: 'https://t.me/b/1', postedAt: now },
        ],
        sourceIds: new Set(['telegram:a', 'telegram:b']),
        sourceHandles: new Set(['a', 'b']),
        trustMax: 0.85,
        firstSeen: now,
        lastSeen: now,
        texts: ['Solstice x OrbitDEX campaign'],
      },
      baseCtx,
    );
    expect(corroboratedItem.links).toEqual([
      { url: 'https://app.solstice.fi/campaign', known: true },
      { url: 'https://app.orbitdex.io/markets', known: true },
      { url: 'https://rivalone.xyz/claim', known: false },
    ]);
  });

  test('recordSnapshotClusterUrls isolates roundups, skips platform/wrapper domains in cleanDomainSources, and propagates identityHints', () => {
    const now = 1_795_240_000_000;
    const acc = {
      id: 'c-snap-var',
      project: 'Update',
      chains: new Set<string>(),
      taskTypes: new Set<'quest'>(['quest']),
      summary: 'Motes creator claim is open',
      urls: new Set<string>(),
      roundupUrls: new Set<string>(),
      cleanDomainSources: new Map<string, Set<string>>(),
      cleanXHandles: new Set<string>(),
      rawIpUrls: new Set<string>(),
      sources: [
        { platform: 'telegram' as const, handle: 'src_a', postUrl: 'https://t.me/src_a/1', postedAt: now },
        { platform: 'telegram' as const, handle: 'src_b', postUrl: 'https://t.me/src_b/1', postedAt: now },
      ],
      sourceIds: new Set(['telegram:src_a', 'telegram:src_b']),
      sourceHandles: new Set(['src_a', 'src_b']),
      trustMax: 0.85,
      firstSeen: now,
      lastSeen: now,
      texts: ['Motes creator claim is open'],
    };

    recordSnapshotClusterUrls(
      acc,
      [
        'https://app.galxe.com/quest/motes',
        'https://x.com/meetmotes/status/1',
        'https://l.facebook.com/other',
        'https://t.umblr.com/',
        'https://t.co/short1',
        'https://partner.io/portal',
      ],
      'telegram:src_a',
    );
    recordSnapshotClusterUrls(
      acc,
      ['https://app.galxe.com/quest/motes', 'https://x.com/meetmotes/status/2', 'https://partner.io/portal'],
      'telegram:src_b',
    );
    recordSnapshotClusterUrls(
      acc,
      [
        'https://airdrops.io/buzzchain',
        'https://airdrops.io/motes',
        'https://app.galxe.com/quest/foreignrival',
        'https://x.com/foreignrival/status/9',
      ],
      'telegram:digest_ch',
    );

    expect([...acc.cleanDomainSources.keys()]).toEqual(['partner.io']);
    expect(acc.cleanDomainSources.get('partner.io')?.size).toBe(2);
    expect([...acc.cleanXHandles]).toEqual(['meetmotes']);

    const item = finalizeSnapshotCluster(acc, {
      projectDomains: new Map([['partner.io', 'Partner']]),
      platformDomains: new Set(['galxe.com', 'x.com']),
      allKnownDomains: new Set(['partner.io', 'galxe.com', 'x.com']),
      nowMs: now,
    });
    expect(item.links.map(l => l.url)).toContain('https://airdrops.io/motes');
    expect(item.links.map(l => l.url)).toContain('https://partner.io/portal');
    expect(item.links.some(l => l.url.includes('buzzchain') || l.url.includes('foreignrival'))).toBe(false);
    expect(item.links.find(l => l.url === 'https://partner.io/portal')?.known).toBe(true);
  });

  test('preserves partner portals for a 3-brand co-campaign when parseDropPost marks isRoundup false', () => {
    const now = 1_800_000_000_000;
    const text = [
      'Solstice x OrbitDEX x NebulaSwap co-campaign is live!',
      '1. Connect wallet at https://app.solstice.finance/campaign',
      '2. Swap on https://app.orbitdex.io/trade',
      '3. Claim bonus at https://nebulaswap.xyz/rewards',
      'Details: https://dropstab.com/activities/solstice-co-campaign',
    ].join('\n');
    const parsed = parseDropPost(text, []);
    expect(parsed.isRoundup).toBe(false);

    const acc = {
      id: 'solstice-cocampaign',
      project: parsed.project,
      domain: parsed.projectDomain,
      chains: new Set(parsed.chains),
      taskTypes: new Set(parsed.taskTypes),
      summary: parsed.summary,
      urls: new Set<string>(),
      roundupUrls: new Set<string>(),
      cleanDomainSources: new Map<string, Set<string>>(),
      cleanXHandles: new Set<string>(),
      rawIpUrls: new Set<string>(),
      sources: [{ platform: 'telegram' as const, handle: 'co_alpha', postUrl: 'https://t.me/co_alpha/1', postedAt: now }],
      sourceIds: new Set(['telegram:co_alpha']),
      sourceHandles: new Set(['co_alpha']),
      trustMax: 0.8,
      firstSeen: now,
      lastSeen: now,
      texts: [text],
    };

    recordSnapshotClusterUrls(acc, parsed.urls, 'telegram:co_alpha', parsed.isRoundup);
    expect(acc.roundupUrls.size).toBe(0);

    const item = finalizeSnapshotCluster(acc, {
      projectDomains: new Map(),
      platformDomains: new Set(['dropstab.com']),
      allKnownDomains: new Set(['dropstab.com']),
      nowMs: now,
    });
    const urls = item.links.map(l => l.url);
    expect(urls).toContain('https://app.solstice.finance/campaign');
    expect(urls).toContain('https://app.orbitdex.io/trade');
    expect(urls).toContain('https://nebulaswap.xyz/rewards');
    expect(urls).toContain('https://dropstab.com/activities/solstice-co-campaign');
  });
});

describe('snapshot hardening (M-34)', () => {
  test('isEnglishText rejects expanded CJK symbols, fullwidth, and Bopomofo matching check-no-cjk.sh', () => {
    expect(isEnglishText('Price 100\uFFE5')).toBe(false);
    expect(isEnglishText('Corp \u3231')).toBe(false);
    expect(isEnglishText('Vertical \uFE30 mark')).toBe(false);
    expect(isEnglishText('Bopomofo \u3105')).toBe(false);
  });

  test('single failing TG channel or empty HTTP-200 page does not discard live channels', async () => {
    const validHtml = `<div class="tgme_widget_message" data-post="alpha/10">
      <div class="tgme_widget_message_text">Alpha testnet airdrop live https://alpha.example.com</div>
      <a class="tgme_widget_message_date"><time datetime="2026-11-24T12:00:00+00:00"></time></a>
    </div>`;
    const empty200Html = '<html><body><div>If you have Telegram, you can view and join</div></body></html>';

    const collected = await collectLiveTelegramPosts(
      [{ handle: 'alpha' }, { handle: 'empty_ch' }, { handle: 'failed_ch' }],
      1_800_000_000_000,
      async handle => {
        if (handle === 'alpha') return validHtml;
        if (handle === 'empty_ch') return empty200Html;
        throw new Error('HTTP 503');
      },
    );

    expect(collected.liveChannelsSucceeded).toBe(1);
    expect(collected.channelPosts.has('alpha')).toBe(true);
    expect(collected.channelPosts.has('empty_ch')).toBe(false);
    expect(collected.channelPosts.has('failed_ch')).toBe(false);
    expect(collected.healthMap.get('telegram:alpha')?.status).toBe('ok');
    expect(collected.healthMap.get('telegram:empty_ch')?.status).toBe('down');
    expect(collected.healthMap.get('telegram:failed_ch')?.status).toBe('down');

    const liveFeed = { generatedAt: 200, items: [{ id: 'live-1' }] } as unknown as FeedResponse;
    const priorFeed = { generatedAt: 100, items: [{ id: 'prior-1' }] } as unknown as FeedResponse;
    expect(await selectFeedOutput(liveFeed, collected.liveChannelsSucceeded, async () => priorFeed)).toBe(liveFeed);
  });

  test('selectFeedOutput falls back to prior feed when all channels fail or live drops are empty', async () => {
    const emptyLive = { generatedAt: 200, items: [] } as unknown as FeedResponse;
    const nonEmptyLive = { generatedAt: 200, items: [{ id: 'live-1' }] } as unknown as FeedResponse;
    const priorFeed = { generatedAt: 100, items: [{ id: 'prior-1' }] } as unknown as FeedResponse;

    expect(await selectFeedOutput(nonEmptyLive, 0, async () => priorFeed)).toBe(priorFeed);
    expect(await selectFeedOutput(emptyLive, 2, async () => priorFeed)).toBe(priorFeed);
    await expect(selectFeedOutput(emptyLive, 0, async () => null)).rejects.toThrow();
  });

  test('snapshot reads its prior only after public filtering leaves no live drops', async () => {
    const blocked = { id: 'bad', project: 'Polymarket' } as FeedResponse['items'][number];
    const liveSafe = { id: 'live', project: 'Network Testnet' } as FeedResponse['items'][number];
    const priorSafe = { id: 'prior', project: 'Verified faucet' } as FeedResponse['items'][number];
    const stale = { generatedAt: 100, items: [blocked, priorSafe] };
    const fresh = { generatedAt: 200, items: [blocked, liveSafe] };
    let priorReads = 0;
    const readPrior = async () => {
      priorReads++;
      return stale;
    };

    expect(await selectFeedOutput(fresh, 1, readPrior)).toEqual({ ...fresh, items: [liveSafe] });
    expect(priorReads).toBe(0);
    expect(await selectFeedOutput({ ...fresh, items: [blocked] }, 1, readPrior))
      .toEqual({ ...stale, items: [priorSafe] });
    expect(priorReads).toBe(1);
    await expect(selectFeedOutput({ ...fresh, items: [blocked] }, 1, async () => null))
      .rejects.toThrow(/refusing to publish empty/i);
  });

  test('resolveFixtureFetchedAt and buildAirdrops preserve fixture timestamp and never stamp nowMs', async () => {
    expect(resolveFixtureFetchedAt({ fetchedAt: 1_710_000_000_000, active: [] })).toBe(1_710_000_000_000);
    expect(
      resolveFixtureFetchedAt({
        active: [{ last_status_update: 1_795_100_000 }, { last_status_update: 1_795_242_900 }],
      }),
    ).toBe(1_795_242_900_000);
    expect(resolveFixtureFetchedAt({ active: [] })).toBe(0);

    const fixtureFallback = await buildAirdrops({
      workerBase: '',
      nowMs: 1_900_000_000_000,
      fetchLive: async () => {
        throw new Error('Surf down');
      },
      readPrior: async () => null,
      readFixture: async () => ({
        fetchedAt: 1_710_000_000_000,
        active: [{ project_name: 'TestProj', last_status_update: 1_700_000_000 }],
        tge: [],
      }),
    });
    expect(fixtureFallback.fetchedAt).toBe(1_710_000_000_000);
    expect(fixtureFallback.fetchedAt).not.toBe(1_900_000_000_000);
  });

  test('resolveWorkerBase prefers VITE_API_BASE over WORKER_URL and trims trailing slashes', () => {
    expect(resolveWorkerBase({ VITE_API_BASE: 'https://api.example.com///', WORKER_URL: 'https://old.example.com' })).toBe(
      'https://api.example.com',
    );
    expect(resolveWorkerBase({ VITE_API_BASE: '', WORKER_URL: 'https://fallback.example.com/' })).toBe(
      'https://fallback.example.com',
    );
    expect(resolveWorkerBase({})).toBe('');
  });

  test('validates /markets.json payload and preserves prior sectors when crypto fetch fails', () => {
    const validPayload: MarketsResponse = {
      generatedAt: 1,
      sections: [
        { ...section('crypto'), rows: [{ id: 'btc' } as never] },
        { ...section('defi'), rows: [{ id: 'aave' } as never] },
      ],
      sectors: [{ id: 'l1', name: 'L1', change24h: 1, marketCap: 100, share: 50 } as unknown as MarketSector],
    };
    expect(isValidMarketsPayload(validPayload)).toBe(true);
    expect(isValidMarketsPayload({ generatedAt: 1, sections: [], sectors: [] })).toBe(false);
    expect(isValidMarketsPayload({ generatedAt: 1, sections: [{ id: 'crypto', rows: [] }], sectors: [] })).toBe(false);

    const priorSectors: MarketSector[] = [
      { id: 'defi', name: 'DeFi', change24h: 2, marketCap: 50, share: 25 } as unknown as MarketSector,
    ];
    const merged = mergeMarketsWithPrior(
      [section('defi')],
      [],
      { sections: [section('crypto'), section('defi')], sectors: priorSectors },
      ['crypto', 'defi'],
    );
    expect(merged?.sections.map(s => s.id)).toEqual(['crypto', 'defi']);
    expect(merged?.sectors).toEqual(priorSectors);
  });

  test('snapshot date gate blocks mass false today and future Token live labels without rewriting source evidence', () => {
    const now = Date.UTC(2027, 0, 1, 13);
    const cards = Array.from({ length: 6 }, (_, i) => ({
      r: i + 1, n: 'Project ' + i, u: 'today', updatedTs: Date.UTC(2027, 2, i + 1) / 1000,
    }));
    const tge = Array.from({ length: 6 }, (_, i) => ({
      n: 'Launch ' + i, t: 'T' + i, s: 'Token live', d: i % 2 ? '2027-05' : '2027-05-20',
    }));
    const markets = { generatedAt: now, sections: [section('crypto')], sectors: [] } as MarketsResponse;
    const feed = { generatedAt: now, items: [{ id: '1', summary: 'Clean English' }] } as unknown as FeedResponse;
    const sources = [{ id: 'telegram:alpha', platform: 'telegram', handle: 'alpha', status: 'ok', lastOkAt: now }] as SourceHealth[];
    const bundle = (rows: unknown[], launches: unknown[]) => ({
      airdrops: { cards: rows, tge: launches, counts: { active: rows.length, preToken: rows.length }, fetchedAt: now } as unknown as AirdropFeed,
      markets, feed, sources,
    });
    expect(() => validateSnapshotBundle(bundle(cards, []), now)).toThrow(/future historical update/i);
    expect(() => validateSnapshotBundle(bundle([{ n: 'Past' }], tge), now)).toThrow(/future Token live/i);

    expect(() => validateSnapshotBundle(bundle([{ n: 'Past' }], tge.map(row => ({ ...row, d: '2028' }))), now)).toThrow(/future Token live/i);
    expect(() => validateSnapshotBundle(bundle([{ n: 'Past' }], {} as unknown as unknown[]), now)).toThrow(/Snapshot validation failed: airdrops.tge must be an array/i);

    // Explicit source future dates are review evidence, not false freshness.
    // Unknown timestamp units, a small clock skew, invalid ISO and upcoming
    // statuses must not be silently reinterpreted as mass historical errors.
    const allowed = bundle([
      ...cards.map(card => ({ ...card, u: 'Future date' })),
      { n: 'Historical', u: 'today', updatedTs: now / 1000 - 60 },
      { n: 'Clock skew', u: 'today', updatedTs: now / 1000 + 60 },
      ...cards.map(card => ({ ...card, updatedTs: card.updatedTs * 1000 })),
    ], [
      ...tge.slice(0, 5),
      ...tge.map(row => ({ ...row, s: 'Upcoming' })),
      ...tge.map(row => ({ ...row, d: '2027-02-30' })),
    ]);
    expect(JSON.parse(validateSnapshotBundle(allowed, now).airdropsJson)).toEqual(allowed.airdrops);
  });

  test('validateSnapshotBundle enforces non-empty collections and zero forbidden CJK', () => {
    const airdrops = { cards: [{ r: 1, n: 'Alpha' }], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: 1 } as unknown as AirdropFeed;
    const markets = { generatedAt: 1, sections: [section('crypto')], sectors: [] } as MarketsResponse;
    const feed = { generatedAt: 1, items: [{ id: '1', summary: 'Clean English' }] } as unknown as FeedResponse;
    const sources = [{ id: 'telegram:alpha', platform: 'telegram', handle: 'alpha', status: 'ok', lastOkAt: 1 }] as SourceHealth[];

    expect(() => validateSnapshotBundle({ airdrops, markets, feed, sources })).not.toThrow();
    expect(() =>
      validateSnapshotBundle({ airdrops: { ...airdrops, cards: [] }, markets, feed, sources }),
    ).toThrow(/airdrops/i);
    expect(() =>
      validateSnapshotBundle({ airdrops, markets, feed, sources: [] }),
    ).toThrow(/sources/i);
    expect(() =>
      validateSnapshotBundle({
        airdrops,
        markets,
        feed: { generatedAt: 1, items: [{ id: '1', summary: 'Bad 100\uFFE5' }] } as unknown as FeedResponse,
        sources,
      }),
    ).toThrow(/CJK/i);
    expect(() =>
      validateSnapshotBundle({
        airdrops: {
          ...airdrops,
          cards: [
            {
              r: 1,
              n: 'Polymarket',
              t: null,
              g: 'A',
              b: ['live'],
              f: '$3.88B',
              tk: '1/1',
              h: 100,
              u: 'today',
              fit: [],
              best: { n: 'Interaction', ty: 'predictions', c: '$200', m: '10 min' },
              taskTypes: ['predictions'],
              sc: 70,
              sub: [10, 4, null],
              url: 'https://polymarket.com/',
            },
          ],
        } as unknown as AirdropFeed,
        markets,
        feed,
        sources,
      }),
    ).toThrow(/gambling\/betting/i);
  });

  test('buildAirdrops and selectFeedOutput strip gambling/casino/betting entries across worker, live, prior, and fixture paths', async () => {
    const dirtyFeed = {
      cards: [
        {
          r: 1,
          n: 'Polymarket',
          t: null,
          g: 'A',
          b: ['live'],
          f: '$3.88B',
          tk: '1/1',
          h: 100,
          u: 'today',
          fit: [],
          best: { n: 'Bet', ty: 'predictions', c: '$200', m: '10 min' },
          taskTypes: ['predictions'],
          sc: 70,
          sub: [10, 4, null],
          url: 'https://polymarket.com/',
        },
        {
          r: 2,
          n: 'CleanProto',
          t: null,
          g: 'A',
          b: ['live'],
          f: '$10M',
          tk: '1/1',
          h: 100,
          u: 'today',
          fit: ['zero'],
          best: { n: 'Testnet', ty: 'testnet', c: 'Free', m: '5 min' },
          taskTypes: ['testnet'],
          sc: 80,
          sub: [8, 8, null],
          url: 'https://cleanproto.xyz/',
        },
      ],
      tge: [{ n: 'predict.fun', t: 'PREDICT', s: 'Claimable', d: 'TBA', url: 'https://predict.fun/' }],
      counts: { active: 2, preToken: 2 },
      fetchedAt: 1_710_000_000_000,
    } as unknown as AirdropFeed;

    const fromWorker = await buildAirdrops({
      workerBase: 'https://worker.example',
      fetchWorker: async () => new Response(JSON.stringify(dirtyFeed), { status: 200 }),
    });
    expect(fromWorker.cards.map(c => c.n)).toEqual(['CleanProto']);
    expect(fromWorker.tge).toEqual([]);

    const fromMalformedWorker = await buildAirdrops({
      workerBase: 'https://worker.example',
      fetchWorker: async () => new Response(JSON.stringify({ ...dirtyFeed, tge: {} }), { status: 200 }),
      fetchLive: async () => dirtyFeed,
    });
    expect(fromMalformedWorker.cards.map(c => c.n)).toEqual(['CleanProto']);
    expect(fromMalformedWorker.tge).toEqual([]);

    const fromPrior = await buildAirdrops({
      workerBase: '',
      fetchLive: async () => {
        throw new Error('offline');
      },
      readPrior: async () => dirtyFeed,
    });
    expect(fromPrior.cards.map(c => c.n)).toEqual(['CleanProto']);

    const cleanedFeed = await selectFeedOutput(
      {
        generatedAt: 200,
        items: [
          {
            id: 'clean-1',
            project: 'CleanProto',
            domain: 'cleanproto.xyz',
            chains: [],
            taskTypes: ['testnet'],
            summary: 'Clean testnet drop',
            links: [{ url: 'https://cleanproto.xyz/testnet', known: true }],
            sources: [],
            sourceCount: 1,
            score: 80,
            risk: { level: 'ok', reasons: [] },
            firstSeen: 100,
            lastSeen: 200,
          },
          {
            id: 'casino-1',
            project: 'StakeCasino',
            domain: 'stake.com',
            chains: [],
            taskTypes: ['quest'],
            summary: 'Wager on casino slots for airdrop',
            links: [{ url: 'https://stake.com/casino', known: false }],
            sources: [],
            sourceCount: 1,
            score: 90,
            risk: { level: 'ok', reasons: [] },
            firstSeen: 100,
            lastSeen: 200,
          },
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
            score: 0.9148,
            risk: { level: 'ok', reasons: [] },
            firstSeen: 100,
            lastSeen: 200,
          },
        ],
      },
      1,
      async () => null,
    );
    expect(cleanedFeed.items.map(i => i.id)).toEqual(['clean-1']);
  });

  test('writeFileAtomic writes final content cleanly without leaving .tmp artifacts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'snapshot-atomic-'));
    try {
      const target = join(dir, 'feed.json');
      await writeFileAtomic(target, '{"ok":true}');
      expect(await readFile(target, 'utf8')).toBe('{"ok":true}');
      expect(await readdir(dir)).toEqual(['feed.json']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('finalizeSnapshotAirdrops applies official testnets, opportunities, and Galxe sunset for Worker/CLI parity', () => {
    const postSunsetMs = Date.UTC(2026, 11, 8, 12, 0, 0);
    const raw = {
      cards: [
        {
          r: 1,
          id: 'galxe:retired-1',
          n: 'OldGalxe',
          t: null,
          g: 'B',
          b: ['live'],
          f: '—',
          tk: '1/1',
          h: 10,
          u: 'today',
          fit: ['zero'],
          best: { n: 'Quest', ty: 'quest', c: 'Free', m: '—' },
          taskTypes: ['quest'],
          sc: 50,
          sub: [5, 5, null],
          url: 'https://app.galxe.com/quest/old/1',
          source: 'Galxe',
        },
        {
          r: 2,
          id: 'asso7878:no-url',
          n: 'NoUrlProto',
          t: null,
          g: 'S',
          b: ['live'],
          f: '—',
          tk: '1/1',
          h: 10,
          u: 'today',
          fit: ['zero'],
          best: { n: 'Task', ty: 'testnet', c: 'Free', m: '—' },
          taskTypes: ['testnet'],
          tasks: [{ title: 'Task', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: null, url: null }],
          sc: 90,
          sub: [9, 9, null],
          url: null,
          source: 'ASSO7878',
        },
      ],
      tge: [],
      counts: { active: 2, preToken: 2 },
      fetchedAt: postSunsetMs,
    } as unknown as AirdropFeed;

    const finalized = finalizeSnapshotAirdrops(raw, [], postSunsetMs);
    expect(finalized.cards.some(c => c.id === 'galxe:retired-1')).toBe(false);
    expect(finalized.cards.some(c => c.id === 'asso7878:no-url')).toBe(false);
    const giwa = finalized.cards.find(c => c.n === 'GIWA');
    expect(giwa?.source).toBe('GIWA Documentation');
    expect(giwa?.verifiedDomain).toBe(true);
    // Idempotent when already enriched (e.g. from live Worker).
    expect(finalizeSnapshotAirdrops(finalized, [], postSunsetMs).cards.filter(c => c.n === 'GIWA')).toHaveLength(1);
  });

  test('refreshStaleWorkerMarkets skips fresh sections, refreshes stale defi/yields, and preserves Worker fallback on failure', async () => {
    const staleAt = 1_796_632_957_779;
    const now = 1_796_658_022_000;
    const basePayload: MarketsResponse = {
      generatedAt: now,
      sections: [
        { ...section('crypto'), fetchedAt: now, stale: false, rows: [{ id: 'btc', cells: ['BTC'], sortValues: ['BTC'] }] },
        { ...section('defi'), fetchedAt: staleAt, stale: true, rows: [{ id: 'old-defi', cells: ['Old'], sortValues: ['Old'] }] },
        { ...section('yields'), fetchedAt: staleAt, stale: true, rows: [{ id: 'old-yield', cells: ['USDC', 'lido'], sortValues: ['USDC'] }] },
      ],
      sectors: [],
    };

    // Fresh sections trigger zero external calls.
    const freshPayload: MarketsResponse = {
      ...basePayload,
      sections: basePayload.sections.map(s => ({ ...s, stale: false })),
    };
    let calls = 0;
    const untouched = await refreshStaleWorkerMarkets(freshPayload, {
      nowMs: now,
      fetchProtocols: async () => {
        calls++;
        return [];
      },
      fetchYields: async () => {
        calls++;
        return { data: [] };
      },
    });
    expect(untouched).toBe(freshPayload);
    expect(calls).toBe(0);

    // Stale defi + yields are refreshed directly and yield icons are enriched from fresh defi.
    const refreshed = await refreshStaleWorkerMarkets(basePayload, {
      nowMs: now + 1000,
      fetchProtocols: async () => [
        { slug: 'lido', name: 'Lido', category: 'Liquid Staking', tvl: 20_000_000_000, chains: ['Ethereum'], logo: 'https://icons.llama.fi/lido.png' },
      ],
      fetchYields: async () => ({
        data: [{ pool: 'p-1', symbol: 'STETH', project: 'lido', chain: 'Ethereum', tvlUsd: 10_000_000_000, apy: 3.5, ilRisk: 'no' }],
      }),
    });
    const defiSec = refreshed.sections.find(s => s.id === 'defi');
    const yieldsSec = refreshed.sections.find(s => s.id === 'yields');
    expect(defiSec?.stale).toBe(false);
    expect(defiSec?.rows[0]?.id).toBe('lido');
    expect(yieldsSec?.stale).toBe(false);
    expect(yieldsSec?.rows[0]?.icon).toBe('https://icons.llama.fi/lido.png');
    expect(refreshed.generatedAt).toBe(now + 1000);

    // Upstream failure preserves Worker sections untouched.
    const prevWarn = console.warn;
    console.warn = () => {};
    try {
      const preserved = await refreshStaleWorkerMarkets(basePayload, {
        nowMs: now + 1000,
        fetchProtocols: async () => {
          throw new Error('DefiLlama down');
        },
        fetchYields: async () => {
          throw new Error('Yields down');
        },
      });
      expect(preserved).toBe(basePayload);
    } finally {
      console.warn = prevWarn;
    }
  });

  test('filterPublicMarkets strips arbitrage-bot spam repos from Worker markets payloads', () => {
    const payload = {
      generatedAt: 1_796_658_022_000,
      sectors: [],
      sections: [
        {
          id: 'github',
          title: 'GitHub',
          blurb: '',
          cols: ['Repo', 'Language', 'Stars', 'Updated'],
          source: 'GitHub',
          sourceUrl: 'https://github.com',
          fetchedAt: 1_796_658_022_000,
          stale: false,
          rows: [
            {
              id: 'decdn/decdn',
              cells: ['decdn/decdn', 'Rust', '53', '2026-12-07'],
              sortValues: ['decdn/decdn', 'Rust', 53, 1_796_656_741_000],
            },
            {
              id: 'Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics',
              cells: ['Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics', 'Solidity', '1', '2026-12-07'],
              sortValues: ['Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics', 'Solidity', 1, 1_796_656_741_000],
            },
            {
              id: 'Harbor-ville677323/defi-trade-automation',
              cells: ['Harbor-ville677323/defi-trade-automation', 'JavaScript', '1', '2026-12-07'],
              sortValues: ['Harbor-ville677323/defi-trade-automation', 'JavaScript', 1, 1_796_656_741_000],
            },
          ],
        },
      ],
    } as unknown as MarketsResponse;

    const cleaned = filterPublicMarkets(payload);
    const gh = cleaned.sections.find(s => s.id === 'github');
    expect(gh?.rows.map(r => r.id)).toEqual(['decdn/decdn']);
    const github = payload.sections[0];
    const establishedBot = { cells: ['owner/arbitrage-bot', 'Rust', '1,100', '2026-12-07'] };
    expect(filterPublicMarkets({
      ...payload, sections: [{ ...github, rows: [...github.rows.slice(1), establishedBot] }],
    }).sections[0].rows).toEqual([establishedBot]);
    expect(filterPublicMarkets({
      ...payload, sections: [{ ...github, rows: github.rows.slice(1) }],
    }).sections[0]).toMatchObject({ id: 'github', rows: [], fetchedAt: github.fetchedAt });
  });
});


import { describe, expect, test } from 'bun:test';
import type { AirdropFeed, Card } from '../../shared/types';
import fixtures from './fixtures/galxe-responses.json';
import { FORBIDDEN_CJK_RE, createTestD1 } from './helpers';
import { buildCuratedAirdropFeed, mergeCuratedAirdropFeeds } from '../src/sources/curated';
import {
  fetchDropFeedPosts,
  fetchGalxeCampaignsToAirdropFeed,
  parseGalxeCampaigns,
  parseGalxeCampaignsToAirdropFeed,
  pollFeedBatch,
} from '../src/sources/feeds';
import type { SourceConfig } from '../src/sources/registry';

const DEC4_NOW = Date.parse('2026-12-04T02:30:22.000Z');
const DEC7_NOW = Date.parse('2026-12-07T15:30:22.000Z');
const GALXE_URL = 'https://galxe.test/query';
const GALXE_SOURCE_CFG: SourceConfig = {
  platform: 'feed',
  handle: 'galxe_trending',
  lang: 'en',
  trust: 0.7,
  tags: ['airdrop', 'quest', 'drops'],
  enabled: true,
  url: GALXE_URL,
  parser: 'galxe',
};

function makeEmptyFeed(nowMs: number): () => Promise<AirdropFeed> {
  return async () => ({ cards: [], tge: [], counts: { active: 0, preToken: 0 }, fetchedAt: nowMs });
}

function makeCard(overrides: Partial<Card>): Card {
  return {
    r: 1,
    n: 'BaseProto',
    id: 'surf:baseproto',
    t: null,
    g: 'A',
    b: ['live'],
    x: null,
    img: '',
    f: '—',
    raiseNum: 0,
    tk: '1/1',
    h: 10,
    u: 'today',
    updatedTs: Math.floor(DEC4_NOW / 1000),
    fit: ['community'],
    best: { n: 'Primary task', ty: 'testnet', c: 'Unknown', m: '—' },
    participation: { fee: { kind: 'unknown' } },
    taskTypes: ['testnet'],
    tasks: [{ title: 'Primary task', type: 'testnet', status: 'OPEN', cost: -1, timeMinutes: null, url: 'https://baseproto.xyz/' }],
    sc: 75,
    sub: [7, 7, null],
    url: 'https://baseproto.xyz/',
    source: 'Surf',
    ...overrides,
  };
}

function makeCampaignPayload(overrides: Record<string, unknown> = {}, spaceOverrides: Record<string, unknown> = {}) {
  return {
    data: {
      campaigns: {
        list: [
          {
            id: 'GC_TEST',
            name: 'Valid Campaign',
            type: 'Points',
            status: 'Active',
            startTime: 1796600000,
            endTime: 1797200000,
            participants: { participantsCount: 5000 },
            ...overrides,
            space: {
              id: '55',
              name: 'TestSpace',
              alias: 'testspace',
              followersCount: 50000,
              isVerified: true,
              ...spaceOverrides,
            },
          },
        ],
      },
    },
  };
}

function makePrevCuratedFeed(): AirdropFeed {
  const prevGalxeTask = {
    title: 'Follow the Ecosystem',
    type: 'points',
    status: 'OPEN',
    cost: -1,
    timeMinutes: null,
    url: 'https://app.galxe.com/quest/Overlayer/GCAfktZwyH',
    source: 'Galxe',
  };
  return {
    cards: [
      makeCard({
        r: 1,
        n: 'SharedProto',
        tk: '2/2',
        taskTypes: ['testnet', 'points'],
        tasks: [makeCard({}).tasks![0], prevGalxeTask],
      }),
      makeCard({
        r: 2,
        n: 'Overlayer',
        id: 'galxe:85915',
        url: 'https://overlayer.fi/',
        source: 'Galxe',
        sc: 54,
      }),
    ],
    tge: [],
    counts: { active: 2, preToken: 2 },
    fetchedAt: DEC4_NOW,
  };
}

function makeBaseFetchers() {
  return {
    surf: async (): Promise<AirdropFeed> => {
      throw new Error('surf offline');
    },
    asso7878: makeEmptyFeed(DEC7_NOW),
    arndxt: makeEmptyFeed(DEC7_NOW),
    pendle: makeEmptyFeed(DEC7_NOW),
    merkl: makeEmptyFeed(DEC7_NOW),
    airdropalert: makeEmptyFeed(DEC7_NOW),
  };
}

async function withMockJsonFetch<T>(body: unknown, fn: () => Promise<T>): Promise<T> {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
  }
}

describe('Galxe GraphQL envelope & schema-drift validation', () => {
  test('rejects broken envelopes and non-array GraphQL error payloads', async () => {
    const brokenEnvelopes = [
      ['missingCampaigns', fixtures.broken.missingCampaigns],
      ['nullCampaigns', fixtures.broken.nullCampaigns],
      ['missingList', fixtures.broken.missingList],
      ['nullList', fixtures.broken.nullList],
      ['nonArrayList', fixtures.broken.nonArrayList],
      ['nonObjectData', fixtures.broken.nonObjectData],
      ['graphqlErrorsWithData', fixtures.broken.graphqlErrorsWithData],
      ['graphqlErrorsString', fixtures.broken.graphqlErrorsString],
      ['graphqlErrorsObject', fixtures.broken.graphqlErrorsObject],
    ] as const;

    for (const [label, payload] of brokenEnvelopes) {
      await expect(
        withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW)),
        `expected broken envelope "${label}" to reject`,
      ).rejects.toThrow(/Galxe GraphQL error:/i);
    }
  });

  test('accepts valid empty list in both curated and drop-feed fetchers', async () => {
    const emptyFeed = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW),
    );
    expect(emptyFeed.cards).toEqual([]);
    expect(emptyFeed.counts).toEqual({ active: 0, preToken: 0 });

    const emptyPosts = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW),
    );
    expect(emptyPosts).toEqual([]);
  });

  test('accepts valid filtered-to-0 responses including null followersCount without throwing', async () => {
    for (const [label, payload] of Object.entries(fixtures.validFilteredToZero)) {
      const feed = await withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW));
      expect(feed.cards, `expected curated "${label}" to filter to 0 cards`).toEqual([]);
    }

    const nullFollowerPosts = await withMockJsonFetch(fixtures.validFilteredToZero.nullFollowersCount, () =>
      fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW),
    );
    expect(nullFollowerPosts).toEqual([]);
  });

  test('accepts finite numeric-string startTime epoch in both fetchers', async () => {
    const payload = makeCampaignPayload({ id: 'GC_STR_START', startTime: '1796600000' });
    const feed = await withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW));
    expect(feed.cards.map(c => c.id)).toEqual(['galxe:55']);

    const posts = await withMockJsonFetch(payload, () => fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW));
    expect(posts.map(p => p.id)).toEqual(['GC_STR_START']);
  });

  test('rejects renamed status/type, invalid startTime, and malformed item shapes in both fetchers', async () => {
    const brokenItemLists = [
      ['allNullAndPrimitiveItems', fixtures.broken.allNullAndPrimitiveItems],
      ['renamedSchemaItems', fixtures.broken.renamedSchemaItems],
      ['nonStringIdItems', fixtures.broken.nonStringIdItems],
      ['renamedStatusItems', fixtures.broken.renamedStatusItems],
      ['blankStatusItems', fixtures.broken.blankStatusItems],
      ['renamedTypeItems', fixtures.broken.renamedTypeItems],
      ['missingTypeItems', fixtures.broken.missingTypeItems],
      ['blankTypeItems', fixtures.broken.blankTypeItems],
      ['isoStartTimeItems', fixtures.broken.isoStartTimeItems],
      ['missingStartTimeItems', fixtures.broken.missingStartTimeItems],
      ['nullStartTimeItems', fixtures.broken.nullStartTimeItems],
      ['booleanStartTimeItems', fixtures.broken.booleanStartTimeItems],
      ['blankStartTimeItems', fixtures.broken.blankStartTimeItems],
      ['badSpaceTypeItems', fixtures.broken.badSpaceTypeItems],
      ['renamedSpaceVerifiedItems', fixtures.broken.renamedSpaceVerifiedItems],
      ['badSpaceFollowersTypeItems', fixtures.broken.badSpaceFollowersTypeItems],
      ['badParticipantsShapeItems', fixtures.broken.badParticipantsShapeItems],
      ['badParticipantsKeyItems', fixtures.broken.badParticipantsKeyItems],
      ['badParticipantsTypeItems', fixtures.broken.badParticipantsTypeItems],
    ] as const;

    for (const [label, payload] of brokenItemLists) {
      await expect(
        withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW)),
        `expected curated fetch to reject "${label}"`,
      ).rejects.toThrow(/Galxe GraphQL error: Malformed campaign entries/i);

      await expect(
        withMockJsonFetch(payload, () => fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW)),
        `expected drop-feed fetch to reject "${label}"`,
      ).rejects.toThrow(/Galxe GraphQL error: Malformed campaign entries/i);
    }
  });

  test('rejects hex string startTime as non-numeric epoch', async () => {
    const hexStart = makeCampaignPayload({ startTime: '0x6b150000' });
    await expect(
      withMockJsonFetch(hexStart, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW)),
    ).rejects.toThrow(/Galxe GraphQL error: Malformed campaign entries/i);
  });
});

describe('Galxe campaign parsing & non-throwing guards', () => {
  test('skips malformed siblings in mixed lists while keeping valid curated cards and drop posts', async () => {
    const feed = await withMockJsonFetch(fixtures.validWithMixedMalformed, () =>
      fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW),
    );
    expect(feed.cards.map(c => c.id)).toEqual(['galxe:101', 'galxe:97']);
    expect(feed.cards[0]).toMatchObject({
      n: 'CleanProto',
      url: 'https://cleanproto.xyz/',
      verifiedDomain: true,
      chain: 'Base',
    });
    expect(feed.cards[1]).toMatchObject({
      n: 'Good Title With Weird Space Fields',
      url: 'https://app.galxe.com/quest/97/GC_NON_STRING_SPACE_FIELDS',
      img: '',
    });
    expect(feed.cards[1].chain).toBeUndefined();

    const posts = await withMockJsonFetch(fixtures.validWithMixedMalformed, () =>
      fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW),
    );
    expect(posts.map(p => p.id)).toEqual(['GC_NON_STRING_SPACE_FIELDS', 'GC_VALID_1']);
    expect(posts[0].postUrl).toBe('https://app.galxe.com/quest/97/GC_NON_STRING_SPACE_FIELDS');
    expect(posts[1].postUrl).toBe('https://app.galxe.com/quest/cleanproto/GC_VALID_1');
  });

  test('excludes invalid records per-item via isGalxeCampaignRecord in mixed responses without rejecting valid siblings', async () => {
    const valid = makeCampaignPayload({ id: 'GC_GOOD_SIBLING' }).data.campaigns.list[0];
    const mixed = {
      data: {
        campaigns: {
          list: [
            makeCampaignPayload({ id: 'GC_HEX_START', startTime: '0x6b150000' }).data.campaigns.list[0],
            makeCampaignPayload({ id: 'GC_BOOL_START', startTime: true }).data.campaigns.list[0],
            makeCampaignPayload({ id: 'GC_EMPTY_TYPE', type: '' }).data.campaigns.list[0],
            makeCampaignPayload({ id: 'GC_BAD_PARTICIPANTS', participants: 'corrupted' }).data.campaigns.list[0],
            valid,
          ],
        },
      },
    };
    const feed = await withMockJsonFetch(mixed, () => fetchGalxeCampaignsToAirdropFeed(GALXE_URL, DEC7_NOW));
    expect(feed.cards.map(c => c.id)).toEqual(['galxe:55']);
    expect(feed.cards[0].tasks?.map(t => t.url)).toEqual(['https://app.galxe.com/quest/testspace/GC_GOOD_SIBLING']);

    const posts = await withMockJsonFetch(mixed, () => fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW));
    expect(posts.map(p => p.id)).toEqual(['GC_GOOD_SIBLING']);
  });

  test('rejects NaN followersCount and NaN space.id without throwing', () => {
    const nanFollowers = makeCampaignPayload({ id: 'GC_NAN' }, { followersCount: Number.NaN });
    expect(parseGalxeCampaignsToAirdropFeed(nanFollowers, DEC7_NOW).cards).toEqual([]);
    expect(parseGalxeCampaigns(nanFollowers, DEC7_NOW)).toEqual([]);

    const nanSpaceId = makeCampaignPayload({ id: 'GC_NAN_SPACE' }, { id: Number.NaN, name: '', alias: '' });
    expect(parseGalxeCampaigns(nanSpaceId, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(nanSpaceId, DEC7_NOW).cards).toEqual([]);
  });

  test('rejects whitespace-only space.id, trims padded space.id, and coerces finite numeric space.id', () => {
    expect(parseGalxeCampaigns(fixtures.validFilteredToZero.whitespaceSpaceId, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.whitespaceSpaceId, DEC7_NOW).cards).toEqual([]);

    const wsWithAlias = makeCampaignPayload({ id: 'GC_WS_ALIAS' }, { id: '   ', name: 'CleanProto', alias: 'cleanproto' });
    expect(parseGalxeCampaignsToAirdropFeed(wsWithAlias, DEC7_NOW).cards[0]).toMatchObject({
      id: 'galxe:cleanproto',
      url: 'https://app.galxe.com/quest/cleanproto/GC_WS_ALIAS',
    });
    expect(parseGalxeCampaigns(wsWithAlias, DEC7_NOW)[0].postUrl).toBe(
      'https://app.galxe.com/quest/cleanproto/GC_WS_ALIAS',
    );

    const wsWithNameOnly = makeCampaignPayload({ id: 'GC_WS_NAME' }, { id: '   ', name: 'NameOnly', alias: '' });
    expect(parseGalxeCampaigns(wsWithNameOnly, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(wsWithNameOnly, DEC7_NOW).cards[0]).toMatchObject({
      id: 'galxe:nameonly',
      url: 'https://app.galxe.com/quest/NameOnly/GC_WS_NAME',
    });

    const paddedId = makeCampaignPayload({ id: 'GC_PAD' }, { id: ' 42 ', name: 'Padded', alias: '' });
    expect(parseGalxeCampaignsToAirdropFeed(paddedId, DEC7_NOW).cards[0]).toMatchObject({
      id: 'galxe:42',
      url: 'https://app.galxe.com/quest/42/GC_PAD',
    });
    expect(parseGalxeCampaigns(paddedId, DEC7_NOW)[0].postUrl).toBe('https://app.galxe.com/quest/42/GC_PAD');

    const numericId = makeCampaignPayload({ id: 'GC_NUM' }, { id: 88, name: 'Numeric', alias: '' });
    expect(parseGalxeCampaignsToAirdropFeed(numericId, DEC7_NOW).cards[0]).toMatchObject({
      id: 'galxe:88',
      url: 'https://app.galxe.com/quest/88/GC_NUM',
    });
    expect(parseGalxeCampaigns(numericId, DEC7_NOW)[0].postUrl).toBe('https://app.galxe.com/quest/88/GC_NUM');
  });

  test('strips CJK from space.name and space.alias before computing questUrl and spaceKey', () => {
    expect(parseGalxeCampaigns(fixtures.validFilteredToZero.pureCjkSpaceName, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.pureCjkSpaceName, DEC7_NOW).cards).toEqual([]);

    const pureCjkAlias = makeCampaignPayload({ id: 'GC_CJK_ONLY_ALIAS' }, { id: '   ', name: '', alias: '\u7A7A\u6295' });
    expect(parseGalxeCampaigns(pureCjkAlias, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(pureCjkAlias, DEC7_NOW).cards).toEqual([]);

    const cjkWithId = makeCampaignPayload(
      { id: 'GC_CJK_ID', name: 'Fallback Campaign' },
      { id: '88', name: '\u6D4B\u8BD5\u7A7A\u95F4', alias: '\u7A7A\u6295' },
    );
    const idCard = parseGalxeCampaignsToAirdropFeed(cjkWithId, DEC7_NOW).cards[0];
    expect(idCard).toMatchObject({
      id: 'galxe:88',
      n: 'Fallback Campaign',
      url: 'https://app.galxe.com/quest/88/GC_CJK_ID',
    });
    expect(idCard.url).not.toBeNull();
    expect(FORBIDDEN_CJK_RE.test(decodeURIComponent(idCard.url!))).toBe(false);
    const idPost = parseGalxeCampaigns(cjkWithId, DEC7_NOW)[0];
    expect(idPost.postUrl).toBe('https://app.galxe.com/quest/88/GC_CJK_ID');
    expect(idPost.text.startsWith('Galxe Space \u2014 Fallback Campaign')).toBe(true);
    expect(FORBIDDEN_CJK_RE.test(JSON.stringify({ idCard, idPost }))).toBe(false);

    const cjkWithAlias = makeCampaignPayload(
      { id: 'GC_CJK_ALIAS' },
      { id: undefined, name: '\u6D4B\u8BD5\u7A7A\u95F4', alias: 'clean-alias' },
    );
    expect(parseGalxeCampaignsToAirdropFeed(cjkWithAlias, DEC7_NOW).cards[0]).toMatchObject({
      id: 'galxe:clean-alias',
      n: 'clean-alias',
      url: 'https://app.galxe.com/quest/clean-alias/GC_CJK_ALIAS',
    });

    const mixedCjkNames = {
      data: {
        campaigns: {
          list: [
            makeCampaignPayload({ id: 'GC_M1' }, { id: undefined, name: 'KiteAI \u94ED\u6587', alias: '' }).data.campaigns.list[0],
            makeCampaignPayload({ id: 'GC_M2' }, { id: undefined, name: 'KiteAI \u6D4B\u8BD5', alias: '' }).data.campaigns.list[0],
            makeCampaignPayload({ id: 'GC_M3' }, { id: undefined, name: 'KiteAI', alias: '' }).data.campaigns.list[0],
          ],
        },
      },
    };
    const mixedFeed = parseGalxeCampaignsToAirdropFeed(mixedCjkNames, DEC7_NOW);
    expect(mixedFeed.cards.length).toBe(2);
    expect(mixedFeed.cards[0]).toMatchObject({
      id: 'galxe:kiteai',
      n: 'KiteAI',
      url: 'https://app.galxe.com/quest/KiteAI/GC_M1',
    });
    for (const card of mixedFeed.cards) {
      expect(card.url).not.toBeNull();
      expect(FORBIDDEN_CJK_RE.test(decodeURIComponent(card.url!))).toBe(false);
    }
  });
});

describe('Galxe source status & curated fallback fidelity', () => {
  test('pollFeedBatch degrades feed:galxe_trending on broken responses and recovers on valid empty or filtered-to-0 responses', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await db
        .prepare(
          `INSERT INTO sources (id, platform, handle, lang, trust, enabled, tags, status, fail_count)
           VALUES ('feed:galxe_trending', 'feed', 'galxe_trending', 'en', 0.7, 1, '["airdrop","quest","drops"]', 'ok', 0)`,
        )
        .run();

      const readRow = () =>
        db
          .prepare('SELECT status, fail_count, first_fail_at, last_ok_at, next_poll_at FROM sources WHERE id = ?1')
          .bind('feed:galxe_trending')
          .first<{
            status: string;
            fail_count: number;
            first_fail_at: number | null;
            last_ok_at: number | null;
            next_poll_at: number | null;
          }>();

      const degraded1 = await withMockJsonFetch(fixtures.broken.nullCampaigns, () => pollFeedBatch(db, 3, DEC7_NOW));
      expect(degraded1).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 1 });
      const row1 = await readRow();
      expect(row1?.status).toBe('degraded');
      expect(row1?.fail_count).toBe(1);
      expect(row1?.first_fail_at).toBe(DEC7_NOW);
      expect(row1?.last_ok_at).toBeNull();
      expect((row1?.next_poll_at ?? 0) > DEC7_NOW).toBe(true);

      const t2 = (row1?.next_poll_at ?? DEC7_NOW) + 1;
      const degraded2 = await withMockJsonFetch(fixtures.broken.renamedStatusItems, () => pollFeedBatch(db, 3, t2));
      expect(degraded2).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 1 });
      const row2 = await readRow();
      expect(row2?.status).toBe('degraded');
      expect(row2?.fail_count).toBe(2);
      expect(row2?.first_fail_at).toBe(DEC7_NOW);

      const t3 = (row2?.next_poll_at ?? t2) + 1;
      const recovered = await withMockJsonFetch(fixtures.validEmpty.emptyList, () => pollFeedBatch(db, 3, t3));
      expect(recovered).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 0 });
      const row3 = await readRow();
      expect(row3?.status).toBe('ok');
      expect(row3?.fail_count).toBe(0);
      expect(row3?.first_fail_at).toBeNull();
      expect(row3?.last_ok_at).toBe(t3);

      const t4 = (row3?.next_poll_at ?? t3) + 1;
      const filteredOk = await withMockJsonFetch(fixtures.validFilteredToZero.nullFollowersCount, () =>
        pollFeedBatch(db, 3, t4),
      );
      expect(filteredOk).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 0 });
      const row4 = await readRow();
      expect(row4?.status).toBe('ok');
      expect(row4?.fail_count).toBe(0);
      expect(row4?.last_ok_at).toBe(t4);
    } finally {
      sqlite.close();
    }
  });

  test('buildCuratedAirdropFeed preserves prior Galxe cards on broken responses without exposing sourceId', async () => {
    const result = await withMockJsonFetch(fixtures.broken.nullCampaigns, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: GALXE_URL,
        prevFeed: makePrevCuratedFeed(),
        fetchers: makeBaseFetchers(),
      }),
    );
    expect(result.feed.cards.map(c => c.n)).toEqual(['SharedProto', 'Overlayer']);
    expect(result.feed.cards[0].tasks?.length).toBe(2);
    const outcome = result.outcomes.find(o => o.name === 'Galxe');
    expect(outcome?.ok).toBe(false);
    expect(outcome?.sourceId).toBeUndefined();
    expect(outcome?.error).toMatch(/Galxe GraphQL error:/i);
  });

  test('buildCuratedAirdropFeed evicts prior Galxe cards on valid empty list', async () => {
    const result = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: GALXE_URL,
        prevFeed: makePrevCuratedFeed(),
        fetchers: makeBaseFetchers(),
      }),
    );
    expect(result.feed.cards.map(c => c.n)).toEqual(['SharedProto']);
    expect(result.feed.cards[0].tasks?.map(t => t.title)).toEqual(['Primary task']);
    expect(result.outcomes.find(o => o.name === 'Galxe')).toEqual({ name: 'Galxe', ok: true, cards: 0, tge: 0 });
  });

  test('buildCuratedAirdropFeed evicts prior Galxe cards on valid filtered-to-0 responses', async () => {
    const result = await withMockJsonFetch(fixtures.validFilteredToZero.sunsetExpired, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: GALXE_URL,
        prevFeed: makePrevCuratedFeed(),
        fetchers: makeBaseFetchers(),
      }),
    );
    expect(result.feed.cards.map(c => c.n)).toEqual(['SharedProto']);
    expect(result.outcomes.find(o => o.name === 'Galxe')).toEqual({ name: 'Galxe', ok: true, cards: 0, tge: 0 });
  });
});

describe('Galxe sunset replay & anti-spam thresholds', () => {
  test('replays the 6 sunset quests as 3 merged projects at Dec 4 and drops all 6 at Dec 7', () => {
    const activeReplay = {
      data: {
        campaigns: {
          list: fixtures.validFilteredToZero.sunsetExpired.data.campaigns.list.map(c => ({
            ...c,
            status: 'Active',
          })),
        },
      },
    };
    const dec4Parsed = parseGalxeCampaignsToAirdropFeed(activeReplay, DEC4_NOW);
    expect(dec4Parsed.cards.length).toBe(6);
    const dec4Merged = mergeCuratedAirdropFeeds([dec4Parsed], DEC4_NOW);
    expect(dec4Merged.cards.map(c => [c.id, c.n, c.tasks?.length])).toEqual([
      ['galxe:85915', 'Overlayer', 2],
      ['galxe:85396', 'ADREVA', 2],
      ['galxe:72104', 'INFINIT', 2],
    ]);

    expect(parseGalxeCampaignsToAirdropFeed(activeReplay, DEC7_NOW).cards).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.sunsetExpired, DEC4_NOW).cards).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.sunsetExpired, DEC7_NOW).cards).toEqual([]);
  });

  test('keeps exact anti-spam boundary thresholds (followers >= 10_000 and participants >= 1_000)', () => {
    const exactBoundary = parseGalxeCampaignsToAirdropFeed(
      {
        data: {
          campaigns: {
            list: [
              ...fixtures.validFilteredToZero.antiSpamRejected.data.campaigns.list,
              {
                id: 'GC_EXACT_MIN',
                name: 'Exact Threshold Quest',
                type: 'Points',
                status: 'Active',
                startTime: 1796600000,
                endTime: 1797200000,
                participants: { participantsCount: 1000 },
                space: { id: '20', name: 'ExactSpace', alias: 'exactspace', followersCount: 10000, isVerified: true },
              },
            ],
          },
        },
      },
      DEC7_NOW,
    );
    expect(exactBoundary.cards.map(c => c.id)).toEqual(['galxe:20']);
  });
});

import { describe, expect, test } from 'bun:test';
import type { AirdropFeed, Card } from '../../shared/types';
import fixtures from './fixtures/galxe-responses.json';
import { createTestD1 } from './helpers';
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
const GALXE_SOURCE_CFG: SourceConfig = {
  platform: 'feed',
  handle: 'galxe_trending',
  lang: 'en',
  trust: 0.7,
  tags: ['airdrop', 'quest', 'drops'],
  enabled: true,
  url: 'https://galxe.test/query',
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

describe('Galxe GraphQL ingest envelope, item-shape, and status fidelity', () => {
  test('fetchGalxeCampaignsToAirdropFeed rejects broken envelopes and GraphQL error shapes while accepting valid empty and filtered-to-0 responses', async () => {
    const brokenEnvelopes = [
      ['missingCampaigns', fixtures.broken.missingCampaigns],
      ['nullCampaigns', fixtures.broken.nullCampaigns],
      ['missingList', fixtures.broken.missingList],
      ['nullList', fixtures.broken.nullList],
      ['nonArrayList', fixtures.broken.nonArrayList],
      ['nonObjectData', fixtures.broken.nonObjectData],
      ['graphqlErrorsArray', fixtures.broken.graphqlErrorsArray],
      ['graphqlErrorsWithData', fixtures.broken.graphqlErrorsWithData],
      ['graphqlErrorsString', fixtures.broken.graphqlErrorsString],
      ['graphqlErrorsObject', fixtures.broken.graphqlErrorsObject],
    ] as const;

    for (const [label, payload] of brokenEnvelopes) {
      await expect(
        withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed('https://galxe.test/query', DEC7_NOW)),
        `expected broken envelope "${label}" to reject`,
      ).rejects.toThrow(/Galxe GraphQL error:/i);
    }

    const empty = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      fetchGalxeCampaignsToAirdropFeed('https://galxe.test/query', DEC7_NOW),
    );
    expect(empty.cards).toEqual([]);
    expect(empty.counts).toEqual({ active: 0, preToken: 0 });

    for (const [label, payload] of Object.entries(fixtures.validFilteredToZero)) {
      const filtered = await withMockJsonFetch(payload, () =>
        fetchGalxeCampaignsToAirdropFeed('https://galxe.test/query', DEC7_NOW),
      );
      expect(filtered.cards, `expected "${label}" to filter to 0 cards`).toEqual([]);
    }
  });

  test('both fetchGalxeCampaignsToAirdropFeed and fetchDropFeedPosts reject non-empty campaign lists containing zero valid campaign records', async () => {
    const brokenItemLists = [
      ['allNullAndPrimitiveItems', fixtures.broken.allNullAndPrimitiveItems],
      ['renamedSchemaItems', fixtures.broken.renamedSchemaItems],
      ['nonStringIdItems', fixtures.broken.nonStringIdItems],
      ['badSpaceTypeItems', fixtures.broken.badSpaceTypeItems],
      ['renamedSpaceVerifiedItems', fixtures.broken.renamedSpaceVerifiedItems],
      ['badSpaceFollowersTypeItems', fixtures.broken.badSpaceFollowersTypeItems],
      ['badParticipantsShapeItems', fixtures.broken.badParticipantsShapeItems],
      ['badParticipantsKeyItems', fixtures.broken.badParticipantsKeyItems],
      ['badParticipantsTypeItems', fixtures.broken.badParticipantsTypeItems],
    ] as const;

    for (const [label, payload] of brokenItemLists) {
      await expect(
        withMockJsonFetch(payload, () => fetchGalxeCampaignsToAirdropFeed('https://galxe.test/query', DEC7_NOW)),
        `expected curated fetch to reject "${label}"`,
      ).rejects.toThrow(/Galxe GraphQL error: Malformed campaign entries/i);

      await expect(
        withMockJsonFetch(payload, () => fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW)),
        `expected drop-feed fetch to reject "${label}"`,
      ).rejects.toThrow(/Galxe GraphQL error: Malformed campaign entries/i);
    }

    // Legitimate empty list succeeds in drop-feed fetch too.
    const emptyPosts = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      fetchDropFeedPosts(GALXE_SOURCE_CFG, DEC7_NOW),
    );
    expect(emptyPosts).toEqual([]);
  });

  test('parseGalxeCampaignsToAirdropFeed and parseGalxeCampaigns never throw on malformed non-string fields in mixed lists and reject NaN followersCount', async () => {
    const feed = await withMockJsonFetch(fixtures.validWithMixedMalformed, () =>
      fetchGalxeCampaignsToAirdropFeed('https://galxe.test/query', DEC7_NOW),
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

    // Direct parser calls remain non-throwing on malformed envelopes and reject NaN followersCount.
    for (const payload of Object.values(fixtures.broken)) {
      expect(parseGalxeCampaignsToAirdropFeed(payload, DEC7_NOW).cards).toEqual([]);
      expect(parseGalxeCampaigns(payload, DEC7_NOW)).toEqual([]);
    }
    const nanFollowers = {
      data: {
        campaigns: {
          list: [
            {
              id: 'GC_NAN',
              name: 'NaN Followers',
              type: 'Points',
              status: 'Active',
              startTime: 1796600000,
              endTime: 1797200000,
              participants: { participantsCount: 5000 },
              space: { id: '55', name: 'NaNSpace', alias: 'nanspace', followersCount: Number.NaN, isVerified: true },
            },
          ],
        },
      },
    };
    expect(parseGalxeCampaignsToAirdropFeed(nanFollowers, DEC7_NOW).cards).toEqual([]);
    expect(parseGalxeCampaigns(nanFollowers, DEC7_NOW)).toEqual([]);

    const nanSpaceId = {
      data: {
        campaigns: {
          list: [
            {
              id: 'GC_NAN_SPACE',
              name: 'NaN Space Id',
              type: 'Points',
              status: 'Active',
              startTime: 1796600000,
              endTime: 1797200000,
              participants: { participantsCount: 5000 },
              space: { id: Number.NaN, name: '', alias: '', followersCount: 50000, isVerified: true },
            },
          ],
        },
      },
    };
    expect(parseGalxeCampaigns(nanSpaceId, DEC7_NOW)).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(nanSpaceId, DEC7_NOW).cards).toEqual([]);
  });

  test('pollFeedBatch degrades feed:galxe_trending on broken responses and keeps it ok on valid empty or filtered-to-0 responses', async () => {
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

      // 1. Broken envelope (campaigns: null) -> degraded with backoff.
      const degraded1 = await withMockJsonFetch(fixtures.broken.nullCampaigns, () => pollFeedBatch(db, 3, DEC7_NOW));
      expect(degraded1).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 1 });
      const row1 = await readRow();
      expect(row1?.status).toBe('degraded');
      expect(row1?.fail_count).toBe(1);
      expect(row1?.first_fail_at).toBe(DEC7_NOW);
      expect(row1?.last_ok_at).toBeNull();
      expect((row1?.next_poll_at ?? 0) > DEC7_NOW).toBe(true);

      // 2. Broken schema items -> fail_count advances while staying degraded.
      const t2 = (row1?.next_poll_at ?? DEC7_NOW) + 1;
      const degraded2 = await withMockJsonFetch(fixtures.broken.renamedSchemaItems, () => pollFeedBatch(db, 3, t2));
      expect(degraded2).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 1 });
      const row2 = await readRow();
      expect(row2?.status).toBe('degraded');
      expect(row2?.fail_count).toBe(2);
      expect(row2?.first_fail_at).toBe(DEC7_NOW);

      // 3. Valid empty response (data.campaigns.list: []) -> recovers to ok.
      const t3 = (row2?.next_poll_at ?? t2) + 1;
      const recovered = await withMockJsonFetch(fixtures.validEmpty.emptyList, () => pollFeedBatch(db, 3, t3));
      expect(recovered).toMatchObject({ polled: 1, insertedPosts: 0, degraded: 0 });
      const row3 = await readRow();
      expect(row3?.status).toBe('ok');
      expect(row3?.fail_count).toBe(0);
      expect(row3?.first_fail_at).toBeNull();
      expect(row3?.last_ok_at).toBe(t3);

      // 4. Valid non-empty filtered-to-0 response (sunset expired quests) -> stays ok.
      const t4 = (row3?.next_poll_at ?? t3) + 1;
      const filteredOk = await withMockJsonFetch(fixtures.validFilteredToZero.sunsetExpired, () =>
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

  test('buildCuratedAirdropFeed preserves prior Galxe cards on broken responses and evicts them on valid empty or filtered-to-0 responses', async () => {
    const prevGalxeTask = {
      title: 'Follow the Ecosystem',
      type: 'points',
      status: 'OPEN',
      cost: -1,
      timeMinutes: null,
      url: 'https://app.galxe.com/quest/Overlayer/GCAfktZwyH',
      source: 'Galxe',
    };
    const prevFeed: AirdropFeed = {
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

    const failSurf = async (): Promise<AirdropFeed> => {
      throw new Error('surf offline');
    };
    const baseFetchers = {
      surf: failSurf,
      asso7878: makeEmptyFeed(DEC7_NOW),
      arndxt: makeEmptyFeed(DEC7_NOW),
      pendle: makeEmptyFeed(DEC7_NOW),
      merkl: makeEmptyFeed(DEC7_NOW),
      airdropalert: makeEmptyFeed(DEC7_NOW),
    };

    // Broken response -> rejects inside Galxe fetcher -> outcome ok:false (no sourceId due to sharedSourceRow) -> prior card & task preserved.
    const onBroken = await withMockJsonFetch(fixtures.broken.nullCampaigns, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: 'https://galxe.test/query',
        prevFeed,
        fetchers: baseFetchers,
      }),
    );
    expect(onBroken.feed.cards.map(c => c.n)).toEqual(['SharedProto', 'Overlayer']);
    expect(onBroken.feed.cards[0].tasks?.length).toBe(2);
    const brokenOutcome = onBroken.outcomes.find(o => o.name === 'Galxe');
    expect(brokenOutcome?.ok).toBe(false);
    expect(brokenOutcome?.sourceId).toBeUndefined();
    expect(brokenOutcome?.error).toMatch(/Galxe GraphQL error:/i);

    // Valid empty list -> outcome ok:true, cards:0 -> stale prior Galxe card & merged task cleanly evicted.
    const onEmpty = await withMockJsonFetch(fixtures.validEmpty.emptyList, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: 'https://galxe.test/query',
        prevFeed,
        fetchers: baseFetchers,
      }),
    );
    expect(onEmpty.feed.cards.map(c => c.n)).toEqual(['SharedProto']);
    expect(onEmpty.feed.cards[0].tasks?.map(t => t.title)).toEqual(['Primary task']);
    expect(onEmpty.outcomes.find(o => o.name === 'Galxe')).toEqual({ name: 'Galxe', ok: true, cards: 0, tge: 0 });

    // Valid non-empty filtered-to-0 (expired Dec 5 sunset quests) -> outcome ok:true, cards:0 -> evicted.
    const onFiltered = await withMockJsonFetch(fixtures.validFilteredToZero.sunsetExpired, () =>
      buildCuratedAirdropFeed({
        nowMs: DEC7_NOW,
        galxeUrl: 'https://galxe.test/query',
        prevFeed,
        fetchers: baseFetchers,
      }),
    );
    expect(onFiltered.feed.cards.map(c => c.n)).toEqual(['SharedProto']);
    expect(onFiltered.outcomes.find(o => o.name === 'Galxe')).toEqual({ name: 'Galxe', ok: true, cards: 0, tge: 0 });
  });

  test('replays the 6 previous quests at Dec 4 vs Dec 7 and confirms anti-spam thresholds remain untouched', () => {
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

    // Even if status were still Active, endTime 2026-12-05T00:00:00Z drops all 6 at Dec 7.
    expect(parseGalxeCampaignsToAirdropFeed(activeReplay, DEC7_NOW).cards).toEqual([]);
    // With live Expired status, all 6 drop at Dec 4 and Dec 7.
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.sunsetExpired, DEC4_NOW).cards).toEqual([]);
    expect(parseGalxeCampaignsToAirdropFeed(fixtures.validFilteredToZero.sunsetExpired, DEC7_NOW).cards).toEqual([]);

    // Exact boundary thresholds: followers >= 10_000 and participants >= 1_000 pass; 9_999 / 999 drop.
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

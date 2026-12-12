import { describe, expect, test } from 'bun:test';
import {
  applyGalxeSunsetToAirdropFeed,
  GALXE_CLAIM_END_MS,
  GALXE_QUEST_END_MS,
  galxeQuestSunsetNote,
  isGalxeQuestUrl,
  isGalxeSunsetUrl,
} from './galxeSunset';
import type { AirdropFeed, Card } from './types';

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    r: 1,
    n: 'SampleProto',
    id: 'asso7878:sample',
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
    updatedTs: 1_796_600_000,
    fit: ['community'],
    best: { n: 'Quest', ty: 'quest', c: 'Unknown', m: '—' },
    taskTypes: ['quest'],
    tasks: [
      {
        title: 'Galxe Quest',
        type: 'quest',
        status: 'OPEN',
        cost: -1,
        timeMinutes: null,
        url: 'https://app.galxe.com/quest/sample/GC123',
      },
    ],
    sc: 60,
    sub: [6, 6, null],
    url: 'https://app.galxe.com/quest/sample/GC123',
    source: 'ASSO7878',
    ...overrides,
  };
}

describe('Galxe Quest sunset policy', () => {
  test('distinguishes retired Galxe Quest URLs from the official /sunset redemption route and help docs', () => {
    expect(isGalxeQuestUrl('https://app.galxe.com/quest/fuuzre246haW2hAPTTCct8/GChnLtYJmm?refer=quest_parent_collection')).toBe(true);
    expect(isGalxeQuestUrl('https://galxe.com/quest/sample/GC123')).toBe(true);
    expect(isGalxeQuestUrl('https://www.galxe.com/project/campaign/GC123')).toBe(true);
    expect(isGalxeQuestUrl('https://app.galxe.com/sunset')).toBe(false);
    expect(isGalxeQuestUrl('https://help.galxe.com/en/articles/18361711')).toBe(false);
    expect(isGalxeQuestUrl('https://example.xyz/quest/abc')).toBe(false);

    expect(isGalxeSunsetUrl('https://app.galxe.com/sunset')).toBe(true);
    expect(isGalxeSunsetUrl('https://galxe.com/sunset/claims')).toBe(true);
    expect(isGalxeSunsetUrl('https://app.galxe.com/quest/abc')).toBe(false);
  });

  test('produces date-appropriate sunset notes before and after Dec 15, 2026', () => {
    expect(galxeQuestSunsetNote(GALXE_QUEST_END_MS)).toContain('Dec 5, 2026');
    expect(galxeQuestSunsetNote(GALXE_QUEST_END_MS)).toContain('Dec 15, 2026');
    expect(galxeQuestSunsetNote(GALXE_CLAIM_END_MS)).toContain('read-only archive');
  });

  test('leaves historical pre-sunset feeds untouched and closes Galxe Quest tasks / removes pure-Galxe cards after Dec 5, 2026', () => {
    const feed: AirdropFeed = {
      cards: [
        makeCard({
          r: 1,
          n: 'PureGalxe',
          id: 'galxe:85915',
          source: 'Galxe',
          url: 'https://overlayer.fi/',
        }),
        makeCard({
          r: 2,
          n: 'Beep',
          id: 'asso7878:beep',
          source: 'ASSO7878',
          tk: '1/1',
        }),
        makeCard({
          r: 3,
          n: 'HybridProto',
          id: 'surf:hybrid',
          source: 'Surf',
          url: 'https://hybrid.xyz/',
          tk: '3/3',
          tasks: [
            {
              title: 'Mainnet Swap',
              type: 'trading',
              status: 'OPEN',
              cost: 0,
              timeMinutes: 5,
              url: 'https://hybrid.xyz/swap',
            },
            {
              title: 'Sunset redemption',
              type: 'other',
              status: 'OPEN',
              cost: 0,
              timeMinutes: null,
              source: 'Galxe',
              url: 'https://app.galxe.com/sunset',
            },
            {
              title: 'Legacy Galxe Sprint',
              type: 'quest',
              status: 'OPEN',
              cost: -1,
              timeMinutes: null,
              url: 'https://app.galxe.com/quest/hybrid/GC999',
            },
          ],
        }),
      ],
      tge: [],
      counts: { active: 3, preToken: 3 },
      fetchedAt: GALXE_QUEST_END_MS,
    };

    // Before Dec 6, 2026 UTC: untouched.
    expect(applyGalxeSunsetToAirdropFeed(feed, GALXE_QUEST_END_MS - 1)).toBe(feed);

    // After Dec 5, 2026: pure-Galxe card dropped, Galxe Quest tasks closed, live tasks preserved.
    const postSunset = applyGalxeSunsetToAirdropFeed(feed, GALXE_QUEST_END_MS);
    expect(postSunset.cards.map(c => [c.r, c.id, c.tk])).toEqual([
      [1, 'asso7878:beep', '0/1'],
      [2, 'surf:hybrid', '2/3'],
    ]);
    expect(postSunset.cards[0].tasks?.[0].status).toBe('CLOSED');
    expect(postSunset.cards[1].tasks?.map(t => t.status)).toEqual(['OPEN', 'OPEN', 'CLOSED']);
    expect(postSunset.counts).toEqual({ active: 2, preToken: 2 });
  });
});

import { describe, expect, test } from 'bun:test';
import { GIWA_FEED_ID, GIWA_PLAYGROUND_DOCS, withCuratedFeedItems, withOfficialTestnets } from './officialTestnets';
import type { AirdropFeed, Card, FeedItem } from './types';

function card(r: number, n: string, id: string): Card {
  return {
    r, n, id, t: null, g: 'B', b: ['zero'], f: '—', tk: '1/1', h: 0, u: '—',
    fit: ['zero'], best: { n: 'Unverified task', ty: 'mainnet', c: 'Free', m: '—' },
    sc: 42, sub: [0, 0, null], url: 'https://example.com/', source: 'test',
  };
}

function feed(cards: Card[]): AirdropFeed {
  return { cards, tge: [], counts: { active: cards.length, preToken: cards.length }, fetchedAt: 1234 };
}

describe('official GIWA testnet curation', () => {
  test('adds a single verified testnet checklist to legacy static feeds', () => {
    const fixture = feed([card(1, 'Another project', 'another')]);
    const result = withOfficialTestnets(fixture);
    expect(result.cards.map(c => c.n)).toEqual(['Another project', 'GIWA']);
    expect(result.cards[0]).toBe(fixture.cards[0]);
    expect(result.cards[1]).toMatchObject({
      r: 2, url: GIWA_PLAYGROUND_DOCS, chain: 'GIWA Sepolia', taskTypes: ['testnet'],
      source: 'GIWA Documentation', verifiedDomain: true,
    });
    expect(result.cards[1].rewardPool).toBeUndefined();
    expect(result.counts).toEqual({ active: 2, preToken: 2 });
    expect(result.fetchedAt).toBe(fixture.fetchedAt);
    expect(withOfficialTestnets(result)).toBe(result);
  });

  test('replaces duplicate/ambiguous GIWA tasks without altering the current live card ID', () => {
    const liveId = 'asso7878:giwa~5e528b9d';
    const fixture = feed([card(1, 'GIWA Sepolia Playground', 'old'),
      card(2, 'GIWA', liveId), card(3, 'GIWA Treasury', 'not-giwa')]);
    const result = withOfficialTestnets(fixture);
    const giwa = result.cards[0];
    expect(result.cards.map(c => c.id)).toEqual([liveId, 'not-giwa']);
    expect(giwa.tasks?.map(t => t.title)).toEqual([
      'Claim test ETH from the official faucet',
      'Connect a test wallet and select GIWA Sepolia',
      'Issue Dojang (0.001 test ETH plus gas)',
      'Claim VerifiedToken (one claim per 24 hours)',
      'Issue a testnet UP ID',
    ]);
    expect(giwa.tasks?.every(t => new URL(t.url!).hostname.endsWith('.giwa.io'))).toBe(true);
    expect(giwa.description).toContain('not a confirmed airdrop');
  });
});

function drop(id: string, radarId?: string): FeedItem {
  return {
    id, radarId, project: id, chains: ['Ethereum'], taskTypes: ['quest'], summary: '', links: [], sources: [],
    sourceCount: 1, score: 0, risk: { level: 'ok', reasons: [] }, firstSeen: 0, lastSeen: 0,
  };
}

describe('curated GIWA drop', () => {
  const GIWA_CARD_ID = 'asso7878:giwa~5e528b9d';

  test('appends one curated entry linked to the Radar card', () => {
    const live = [drop('a')];
    const result = withCuratedFeedItems(live);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(live[0]);
    expect(live).toHaveLength(1);
    expect(result[1]).toMatchObject({
      id: GIWA_FEED_ID, curated: true, radarId: GIWA_CARD_ID, project: 'GIWA',
      chains: ['GIWA Sepolia'], taskTypes: ['testnet'],
      // Passes the default Drops filters, so its chip never leads to an empty list.
      risk: { level: 'ok', reasons: [] }, sourceCount: 1,
    });
    expect(result[1].sources[0].postUrl).toBe(GIWA_PLAYGROUND_DOCS);
    expect(withCuratedFeedItems(result)).toBe(result);
  });

  test('stays listed next to a live cluster that already links to the GIWA card', () => {
    const live = [drop('a'), drop('b', GIWA_CARD_ID)];
    const result = withCuratedFeedItems(live);
    expect(result.slice(0, 2)).toEqual(live);
    expect(result.map(it => it.id)).toEqual(['a', 'b', GIWA_FEED_ID]);
  });

  test('is the only drop of an empty feed', () => {
    expect(withCuratedFeedItems([]).map(it => it.id)).toEqual([GIWA_FEED_ID]);
  });
});

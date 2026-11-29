import { describe, expect, test } from 'bun:test';
import { GIWA_PLAYGROUND_DOCS, withOfficialTestnets } from './officialTestnets';
import type { AirdropFeed, Card } from './types';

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

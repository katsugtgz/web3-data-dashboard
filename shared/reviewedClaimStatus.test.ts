import { describe, expect, test } from 'bun:test';
import type { FeedItem } from './types';
import {
  applyReviewedClaimStatus, BADGER_WEBSITE_CLUSTER, BADGER_WEBSITE_FAQ, BADGER_WEBSITE_STATUS,
} from './reviewedClaimStatus';

function fixture(): FeedItem {
  return {
    id: BADGER_WEBSITE_CLUSTER, project: 'Badgerbtc', ticker: 'BADGER', domain: 'badgerbtc.com',
    chains: ['BNB'], taskTypes: ['mint', 'stake'], summary: 'Claim now', summarySource: 'rule',
    links: [{ url: 'https://badgerbtc.com/claim', known: false }],
    sources: [{ platform: 'telegram', handle: 'example', postUrl: 'https://t.me/example/1', postedAt: 1 }],
    sourceCount: 1, score: 1, risk: { level: 'ok', reasons: [] }, firstSeen: 1, lastSeen: 1,
    rewardPool: '50M $BADGER', cost: 'Free', steps: ['Submit address', 'Claim your BADGER'],
    deadline: 'Ends tomorrow', deadlineAt: 42, ogTitle: 'Claim now', ogDescription: 'Free claim',
    ogImage: 'https://badgerbtc.com/claim.png',
  };
}

describe('reviewed closed registration correction', () => {
  test('removes obsolete instructions, links and metadata without mutating evidence', () => {
    const raw = fixture();
    const result = applyReviewedClaimStatus(raw);
    expect(result).not.toBe(raw);
    expect(result.summary).toBe(BADGER_WEBSITE_STATUS);
    expect(result.links).toEqual([{ url: BADGER_WEBSITE_FAQ, known: false }]);
    expect(result.rewardPool).toBe('50M $BADGER');
    expect(result.taskTypes).toEqual(['other']);
    expect([result.cost, result.steps, result.deadline, result.deadlineAt,
      result.ogTitle, result.ogDescription, result.ogImage]).toEqual(Array(7).fill(undefined));
    expect(result.sources).toEqual(raw.sources);
    expect(raw.steps).toEqual(['Submit address', 'Claim your BADGER']);
    expect(applyReviewedClaimStatus(result)).toBe(result);
  });

  test('leaves other cohorts, unrelated projects, and lookalike links untouched', () => {
    for (const patch of [
      { id: '86e537b72f7441e9754a52f24182641a75ceb6c8' },
      { links: [{ url: 'https://badgerbtc.com.evil.example/claim', known: false }] },
      { links: [{ url: 'http://badgerbtc.com/claim', known: false }] },
      { links: [{ url: 'https://badgerbtc.com@evil.example/claim', known: false }] },
      { links: [{ url: 'not a URL', known: false }] },
    ]) {
      const raw = { ...fixture(), ...patch };
      expect(applyReviewedClaimStatus(raw)).toBe(raw);
    }
  });
});

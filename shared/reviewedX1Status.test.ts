import { describe, expect, test } from 'bun:test';
import fixtures from './test-fixtures/x1-last-epoch-live-2026-12-28.json';
import type { FeedItem } from './types';
import { applyReviewedX1LastEpoch, isReviewedX1LastEpoch, X1_LAST_EPOCH_BULLETIN, X1_LAST_EPOCH_IDS, X1_LAST_EPOCH_STATUS } from './reviewedX1Status';

const observed = fixtures as FeedItem[];
describe('reviewed X1 Last Epoch closure', () => {
  test('three exact public clusters, including older deadline and closure, agree without changing evidence', () => {
    expect(new Set(observed.map(i => i.id))).toEqual(new Set(X1_LAST_EPOCH_IDS));
    for (const original of observed) {
      const item = applyReviewedX1LastEpoch(original);
      expect(item).not.toBe(original);
      expect(item.project).toBe('X1 EcoChain');
      expect(item.summary).toBe(X1_LAST_EPOCH_STATUS);
      expect(item.summary).toContain('Dec 25, 2026, 12:00 UTC');
      expect(item.summary).toContain('eligibility is being calculated');
      expect(item.summary).toContain('claim opening is not confirmed');
      expect(item.links).toEqual([{ url: X1_LAST_EPOCH_BULLETIN, known: false }]);
      expect(item.taskTypes).toEqual(['other']);
      expect(item.steps).toBeUndefined();
      expect(item.cost).toBeUndefined();
      expect(item.rewardPool).toBeUndefined();
      expect(item.deadlineAt).toBeUndefined();
      expect(item.deadline).toBeUndefined();
      expect(item.sources).toEqual(original.sources);
      expect(item.risk).toEqual(original.risk);
      expect(applyReviewedX1LastEpoch(item)).toBe(item);
    }
    expect(observed[0].summary).not.toBe(X1_LAST_EPOCH_STATUS);
    expect(observed.some(i => i.deadlineAt !== undefined)).toBe(true);
  });
  test('never conflate X1T claim, unrelated Nomis flow or an ID collision/spoof', () => {
    const older = observed.find(i => i.id === X1_LAST_EPOCH_IDS[0])!;
    const negatives: FeedItem[] = [
      { ...older, id: 'different-x1t-id', summary: 'Claim X1T test tokens', steps: ['Claim X1T'] },
      { ...older, id: 'different-nomis-id', project: 'Nomis', summary: 'Nomis Multichain Score' },
      { ...older, project: 'Nomis', summary: 'Nomis Multichain Score', links: [{url:'https://nomis.cc/',known:false}] },
      { ...older, links: [{url:'https://x1ecochain.com.evil.example/claim',known:false}] },
      { ...older, links: [{url:'https://x1ecochain.com@evil.example/',known:false}] },
      { ...older, links: [{url:'https://app.arkada.gg/en/campaign/other',known:false}] },
      { ...older, links: [{url:'http://x1ecochain.com/',known:false}] },
    ];
    for (const item of negatives) {
      expect(isReviewedX1LastEpoch(item)).toBe(false);
      expect(applyReviewedX1LastEpoch(item)).toBe(item);
    }
  });
});

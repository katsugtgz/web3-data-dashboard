import { expect, test } from 'bun:test';
import { repairLegacyRewardPool } from './rewardPool';
import type { FeedItem } from './types';

const make = (summary: string, rewardPool: string): FeedItem => ({
  id: 'a', project: 'Fixture', chains: [], taskTypes: ['other'], summary, summarySource: 'rule',
  sources: [], links: [], score: 0.5, sourceCount: 1, firstSeen: 1, lastSeen: 2, risk: { level: 'ok', reasons: [] }, rewardPool,
});

test('corrects an evidenced old cap regardless of amount formatting and is idempotent', () => {
  const item = make('3M $TOKEN for all holders; up to 30K $TOKEN per user.', '30,000 $TOKEN');
  const clean = repairLegacyRewardPool(item);
  expect(clean.rewardPool).toBe('3M $TOKEN');
  expect(repairLegacyRewardPool(clean)).toBe(clean);
  expect(item.rewardPool).toBe('30,000 $TOKEN');
});

test('unknown or incomplete source wording does not erase corroborated metadata', () => {
  const item = make('Review the latest official update.', '50M $TOKEN');
  expect(repairLegacyRewardPool(item)).toBe(item);
  const stablecoin = make('Total 500 $USDC. Offering a shared 500 USDC reward pool.', '500 USDC');
  expect(repairLegacyRewardPool(stablecoin)).toBe(stablecoin);
});

test('suppresses conflicting source scopes, but never resolves them with an AI summary', () => {
  const mixed = make('30M $TOKEN for early users; 50M $TOKEN for website registrants.', '30M $TOKEN');
  expect(repairLegacyRewardPool(mixed).rewardPool).toBeUndefined();
  const aiOnly = { ...mixed, summarySource: 'ai' as const };
  expect(repairLegacyRewardPool(aiOnly)).toBe(aiOnly);
});

test('legacy amount repair recognizes per-recipient scope following a reward noun', () => {
  for (const [summary, cap] of [
    ['A 30,000 $BADGER airdrop per eligible holder.', '30,000 $BADGER'],
    ['A $50,000 giveaway for each winner.', '$50,000'],
  ]) {
    expect(repairLegacyRewardPool(make(summary, cap)).rewardPool).toBeUndefined();
    expect(repairLegacyRewardPool(make('30M $BADGER exclusively for Horseshoe holders. ' + summary, cap)).rewardPool).toBe('30M $BADGER');
  }
  const actualPool = make('A $50,000 airdrop for eligible holders.', '$50,000');
  expect(repairLegacyRewardPool(actualPool)).toBe(actualPool);
});

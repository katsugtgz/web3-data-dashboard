import { describe, expect, test } from 'bun:test';
import { extractRichMetadata } from '../src/normalize/parse';

describe('scoped reward pool parser', () => {
  test.each([
    ['Airdrop: each eligible participant earns up to 30,000 $BADGER.', undefined],
    ['Airdrop: 0.3 $BADGER per Horseshoe, up to 30,000 $BADGER per holder.', undefined],
    ['30M $BADGER exclusively for Horseshoe holders. Separate from the website pool. Up to 30,000 $BADGER per holder.', '30M $BADGER'],
    ['Up to 30,000 $BADGER per holder. Airdrop reward pool: 30M $BADGER.', '30M $BADGER'],
    ['Website reward pool: 50M $BADGER. Horseshoe reward pool: 30M $BADGER.', undefined],
    ['Price: $1.20. Reward pool: $500K. Free to join.', '$500K'],
    ['Airdrop pool up to $500K for all qualifying entrants.', 'Up to $500K'],
    ['Genesis drop: 2% of total supply.', '2% supply'],
    ['Nova raised $12M. Testnet is live.', undefined],
  ])('uses actual pool scope in %s', (text, want) => {
    expect(extractRichMetadata(text).rewardPool).toBe(want);
  });
});

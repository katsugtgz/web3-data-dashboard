import { describe, expect, test } from 'bun:test';
import { extractRichMetadata } from '../src/normalize/parse';

const pool = (text: string) => extractRichMetadata(text).rewardPool;
const horseshoes = '30M $BADGER EXCLUSIVELY for Horseshoe Holders. Completely separate from the 5% website pool. If you hold 300+ Horseshoes, you are eligible (0.3 $BADGER per Horseshoe, up to 30,000 $BADGER).';

describe('reward pool is the collective allocation, not an individual entitlement', () => {
  test('observed BADGER holder allocation, rate, and per-holder maximum', () => {
    expect(pool(horseshoes)).toBe('30M $BADGER');
  });
  test('order-independent cap, minimum, and funding around the real pool', () => {
    expect(pool('Up to 30,000 $XP per wallet. 5M $XP reserved exclusively for quest participants.')).toBe('5M $XP');
    expect(pool('Reward pool: $500,000, up to $50 per person.')).toBe('$500,000');
    expect(pool('Airdrop: deposit at least $200, reward pool $50K.')).toBe('$50K');
    expect(pool('Reward campaign backed by $2M in venture funding. Prize pool: $50K.')).toBe('$50K');
  });
  test('individual amounts alone do not prove any total', () => {
    for (const text of [
      'Each holder can earn up to 30,000 $BADGER.',
      'Airdrop rewards: 0.3 $BADGER per Horseshoe.',
      'Reward per holder: 30,000 $BADGER.',
      'Airdrop: minimum holding 300 $TOKEN.',
      'Rewards launch. Historical token price: $15.',
      'Airdrop pool: 200 USDC for each winner.',
      'Reward: grab your $25.',
    ]) expect(pool(text)).toBeUndefined();
  });
  test('ambiguous multiple pools do not become one cohort or a fabricated sum', () => {
    expect(pool('30M $BADGER for Horseshoe holders. 50M $BADGER for website registrants.')).toBeUndefined();
    expect(pool('Reward pool $5M. Reward pool $7M.')).toBeUndefined();
  });
});

test('a punctuation-delimited individual qualifier still belongs to its amount', () => {
  for (const end of [' (per holder)', ', per wallet', ' (maximum per wallet)', ' — for each entrant']) {
    expect(pool('Airdrop reward pool: 30,000 $BADGER' + end + '.')).toBeUndefined();
  }
  expect(pool('Collective reward pool up to $500K. Reposted $500K reward pool.')).toBe('Up to $500K');
});

test('a reward noun does not turn a per-recipient entitlement into a pool', () => {
  for (const cap of [
    'A 30,000 $BADGER airdrop per eligible holder.',
    'A $50,000 giveaway for each winner.',
    '30,000 $BADGER airdrop (maximum per eligible holder).',
    '30,000 $BADGER giveaway, per wallet.',
    '30,000 $BADGER airdrop — for every eligible recipient.',
  ]) {
    expect(pool(cap)).toBeUndefined();
    expect(pool('30M $BADGER exclusively for Horseshoe holders. ' + cap)).toBe('30M $BADGER');
  }
  expect(pool('A $50,000 airdrop for eligible holders.')).toBe('$50,000');
  expect(pool('$50,000 giveaway. Per eligible recipient, the allocation is determined separately.')).toBe('$50,000');
});

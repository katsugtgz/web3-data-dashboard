/** Source-evidenced collective allocations. A number near "reward" is not
 * enough: it may be a participant cap, eligibility threshold, or token price. */
import type { FeedItem } from './types';

const NUMBER = String.raw`(?<![\d.,])\d+(?:,\d{3})*(?:\.\d+)?`;
const QUANTITY = NUMBER + String.raw`(?:[ \t]?[kmb](?![a-z]))?`;
const AMOUNT = new RegExp(
  String.raw`\$[ \t]?${QUANTITY}|${QUANTITY}[ \t]+(?:\$[A-Z][A-Z0-9]{1,9}|usdc|usdt|usd|dai|eth|sol|btc|bnb|ton|sui|matic|arb|op|avax|ftm|near|apt|sei|tia|hype)\b|${NUMBER}[ \t]*%[ \t]*(?:of[ \t]+)?(?:the[ \t]+)?(?:total[ \t]+|token[ \t]+|genesis[ \t]+)?supply`,
  'gi',
);
const BOUNDARY = /[\n;!?·•|()]|,(?!\d)|\.(?=\s|$)/;
const TOTAL_BEFORE = /\b(?:pool|(?:total|shared|collective)\s+(?:rewards?|allocation|budget|prizes?|payout)|(?:total|budget|allocation)|(?:rewards?|prizes?)\s+(?:worth|of)|(?:genesis\s+)?drop|giveaway)\s*(?:(?:size|amount|worth|totals?|of|is|was)\s*)?[:=–—-]?\s*$/i;
const TOTAL_AFTER = /^\s*(?:(?:prize|rewards?|airdrop|liquidity|trading|staking)\s+pool\b|(?:airdrop|giveaway)\b|(?:in\s+)?total\b|(?:in|worth of)\s+(?:prizes?|rewards?)\b|(?:reserved\s+|allocated\s+)?(?:exclusively\s+)?for\s+(?:[a-z0-9-]+\s+){0,3}(?:holders|participants|registrants|users|winners|members)\b)/i;
const NOT_POOL_BEFORE = /\b(?:up\s+to|at\s+(?:least|most)|maximum|minimum|max|min|cap(?:ped)?(?:\s+at)?|(?:per|each)\s+[\w-]+|(?:earn|receive|get|claim|deposit|hold|spend|buy|stake|raised|trades?\s+at|backed\s+by|price)(?:\s+(?:of|your|is|was))?)\s*(?:holding|rewards?|allocation|cost)?\s*[:=–—-]?\s*$/i;
// Preserve the qualifier when the text gives a maximum for the pool itself.
const MAX_POOL_BEFORE = /\b(?:pool|total rewards?)\s*(?:of|:|is)?\s*up to\s*$/i;
// An intervening reward noun does not change an explicit individual scope.
const REWARD_NOUN = /^\s+(?:airdrops?|giveaways?|prizes?|rewards?)\b/i;
const OFFSET_PER_UNIT = /^\s*[(,–—:\-]\s*(?:(?:max(?:imum)?|cap)\s+)?(?:per|each|for (?:each|every))\b/i;
const NOT_POOL_AFTER = /^\s*(?:\/|(?:per|each|apiece)\b|(?:for|to)\s+(?:each|every|a single)\b|(?:maximum|minimum|cap)\s+(?:per|for)\b|in\s+(?:venture|seed|series)\s+funding\b)/i;

function clean(raw: string): string {
  if (raw.includes('%')) return raw.replace(/\s*%.*$/, '% supply');
  return raw.trim().replace(/\$\s+/g, '$').replace(/\s+/g, ' ')
    .replace(/(\d)\s*([kmb])(?![a-z])/gi, (_, d: string, s: string) => d + s.toUpperCase());
}

/** Compare equivalent spellings but never compare different units. */
function amountKey(value: string): string {
  return clean(value).toLowerCase().replace(/,/g, '').replace(/ \$(?=[a-z])/, ' ').replace(/(\d+(?:\.\d+)?)([kmb])?(?![a-z])/i,
    (_, digits: string, scale?: string) => String(Number(digits) * ({ k: 1e3, m: 1e6, b: 1e9 }[scale ?? ''] ?? 1)));
}

function classifyAmounts(text: string) {
  const pools = new Map<string, string>();
  const other = new Set<string>();
  for (const match of text.matchAll(AMOUNT)) {
    const start = match.index;
    const end = start + match[0].length;
    const before = text.slice(Math.max(0, start - 88), start).split(BOUNDARY).at(-1) ?? '';
    const trailing = text.slice(end, end + 100);
    const after = trailing.split(BOUNDARY)[0] ?? '';
    const value = clean(match[0]);
    if (value.length > 54) continue; // leave room for "Up to " in the 60-character field
    const key = amountKey(value);
    const afterNoun = trailing.replace(REWARD_NOUN, '');
    const perUnit = NOT_POOL_AFTER.test(after) || OFFSET_PER_UNIT.test(trailing)
      || (afterNoun !== trailing && (NOT_POOL_AFTER.test(afterNoun.split(BOUNDARY)[0] ?? '')
        || OFFSET_PER_UNIT.test(afterNoun)));
    if (MAX_POOL_BEFORE.test(before) && !perUnit) {
      pools.set(key, 'Up to ' + value);
    } else if (NOT_POOL_BEFORE.test(before) || perUnit) {
      other.add(key);
    } else if (TOTAL_BEFORE.test(before) || TOTAL_AFTER.test(after)) {
      if (!pools.has(key)) pools.set(key, value); // retain an explicit upper bound
    }
  }
  return { pools, other };
}

export function extractRewardPool(text: string): string | undefined {
  const { pools } = classifyAmounts(text);
  // No adding unrelated cohorts and no first-number-wins.
  return pools.size === 1 ? pools.values().next().value : undefined;
}

/** Persisted inputs can precede the fixed parser. Correct an existing field
 * only if the rule summary explicitly contradicts its scope; a truncated
 * summary with no amount does not invalidate other source evidence. */
export function repairLegacyRewardPool(item: FeedItem): FeedItem {
  if (!item.rewardPool || item.summarySource === 'ai' || !item.summary) return item;
  const { pools, other } = classifyAmounts(item.summary);
  const key = amountKey(item.rewardPool);
  if (!other.has(key) && !(pools.has(key) && pools.size > 1)) return item;
  const rewardPool = pools.size === 1 ? pools.values().next().value : undefined;
  if (rewardPool === item.rewardPool) return item;
  if (rewardPool !== undefined) return { ...item, rewardPool };
  const { rewardPool: _oldPool, ...rest } = item;
  return rest;
}

import type { FeedItem } from './types';

/**
 * A narrowly scoped, human-reviewed correction for one stale cluster.  This is
 * not a general claim-status classifier. Recheck the official FAQ before
 * changing the text or making the card actionable.
 *
 * Source: https://badgerbtc.com/#faq, inspected 2026-12-27. Website airdrop
 * registration closed; claim opening, instructions, and fees are pending.
 * The website cohort is distinct from the 30M Horseshoe-holder cohort.
 */
export const BADGER_WEBSITE_REVIEWED_AT = '2026-12-27';
export const BADGER_WEBSITE_FAQ = 'https://badgerbtc.com/#faq';
export const BADGER_WEBSITE_CLUSTER = '46055df9d0b1070f86729252d90fe64eace0dada';
export const BADGER_WEBSITE_STATUS =
  'Website registration closed. Claim opening, steps and fees pending official announcement (FAQ checked 2026-12-27).';

function hasOfficialBadgerLink(item: FeedItem): boolean {
  return item.links.some(link => {
    try {
      const url = new URL(link.url);
      return url.protocol === 'https:' && url.hostname === 'badgerbtc.com' && !url.port && !url.username && !url.password;
    } catch {
      return false;
    }
  });
}

/** Matches the reviewed website-registration cluster, not the Horseshoe cohort. */
export function isReviewedBadgerWebsite(item: FeedItem): boolean {
  return item.id === BADGER_WEBSITE_CLUSTER && hasOfficialBadgerLink(item);
}

/** Preserve source refs, reward pool, and all unrelated cards without mutation. */
export function applyReviewedClaimStatus(item: FeedItem): FeedItem {
  if (!isReviewedBadgerWebsite(item)) return item;

  // Old scrape steps, an apparent free cost, deadlines and open-graph copy can
  // all suggest a live claim. `other` prevents the agent brief from generating
  // mint/stake instructions from stale task types.
  const alreadyCorrect = item.summary === BADGER_WEBSITE_STATUS && item.summarySource === 'rule'
    && item.taskTypes.length === 1 && item.taskTypes[0] === 'other'
    && item.links.length === 1 && item.links[0].url === BADGER_WEBSITE_FAQ && !item.links[0].known
    && item.cost === undefined && item.steps === undefined && item.deadline === undefined && item.deadlineAt === undefined
    && item.ogTitle === undefined && item.ogDescription === undefined && item.ogImage == null;
  if (alreadyCorrect) return item;

  const { cost: _cost, steps: _steps, deadline: _deadline, deadlineAt: _deadlineAt,
    ogTitle: _ogTitle, ogDescription: _ogDescription, ogImage: _ogImage, ...safe } = item;
  return {
    ...safe,
    taskTypes: ['other'],
    summary: BADGER_WEBSITE_STATUS,
    summarySource: 'rule',
    // false means this reviewed context does not silently alter the separate
    // registry-derived domain-verification signal.
    links: [{ url: BADGER_WEBSITE_FAQ, known: false }],
  };
}

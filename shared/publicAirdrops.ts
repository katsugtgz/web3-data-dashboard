import { applyGalxeSunsetToAirdropFeed } from './galxeSunset';
import { withOfficialTestnets } from './officialTestnets';
import { withOpportunities } from './opportunities';
import type { AirdropFeed } from './types';

/**
 * Card is actionable only if it has a destination: card url or any task url.
 * Policy: drop, not demote — URL is the only way to act; upgrade path is
 * backfilling sheet/merkl URLs at ingest if owners want these back.
 */
export function dropUrlLessCards(feed: AirdropFeed): AirdropFeed {
  const kept = feed.cards.filter(c => Boolean(c.url?.trim()) || (c.tasks ?? []).some(t => Boolean(t.url?.trim())));
  if (kept.length === feed.cards.length) return feed;
  return {
    ...feed,
    cards: kept.map((card, idx) => (card.r === idx + 1 ? card : { ...card, r: idx + 1 })),
    counts: {
      active: kept.length,
      preToken: kept.filter(c => !c.opportunity && !c.b?.includes('token')).length,
    },
  };
}

/** Reapply current rules to cached catalogs, including manually mounted snapshots. */
export function publicAirdrops(feed: AirdropFeed, now: number): AirdropFeed {
  return dropUrlLessCards(applyGalxeSunsetToAirdropFeed(withOpportunities(withOfficialTestnets(feed), [], now), now));
}

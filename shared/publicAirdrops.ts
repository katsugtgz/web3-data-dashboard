import { applyGalxeSunsetToAirdropFeed } from './galxeSunset';
import { withOfficialTestnets } from './officialTestnets';
import { withOpportunities } from './opportunities';
import type { AirdropFeed } from './types';

/** Reapply current rules to cached catalogs, including manually mounted snapshots. */
export function publicAirdrops(feed: AirdropFeed, now: number): AirdropFeed {
  return applyGalxeSunsetToAirdropFeed(withOpportunities(withOfficialTestnets(feed), [], now), now);
}

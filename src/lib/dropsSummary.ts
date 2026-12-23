import type { FullFeedStatus } from '../hooks/useFullFeed';
import type { FeedItem } from '../../shared/types';

export interface DropsSummary {
  totalClusters: number;
  multiSourceCount: number;
  verifiedLinkCount: number;
  riskFlaggedCount: number;
}

/** Counts behind the Drops KPI cards. Tracked clusters only. */
export function summarizeDrops(items: readonly FeedItem[]): DropsSummary {
  let multiSourceCount = 0;
  let verifiedLinkCount = 0;
  let riskFlaggedCount = 0;

  for (const item of items) {
    // A reviewed editorial entry is listed, but it is not a tracked cluster.
    if (item.curated) continue;
    if (item.sourceCount >= 2) multiSourceCount += 1;
    if (item.links.some(link => link.known)) verifiedLinkCount += 1;
    if (item.risk.level === 'risk') riskFlaggedCount += 1;
  }

  return {
    totalClusters: items.filter(item => !item.curated).length,
    multiSourceCount,
    verifiedLinkCount,
    riskFlaggedCount,
  };
}

/** Says how much of the feed the list and the search cover. */
export function describeCoverage(
  total: number,
  { snapshot, hasMore, rest }: { snapshot?: boolean; hasMore: boolean; rest: FullFeedStatus },
): string {
  if (snapshot) return `${total} loaded in this snapshot; not the full live feed`;
  if (!hasMore || rest === 'ready') return `all ${total} live drops`;
  if (rest === 'loading') return `${total} loaded; loading the rest…`;
  if (rest === 'failed') return `${total} loaded; the rest could not be loaded`;
  return `top ${total} loaded; search and filters cover the whole feed`;
}

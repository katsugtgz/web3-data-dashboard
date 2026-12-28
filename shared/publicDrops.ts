import { repairLegacyRewardPool } from './rewardPool';
import { applyReviewedClaimStatus } from './reviewedClaimStatus';
import { applyReviewedX1LastEpoch } from './reviewedX1Status';
import { filterLegacyProjectLinks } from '../worker/src/normalize/linkAttribution';
import { isPublicDropNoise } from './dropNoise';
import { isGamblingFeedItem } from './gamblingFilter';
import { countPublishers } from './publishers';
import type { FeedItem, FeedSourceRef } from './types';

const X_STATUS_RE = /^https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/(?:[a-z0-9_]+|i\/web)\/status(?:es)?\/(\d{5,})(?=[/?#]|$)/i;

export function xStatusId(url: string): string | undefined {
  return X_STATUS_RE.exec(url)?.[1];
}

export function publicDropLinks(
  item: Pick<FeedItem, 'links' | 'domain' | 'sources'> & Partial<Pick<FeedItem, 'project' | 'ticker' | 'linkAttribution'>>,
): FeedItem['links'] {
  if (item.linkAttribution === 'project' || !item.links?.length) return item.links;
  return filterLegacyProjectLinks(
    item.links,
    { projectDomain: item.domain, projectName: item.project, ticker: item.ticker },
    new Set((item.sources ?? []).map(ref => ref.handle)),
  );
}

export function publicDropSources(sources: FeedSourceRef[]): FeedSourceRef[] {
  if (!sources?.some(ref => ref.platform === 'x')) return sources;
  const seen = new Set<string>();
  const distinct = sources.filter(ref => {
    const status = ref.platform === 'x' ? xStatusId(ref.postUrl) : undefined;
    if (!status) return true;
    if (seen.has(status)) return false;
    seen.add(status);
    return true;
  });
  return distinct.length === sources.length ? sources : distinct;
}

function distinctSourceCount(sources: FeedSourceRef[]): number {
  return countPublishers(sources.map(ref => `${ref.platform}:${ref.handle}`));
}

/** Last-mile policy shared by live renders, cached rows and snapshot fallback.
 * Reapply safely without mutating the upstream evidence or stored cluster. */
export function applyDropEvidence(item: FeedItem): FeedItem {
  return applyReviewedX1LastEpoch(applyReviewedClaimStatus(repairLegacyRewardPool(item)));
}

export function publicDropItems(items: FeedItem[]): FeedItem[] {
  const result: FeedItem[] = [];
  let changed = false;
  for (const original of items) {
    if (isGamblingFeedItem(original) || isPublicDropNoise(original)) {
      changed = true;
      continue;
    }
    const item = applyDropEvidence(original);
    if (item !== original) changed = true;
    const links = publicDropLinks(item);
    const sources = publicDropSources(item.sources);
    const hasInvalidVerification = item.verifiedDomain != null && !item.domain?.trim();
    if (hasInvalidVerification || links !== item.links || sources !== item.sources) {
      changed = true;
      const copy = { ...item, links, sources };
      // A capped source list cannot say whether an omitted reference also
      // corroborates the cluster. Only adjust counts when all sources were listed.
      if (sources !== item.sources && distinctSourceCount(item.sources) === item.sourceCount) {
        copy.sourceCount = distinctSourceCount(sources);
      }
      if (hasInvalidVerification) delete copy.verifiedDomain;
      result.push(copy);
    } else {
      result.push(item);
    }
  }
  return changed ? result : items;
}

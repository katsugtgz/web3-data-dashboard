import { repairLegacyRewardPool } from './rewardPool';
import { repairLegacyNumericProjectTitle } from './numericProjectTitle';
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
  return repairLegacyNumericProjectTitle(applyReviewedX1LastEpoch(applyReviewedClaimStatus(repairLegacyRewardPool(item))));
}

// Exact JSON equality only. Work is bounded and never follows links, normalizes
// identifiers, sorts evidence arrays or ignores optional/unknown fields. A
// non-JSON value is ambiguous, not equivalent to a JSON serialization of it.
const MAX_CANONICAL_CHARS = 128_000;
const MAX_CANONICAL_NODES = 8_000;
const MAX_DUPLICATE_GROUP = 32;
const MAX_DUPLICATE_SCAN = 10_000;
const MAX_COMPARE_ROWS = 1_024;
function canonicalDropJson(value: unknown): string | null {
  let nodes = 0, chars = 0;
  const chunks: string[] = [];
  const ancestor = new Set<object>();
  const append = (part: string) => {
    chars += part.length;
    if (chars > MAX_CANONICAL_CHARS) return false;
    chunks.push(part);
    return true;
  };
  const walk = (v: unknown, depth: number): boolean => {
    if (++nodes > MAX_CANONICAL_NODES || depth > 32) return false;
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
      return append(JSON.stringify(v));
    }
    if (typeof v === 'string') return v.length <= MAX_CANONICAL_CHARS && append(JSON.stringify(v));
    if (typeof v !== 'object' || v === null || ancestor.has(v)) return false;
    const proto = Object.getPrototypeOf(v);
    if ((!Array.isArray(v) && proto !== Object.prototype && proto !== null) ||
        (Array.isArray(v) && proto !== Array.prototype)) return false;
    ancestor.add(v);
    const keys = Reflect.ownKeys(v);
    if (keys.length > MAX_CANONICAL_NODES || keys.some(k => typeof k !== 'string')) return false;
    if (Array.isArray(v)) {
      // Reject sparse arrays and any additional/non-enumerable properties.
      if (keys.length !== v.length + 1 || !append('[')) return false;
      for (let i=0;i<v.length;i++) {
        const d = Object.getOwnPropertyDescriptor(v, String(i));
        if (!d?.enumerable || !('value' in d) || (i > 0 && !append(',')) || !walk(d.value, depth+1)) return false;
      }
      if (!append(']')) return false;
    } else {
      if (!append('{')) return false;
      const sorted = (keys as string[]).sort();
      for (let i=0;i<sorted.length;i++) {
        const k = sorted[i]!;
        const d = Object.getOwnPropertyDescriptor(v, k);
        if (!d?.enumerable || !('value' in d) || k.length > MAX_CANONICAL_CHARS ||
            (i > 0 && !append(',')) || !append(JSON.stringify(k)) || !append(':') || !walk(d.value, depth+1)) return false;
      }
      if (!append('}')) return false;
    }
    ancestor.delete(v);
    return true;
  };
  try { return walk(value, 0) ? chunks.join('') : null; }
  catch { return null; }
}

/** Remove only identical, repeated-ID JSON rows; a single conflicting variant
 * keeps the entire group. The receipt count has no public API schema impact.
 * Retain the first original row and its ordering, never mutate input. */
export function projectExactDuplicateDrops(items: FeedItem[]): { items: FeedItem[]; removed: number } {
  if (items.length > MAX_DUPLICATE_SCAN) return { items, removed: 0 };
  const indices = new Map<string, number[]>();
  for (let i=0;i<items.length;i++) {
    const id = items[i]?.id;
    if (typeof id !== 'string' || !id.length || id.length > 160 || id !== id.trim()) continue;
    const group = indices.get(id);
    if (group) {
      // Record only a sentinel overflow; oversized groups stay unchanged.
      if (group.length <= MAX_DUPLICATE_GROUP) group.push(i);
    } else indices.set(id, [i]);
  }
  const groups = [...indices.values()].filter(group => group.length >= 2 && group.length <= MAX_DUPLICATE_GROUP);
  if (groups.reduce((n,group)=>n+group.length,0)>MAX_COMPARE_ROWS) return { items, removed: 0 };
  const removed = new Set<number>();
  for (const group of groups) {
    const first = canonicalDropJson(items[group[0]!]);
    if (first === null || group.slice(1).some(i => canonicalDropJson(items[i]) !== first)) continue;
    for (const i of group.slice(1)) removed.add(i);
  }
  return { items: removed.size ? items.filter((_,i) => !removed.has(i)) : items, removed: removed.size };
}

export function publicDropItems(items: FeedItem[]): FeedItem[] {
  const exact = projectExactDuplicateDrops(items);
  const result: FeedItem[] = [];
  let changed = exact.removed > 0;
  // Check exact raw identity before normalization can erase a difference.
  for (const original of exact.items) {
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

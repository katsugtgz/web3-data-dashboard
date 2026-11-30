import { describe, expect, test } from 'bun:test';
import { GIWA_FEED_ID } from '../../shared/officialTestnets';
import type { FeedItem, FeedResponse } from '../../shared/types';
import { initialFeedFromCache } from './useFeed';

function drop(id: string): FeedItem {
  return {
    id,
    project: `Project ${id}`,
    chains: [],
    taskTypes: ['testnet'],
    summary: 'Testnet live.',
    links: [{ url: `https://${id}.xyz/`, known: true }],
    sources: [{ platform: 'telegram', handle: 'ch1', postUrl: `https://t.me/ch1/${id}`, postedAt: 1000 }],
    sourceCount: 1,
    score: 0.5,
    risk: { level: 'ok', reasons: [] },
    firstSeen: 1000,
    lastSeen: 1000,
  };
}

describe('initialFeedFromCache', () => {
  test('adds the reviewed entry to the prefetched server list', () => {
    // The prefetch cache never reaches reconcileFeedUpdate, and a 304 on the
    // first poll would leave the list untouched.
    const cached: FeedResponse = { generatedAt: 1, items: [drop('a')] };
    const initial = initialFeedFromCache(cached);

    expect(initial?.items.map(it => it.id)).toEqual(['a', GIWA_FEED_ID]);
    expect(initial?.generatedAt).toBe(1);
    expect(initialFeedFromCache(undefined)).toBeNull();
    // A cache that already carries the entry is returned as is.
    expect(initialFeedFromCache(initial ?? undefined)).toBe(initial);
  });
});

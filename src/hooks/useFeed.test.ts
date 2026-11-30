import { describe, expect, test } from 'bun:test';
import { GIWA_FEED_ID } from '../../shared/officialTestnets';
import type { FeedItem, FeedResponse } from '../../shared/types';
import { reconcileFeedUpdate } from '../lib/feedFetch';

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

describe('useFeed first list', () => {
  test('adds the reviewed entry to the first list the hook shows', () => {
    // useFeed starts empty and every list it shows comes from reconcileFeedUpdate,
    // so the reviewed entry joins the first list too.
    const server: FeedResponse = { generatedAt: 1, items: [drop('a')] };
    const first = reconcileFeedUpdate([], new Set(), server, 'initial');

    expect(first.items.map(it => it.id)).toEqual(['a', GIWA_FEED_ID]);
    expect(first.generatedAt).toBe(1);
    expect(first.knownIds.has(GIWA_FEED_ID)).toBe(true);
    // A list that already carries the entry is passed through as is.
    const again = reconcileFeedUpdate([], first.knownIds, { ...server, items: first.items }, 'initial');
    expect(again.items).toBe(first.items);
  });
});

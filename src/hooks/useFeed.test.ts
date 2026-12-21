import { describe, expect, test } from 'bun:test';
import { filterGamblingFeedItems } from '../../shared/gamblingFilter';
import { GIWA_FEED_ID } from '../../shared/officialTestnets';
import { publicDropItems } from '../../shared/publicDrops';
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

  test('drops Worm prediction market waitlist (worm.wtf) before reaching UI state', () => {
    const worm: FeedItem = {
      id: '83b3cc44d162f343cfbb2ad82656326b278178dc',
      project: 'Worm',
      domain: 'worm.wtf',
      chains: [],
      taskTypes: ['social', 'waitlist'],
      summary: 'New Waitlist: Worm · Submit email · Done',
      links: [{ url: 'https://worm.wtf/waitlist', known: false }],
      sources: [{ platform: 'telegram', handle: 'testnet_guide', postUrl: 'https://t.me/testnet_guide/13358', postedAt: 1000 }],
      sourceCount: 1,
      score: 0.9148,
      risk: { level: 'ok', reasons: [] },
      firstSeen: 1000,
      lastSeen: 1000,
    };
    const clean = drop('a');

    // Both the useFeed sanitization chain and reconcileFeedUpdate independently drop Worm.
    expect(publicDropItems(filterGamblingFeedItems([worm, clean])).map(it => it.id)).toEqual(['a']);

    const initial = reconcileFeedUpdate([], new Set(), { generatedAt: 1, items: [worm, clean] }, 'initial');
    expect(initial.items.map(it => it.id)).toEqual(['a', GIWA_FEED_ID]);

    const bg = reconcileFeedUpdate(initial.items, initial.knownIds, { generatedAt: 2, items: [worm, clean] }, 'background');
    expect(bg.items.map(it => it.id)).toEqual(['a', GIWA_FEED_ID]);
    expect(bg.pending).toEqual([]);
  });

  test('drops Tria Grand Prix paid Gacha draw while keeping ordinary Tria waitlist in UI state', () => {
    const triaGrandPrix: FeedItem = {
      id: '2ce90fe947dcb72c31e4c128ccac02abaffb37be',
      project: 'Tria',
      domain: 'tria.so',
      chains: ['Aptos', 'Ethereum', 'HyperEVM', 'Polygon'],
      taskTypes: ['social', 'waitlist'],
      summary:
        'New Airdrops : Tria (Hyperliquid & Decibel Perps) Reward : $10K pool x 9 rounds + daily $50 Gacha draw · Open Explore, Tap Tria Grand Prix Banner',
      links: [
        { url: 'https://join.tria.so/CLAIM', known: false },
        { url: 'https://join.tria.so/GRANDPRIX', known: false },
      ],
      sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/130748', postedAt: 1000 }],
      sourceCount: 1,
      score: 0.1881,
      risk: { level: 'ok', reasons: [] },
      cost: 'Free',
      firstSeen: 1000,
      lastSeen: 1000,
    };
    const triaWaitlist: FeedItem = {
      id: 'tria-waitlist-clean',
      project: 'Tria',
      domain: 'tria.so',
      chains: ['Ethereum'],
      taskTypes: ['waitlist'],
      summary: 'New Waitlist: Tria · Submit email to join early access waitlist.',
      links: [{ url: 'https://tria.so/waitlist', known: false }],
      sources: [{ platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/130749', postedAt: 1001 }],
      sourceCount: 1,
      score: 0.5,
      risk: { level: 'ok', reasons: [] },
      cost: 'Free',
      firstSeen: 1001,
      lastSeen: 1001,
    };

    expect(publicDropItems(filterGamblingFeedItems([triaGrandPrix, triaWaitlist])).map(it => it.id)).toEqual([
      'tria-waitlist-clean',
    ]);

    const initial = reconcileFeedUpdate([], new Set(), { generatedAt: 1, items: [triaGrandPrix, triaWaitlist] }, 'initial');
    expect(initial.items.map(it => it.id)).toEqual(['tria-waitlist-clean', GIWA_FEED_ID]);

    const bg = reconcileFeedUpdate(
      initial.items,
      initial.knownIds,
      { generatedAt: 2, items: [triaGrandPrix, triaWaitlist] },
      'background',
    );
    expect(bg.items.map(it => it.id)).toEqual(['tria-waitlist-clean', GIWA_FEED_ID]);
    expect(bg.pending).toEqual([]);
  });
});

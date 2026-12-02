import { describe, expect, test } from 'bun:test';
import { buildPrefetchScript } from './vite.config';

/** Runs the emitted prefetch script for one location hash and returns the URLs it requested. */
function prefetchFor(hash: string): string[] {
  const fetched: string[] = [];
  const win: { __RADAR_PREFETCH__?: unknown } = {};
  const fetch = (url: string) => {
    fetched.push(url);
    return Promise.resolve({ ok: true, json: () => ({}) });
  };
  new Function('window', 'location', 'fetch', buildPrefetchScript('/'))(win, { hash }, fetch);
  expect(win.__RADAR_PREFETCH__).toBeDefined();
  return fetched.sort();
}

describe('static prefetch script', () => {
  test('Tracker tab prefetches both radar feeds the tracker reads', () => {
    expect(prefetchFor('#tracker')).toEqual(['/data/airdrops.json', '/data/feed.json']);
  });

  test('other tabs prefetch only their own feed and Meta none', () => {
    expect(prefetchFor('#airdrops')).toEqual(['/data/airdrops.json']);
    expect(prefetchFor('#drops')).toEqual(['/data/feed.json']);
    expect(prefetchFor('#drops?type=testnet')).toEqual(['/data/feed.json']);
    expect(prefetchFor('#crypto')).toEqual(['/data/markets.json']);
    expect(prefetchFor('#meta')).toEqual([]);
  });
});

import { describe, expect, test } from 'bun:test';
import type { FeedItem } from '../../shared/types';
import {
  buildChainOptions,
  readDropsHashParams,
  searchesWholeFeed,
  tryCommitPendingDropsHash,
  visibleChainOptions,
  writeDropsHashParams,
  type ParsedHashParams,
} from './useDropsFilters';

function chainDrop(id: string, chains: string[], curated = false): FeedItem {
  return {
    id, project: id, chains, curated: curated || undefined, taskTypes: [], summary: '', links: [], sources: [],
    sourceCount: 1, score: 0, risk: { level: 'ok', reasons: [] }, firstSeen: 0, lastSeen: 0,
  };
}

function withMockBrowserHash(initialHash: string, fn: (getHash: () => string, setHash: (h: string) => void) => void) {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevHistory = (globalThis as Record<string, unknown>).history;
  let currentHash = initialHash;

  const mockHistory = {
    state: null,
    replaceState(_state: unknown, _unused: string, url?: string | URL | null) {
      if (typeof url === 'string') currentHash = url;
    },
  };
  const mockWindow = {
    location: {
      get hash() {
        return currentHash;
      },
      set hash(v: string) {
        currentHash = v;
      },
    },
  };

  Object.defineProperty(globalThis, 'window', { value: mockWindow, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'history', { value: mockHistory, configurable: true, writable: true });
  try {
    fn(
      () => currentHash,
      h => {
        currentHash = h;
      },
    );
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
    if (prevHistory === undefined) delete (globalThis as Record<string, unknown>).history;
    else Object.defineProperty(globalThis, 'history', { value: prevHistory, configurable: true, writable: true });
  }
}

const FILTERED: ParsedHashParams = {
  showEnded: false,
  taskType: 'testnet',
  chain: 'Base',
  hideRisk: true,
  minSources: 1,
  sort: 'score',
  sourcePlatform: 'all',
  query: 'mega',
};

describe('useDropsFilters hash sync across tab switches', () => {
  test('keeps syncPendingRef true when writeDropsHashParams returns early on another tab and commits once Drops is active again', () => {
    withMockBrowserHash('#airdrops', (getHash, setHash) => {
      const pendingRef = { current: true };

      // Another tab is active: writer returns false and must NOT clear pendingRef or touch #airdrops.
      expect(tryCommitPendingDropsHash(pendingRef, FILTERED)).toBe(false);
      expect(pendingRef.current).toBe(true);
      expect(getHash()).toBe('#airdrops');

      // Once Drops becomes active again, the pending filter serialization succeeds and clears pendingRef.
      setHash('#drops');
      expect(tryCommitPendingDropsHash(pendingRef, FILTERED)).toBe(true);
      expect(pendingRef.current).toBe(false);
      expect(getHash()).toBe('#drops?type=testnet&chain=Base&q=mega');
    });
  });

  test('flushes pending filters while still on Drops (including empty initial hash) before leaving tab', () => {
    withMockBrowserHash('', getHash => {
      const pendingRef = { current: true };
      expect(writeDropsHashParams(FILTERED)).toBe(true);
      expect(getHash()).toBe('#drops?type=testnet&chain=Base&q=mega');

      expect(tryCommitPendingDropsHash(pendingRef, FILTERED)).toBe(true);
      expect(pendingRef.current).toBe(false);
    });
  });
});

describe('Drops chain strip', () => {
  const names = (options: [string, number][]) => options.map(([name]) => name);

  test('keeps every chain, so a single-drop chain is never cut', () => {
    const items = Array.from({ length: 13 }, (_, i) => chainDrop(`d${i}`, [`Chain ${i}`]));
    items.push(chainDrop('giwa', ['GIWA Sepolia'], true));
    expect(names(buildChainOptions(items, 'All'))).toHaveLength(14);
    expect(names(buildChainOptions(items, 'All')).at(-1)).toBe('GIWA Sepolia');
    // An active chain that lost all its drops stays selectable.
    expect(names(buildChainOptions(items, 'Gone'))).toContain('Gone');
  });

  test('sorts by drop count and folds chains past the top window unless active or curated', () => {
    expect(buildChainOptions([chainDrop('a', ['X', 'Y']), chainDrop('b', ['X'])], 'All')).toEqual([['X', 2], ['Y', 1]]);
    const options = Array.from({ length: 12 }, (_, i) => [`Chain ${i}`, 12 - i] as [string, number]);
    const none = () => false;
    expect(visibleChainOptions(options, false, none, 8)).toEqual(options.slice(0, 8));
    expect(visibleChainOptions(options, true, none, 8)).toEqual(options);
    const pinned = (name: string) => name === 'Chain 10';
    expect(names(visibleChainOptions(options, false, pinned, 8))).toEqual([...names(options.slice(0, 8)), 'Chain 10']);
    // Expanded, the pinned chain keeps its place and the rest follow.
    expect(names(visibleChainOptions(options, true, pinned, 8))).toEqual([
      ...names(options.slice(0, 8)), 'Chain 10', 'Chain 8', 'Chain 9', 'Chain 11',
    ]);
    // A pinned chain inside the top window is not repeated.
    expect(visibleChainOptions(options, false, name => name === 'Chain 1', 8)).toEqual(options.slice(0, 8));
  });
});

describe('Drops source platform', () => {
  test('preserves a valid platform in the shareable hash and removes it on reset', () => {
    withMockBrowserHash('#drops', (getHash) => {
      expect(writeDropsHashParams({ ...FILTERED, sourcePlatform: 'x' })).toBe(true);
      expect(getHash()).toContain('platform=x');
      expect(readDropsHashParams().sourcePlatform).toBe('x');
      expect(writeDropsHashParams(FILTERED)).toBe(true);
      expect(getHash()).not.toContain('platform=');
      expect(readDropsHashParams().sourcePlatform).toBe('all');
    });
  });

  test('ignores unrecognized platform values', () => {
    withMockBrowserHash('#drops?platform=reddit', () => {
      expect(readDropsHashParams().sourcePlatform).toBe('all');
    });
  });
});

test('the ended filter survives in the URL, and any narrowing filter needs the whole feed', () => {
  withMockBrowserHash('#drops', getHash => {
    const defaults = readDropsHashParams();
    expect(defaults.showEnded).toBe(false);
    expect(searchesWholeFeed(defaults)).toBe(false);
    expect(searchesWholeFeed({ ...defaults, sort: 'new' })).toBe(false);
    expect(searchesWholeFeed({ ...defaults, query: 'grass' })).toBe(true);
    writeDropsHashParams({ ...defaults, showEnded: true });
    expect(getHash()).toBe('#drops?ended=show');
    expect(readDropsHashParams().showEnded).toBe(true);
  });
});

import { useCallback, useEffect, useState } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { FeedSort } from '../lib/feedFetch';
import { useAirdropFeed } from './useAirdropFeed';
import { getTabGroupMeta } from './useDashboardTabs';
import { useFeed } from './useFeed';
import { useMarkets } from './useMarkets';
import { useSourcesHealth } from './useSourcesHealth';

interface Input {
  tab: string;
  sort: FeedSort;
  /** Load every drop, not only the first page. */
  allDrops?: boolean;
  onItemsChange: (items: readonly FeedItem[]) => void;
  onCardsChange: (cards: readonly Card[]) => void;
  /** Feed hooks; tests inject their own so module mocks never leak across test files. */
  hooks?: FeedHooks;
}

export interface FeedHooks {
  useFeed: typeof useFeed;
  useAirdropFeed: typeof useAirdropFeed;
  useMarkets: typeof useMarkets;
  useSourcesHealth: typeof useSourcesHealth;
}

const REAL_HOOKS: FeedHooks = { useFeed, useAirdropFeed, useMarkets, useSourcesHealth };

export function useActiveDashboardFeeds({ tab, sort, allDrops = false, onItemsChange, onCardsChange, hooks = REAL_HOOKS }: Input) {
  const { useFeed: useFeedHook, useAirdropFeed: useAirdropFeedHook, useMarkets: useMarketsHook, useSourcesHealth: useSourcesHealthHook } = hooks;
  const marketActive = getTabGroupMeta(tab).group === 'MARKETS';
  // The Tracker merges both radar feeds, so each feed runs on its own tab and on Tracker.
  const drops = useFeedHook(sort, tab === 'drops' || tab === 'tracker', onItemsChange, allDrops);
  // Only enrich Drops with curated cross-links when its own visible data needs them.
  // The Tracker merges both feeds, so it needs radar cards for its cross-links.
  const crossLinksNeeded = tab === 'drops' && drops.items.some(item => Boolean(item.radarId));
  const hydrateRadarLinks = useAfterPaint(crossLinksNeeded);
  const airdrops = useAirdropFeedHook(onCardsChange, tab === 'airdrops' || tab === 'tracker' || hydrateRadarLinks);
  const market = useMarketsHook(marketActive);
  const activeLoading =
    tab === 'drops'
      ? drops.loading
      : tab === 'airdrops'
        ? airdrops.loading
        : tab === 'tracker'
          ? airdrops.loading || drops.loading
          : marketActive && market.loading;
  // Footer provenance and source health are secondary to the requested panel.
  const sourcesEnabled = useAfterPaint(!activeLoading, true);
  const sourceHealth = useSourcesHealthHook(sourcesEnabled);
  const refresh = useCallback(() => {
    if (tab === 'drops' || tab === 'tracker') drops.refresh();
    if (tab === 'airdrops' || tab === 'tracker') airdrops.refresh();
    if (marketActive) market.refresh();
    if (sourcesEnabled) sourceHealth.refresh();
  }, [tab, marketActive, sourcesEnabled, drops, airdrops, market, sourceHealth]);

  return { drops, airdrops, market, sourceHealth, activeLoading, refresh };
}

// Defer secondary requests until the browser has had a paint opportunity.
function useAfterPaint(ready: boolean, keepEnabled = false): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (!ready) {
      if (!keepEnabled) setPainted(false);
      return;
    }
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setPainted(true)); });
    return () => cancelAnimationFrame(frame);
  }, [ready, keepEnabled]);
  return (ready || keepEnabled) && painted;
}

import { useEffect, useMemo, useState } from 'react';
import type { MarketSection, SourceHealth } from '../../shared/types';

import { DROPS_MAX_AGE, freshness } from '../../shared/freshness';

export const STALE_AGE_MS = DROPS_MAX_AGE;
const HEADER_CLOCK_TICK_MS = 60_000;

export interface DashboardHeaderDerivedInput {
  tab: string;
  marketSections: MarketSection[] | null;
  marketsGeneratedAt?: number | null;
  marketsFailed?: boolean;
  marketsIsLiveApi?: boolean;
  dropsCount: number;
  dropsGeneratedAt: number | null;
  dropsFailed?: boolean;
  dropsIsLiveApi?: boolean;
  airdropsFetchedAt: number | null | undefined;
  airdropsFailed?: boolean;
  airdropsIsLiveApi?: boolean;
  cardsCount: number;
  /** Entries in the tracker store; the Tracker tab has no feed to describe. */
  trackerCount?: number;
  now?: number;
}

export interface DashboardHeaderDerived {
  totalCount: number;
  headerFetchedAt: number | null;
  headerFailed: boolean;
  headerIsLiveApi: boolean;
  headerStale: boolean;
  isMarketTab: boolean;
}

/**
 * Pure header status derivation for Drops, Airdrops, and Market tabs.
 * Extracted for deterministic unit testing without DOM mounting.
 */
export function deriveDashboardHeaderState(input: DashboardHeaderDerivedInput): DashboardHeaderDerived {
  const {
    tab,
    marketSections,
    marketsFailed = false,
    marketsIsLiveApi = false,
    dropsCount,
    dropsGeneratedAt,
    dropsFailed = false,
    dropsIsLiveApi = false,
    airdropsFetchedAt,
    airdropsFailed = false,
    airdropsIsLiveApi = false,
    cardsCount,
    trackerCount,
    now = Date.now(),
  } = input;

  if (tab === 'drops') {
    const stale = freshness('drops', dropsGeneratedAt, dropsFailed, now) === 'stale';
    return {
      totalCount: dropsCount,
      headerFetchedAt: dropsGeneratedAt && dropsGeneratedAt > 0 && dropsGeneratedAt <= now ? dropsGeneratedAt : null,
      headerFailed: dropsFailed,
      headerIsLiveApi: dropsIsLiveApi,
      headerStale: stale,
      isMarketTab: false,
    };
  }

  if (tab === 'airdrops') {
    const fetchedAt = airdropsFetchedAt ?? null;
    const stale = freshness('airdrops', fetchedAt, airdropsFailed, now) === 'stale';
    return {
      totalCount: cardsCount,
      headerFetchedAt: fetchedAt && fetchedAt > 0 && fetchedAt <= now ? fetchedAt : null,
      headerFailed: airdropsFailed,
      headerIsLiveApi: airdropsIsLiveApi,
      headerStale: stale,
      isMarketTab: false,
    };
  }

  // The Tracker is local state; the header pill reports the tracked count instead of a feed status.
  if (tab === 'tracker') {
    return {
      totalCount: trackerCount ?? 0,
      headerFetchedAt: null,
      headerFailed: false,
      headerIsLiveApi: false,
      headerStale: false,
      isMarketTab: false,
    };
  }

  if (tab === 'meta') {
    return {
      totalCount: 0,
      headerFetchedAt: null,
      headerFailed: false,
      headerIsLiveApi: false,
      headerStale: false,
      isMarketTab: false,
    };
  }

  const activeMarket = marketSections?.find(s => s.id === tab);
  const fetchedAt = activeMarket?.fetchedAt ?? null;
  const failed = marketsFailed || activeMarket?.refreshFailed === true;
  const stale = Boolean(activeMarket?.stale) || freshness('markets:' + tab, fetchedAt, failed, now) === 'stale';

  return {
    totalCount: activeMarket?.rows.length ?? 0,
    headerFetchedAt: fetchedAt && fetchedAt > 0 && fetchedAt <= now ? fetchedAt : null,
    headerFailed: failed,
    headerIsLiveApi: marketsIsLiveApi,
    headerStale: stale,
    isMarketTab: true,
  };
}

interface Input extends Omit<DashboardHeaderDerivedInput, 'now'> {
  sources: SourceHealth[];
  visitedTabs: Set<string>;
}

/**
 * Values App derives from the polling hooks for header/panels: X availability,
 * lazily-mounted market sections, and the active tab's counts/fetch time/status/staleness.
 * Keeps App a pure composition shell.
 */
export function useDashboardDerived(input: Input): {
  xUnavailable: boolean;
  mountedMarkets: MarketSection[];
  totalCount: number;
  headerFetchedAt: number | null;
  headerFailed: boolean;
  headerIsLiveApi: boolean;
  headerStale: boolean;
  isMarketTab: boolean;
} {
  const { sources, marketSections, visitedTabs } = input;

  const xUnavailable = useMemo(() => {
    const xSources = sources.filter(s => s.platform === 'x');
    return xSources.length > 0 && xSources.every(s => s.status === 'down');
  }, [sources]);

  const mountedMarkets = useMemo(
    () => (marketSections ?? []).filter(s => visitedTabs.has(s.id)),
    [marketSections, visitedTabs],
  );

  // Re-render periodically so time-based staleness advances between data updates.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick(t => t + 1), HEADER_CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const header = deriveDashboardHeaderState({ ...input, now: Date.now() });

  return {
    xUnavailable,
    mountedMarkets,
    ...header,
  };
}

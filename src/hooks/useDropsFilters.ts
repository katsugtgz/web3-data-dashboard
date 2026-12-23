import { isEndedDrop } from '../../shared/deadline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeedItem, FeedSourceRef, TaskType } from '../../shared/types';
import { TASK_TYPES } from '../../shared/constants';
import { isDropsQueryHash, safeReplaceHash } from './useDashboardTabs';

import { hasFeedSourcePlatform } from '../lib/feedDisplay';
import type { FeedSort } from '../lib/feedFetch';

export type DropsSort = FeedSort;
export const DROPS_PAGE_STEP = 24;
const HASH_SYNC_DEBOUNCE_MS = 250;

export type ChainOption = [name: string, count: number];

/** Every chain in the feed, most drops first (ties keep first-appearance order). No cap: a cut chain cannot be filtered. */
export function buildChainOptions(items: readonly FeedItem[], activeChain: string): ChainOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const c of item.chains) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  const options: ChainOption[] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (activeChain !== 'All' && !options.some(([name]) => name === activeChain)) {
    options.push([activeChain, counts.get(activeChain) ?? 0]);
  }
  return options;
}

/**
 * Chains shown in the strip. Past the top `max` window a chain is normally
 * folded away, except while active or curated, so those stay one click away.
 */
export function visibleChainOptions(
  options: readonly ChainOption[],
  showAll: boolean,
  isPinned: (name: string) => boolean,
  max: number,
): ChainOption[] {
  const top = options.slice(0, max);
  const rest = options.slice(max);
  const pinned = rest.filter(([name]) => isPinned(name));
  if (showAll) return [...top, ...pinned, ...rest.filter(([name]) => !isPinned(name))];
  return pinned.length > 0 ? [...top, ...pinned] : top;
}

export const DROPS_SOURCE_OPTIONS = [
  ['all', 'All'], ['x', 'X / Twitter'], ['telegram', 'Telegram'], ['feed', 'RSS / API'],
  ['sheet', 'Sheets'], ['surf', 'Surf'],
] as const satisfies readonly (readonly ['all' | FeedSourceRef['platform'], string])[];

export type DropsSourcePlatform = (typeof DROPS_SOURCE_OPTIONS)[number][0];

export interface ParsedHashParams {
  taskType: 'All' | TaskType;
  chain: string;
  hideRisk: boolean;
  /** Drops whose deadline passed are left out unless this is on. */
  showEnded: boolean;
  minSources: number;
  sort: DropsSort;
  sourcePlatform: DropsSourcePlatform;
  query: string;
}

const DEFAULT_FILTERS: ParsedHashParams = {
  taskType: 'All', chain: 'All', hideRisk: true, showEnded: false, minSources: 1, sort: 'score', sourcePlatform: 'all', query: '',
};

/** Filters other than sort look for specific drops, so they need the whole feed and not just its first page. */
export function searchesWholeFeed(f: ParsedHashParams): boolean {
  return (
    f.taskType !== 'All' || f.chain !== 'All' || !f.hideRisk || f.showEnded || f.minSources > 1 ||
    f.sourcePlatform !== 'all' || f.query.trim() !== ''
  );
}

const VALID_TASK_TYPES = new Set<string>(TASK_TYPES);

export function readDropsHashParams(): ParsedHashParams {
  const hash = window.location.hash.replace(/^#/, '');
  const qIdx = hash.indexOf('?');
  const tab = qIdx >= 0 ? hash.slice(0, qIdx) : hash;
  if (tab && tab !== 'drops') return DEFAULT_FILTERS;
  const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
  const rawType = params.get('type') ?? 'All';
  const taskType = VALID_TASK_TYPES.has(rawType) ? (rawType as TaskType) : 'All';
  const chain = params.get('chain') || 'All';
  const hideRisk = params.get('risk') !== 'show';
  const showEnded = params.get('ended') === 'show';
  const minSources = Math.min(3, Math.max(1, Number.parseInt(params.get('min') ?? '1', 10) || 1));
  const sort: DropsSort = params.get('sort') === 'new' ? 'new' : 'score';
  const rawPlatform = params.get('platform');
  const sourcePlatform = DROPS_SOURCE_OPTIONS.find(([value]) => value === rawPlatform)?.[0] ?? 'all';
  const query = params.get('q') ?? '';
  return { taskType, chain, hideRisk, showEnded, minSources, sort, sourcePlatform, query };
}

export function writeDropsHashParams(state: ParsedHashParams): boolean {
  const currentTab = window.location.hash.replace(/^#/, '').split('?')[0];
  if (currentTab && currentTab !== 'drops' && currentTab !== 'main') return false;
  const params = new URLSearchParams();
  if (state.taskType !== 'All') params.set('type', state.taskType);
  if (state.chain !== 'All') params.set('chain', state.chain);
  if (!state.hideRisk) params.set('risk', 'show');
  if (state.showEnded) params.set('ended', 'show');
  if (state.minSources > 1) params.set('min', String(state.minSources));
  if (state.sort !== 'score') params.set('sort', state.sort);
  if (state.sourcePlatform !== 'all') params.set('platform', state.sourcePlatform);
  if (state.query.trim()) params.set('q', state.query.trim());
  const qs = params.toString();
  const nextHash = qs ? `#drops?${qs}` : '#drops';
  if (window.location.hash !== nextHash) {
    safeReplaceHash(nextHash);
  }
  return true;
}

export function tryCommitPendingDropsHash(
  pendingRef: { current: boolean },
  state: ParsedHashParams,
  writer: (next: ParsedHashParams) => boolean = writeDropsHashParams,
): boolean {
  if (!pendingRef.current) return false;
  if (!writer(state)) return false;
  pendingRef.current = false;
  return true;
}

export function useDropsFilterControls(isActive: boolean) {
  const [filters, setFilters] = useState(readDropsHashParams);
  const [limit, setLimit] = useState(DROPS_PAGE_STEP);
  const [allRequested, setAllRequested] = useState(false);
  const syncPendingRef = useRef(false);
  const filtersRef = useRef(filters);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash;
      if (hash === '') {
        cancelPendingTimer();
        syncPendingRef.current = false;
        setFilters(DEFAULT_FILTERS);
        setLimit(DROPS_PAGE_STEP);
        return;
      }
      if (!isDropsQueryHash(hash)) return;
      cancelPendingTimer();
      syncPendingRef.current = false;
      setFilters(readDropsHashParams());
      setLimit(DROPS_PAGE_STEP);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [cancelPendingTimer]);

  // Once the whole feed was needed it stays loaded, so clearing a search does not shrink the list.
  const needsWholeFeed = searchesWholeFeed(filters);
  if (needsWholeFeed && !allRequested) setAllRequested(true);
  const requestAll = useCallback(() => setAllRequested(true), []);

  useEffect(() => {
    filtersRef.current = filters;
    if (!syncPendingRef.current || !isActive) return;
    const id = setTimeout(() => {
      debounceTimerRef.current = null;
      tryCommitPendingDropsHash(syncPendingRef, filters);
    }, HASH_SYNC_DEBOUNCE_MS);
    debounceTimerRef.current = id;
    return () => {
      clearTimeout(id);
      if (debounceTimerRef.current === id) debounceTimerRef.current = null;
    };
  }, [filters, isActive]);

  const flushHashSync = useCallback(() => {
    cancelPendingTimer();
    tryCommitPendingDropsHash(syncPendingRef, filtersRef.current);
  }, [cancelPendingTimer]);

  const updateFilters = useCallback((updater: (prev: ParsedHashParams) => ParsedHashParams) => {
    syncPendingRef.current = true;
    setFilters(updater);
    setLimit(DROPS_PAGE_STEP);
  }, []);

  const setTaskType = useCallback(
    (nextTaskType: ParsedHashParams['taskType']) => updateFilters(prev => ({ ...prev, taskType: nextTaskType })),
    [updateFilters],
  );
  const setChain = useCallback(
    (nextChain: string) => updateFilters(prev => ({ ...prev, chain: nextChain })),
    [updateFilters],
  );
  const toggleHideRisk = useCallback(
    () => updateFilters(prev => ({ ...prev, hideRisk: !prev.hideRisk })),
    [updateFilters],
  );
  const toggleShowEnded = useCallback(
    () => updateFilters(prev => ({ ...prev, showEnded: !prev.showEnded })),
    [updateFilters],
  );
  const setMinSources = useCallback(
    (nextMinSources: number) => updateFilters(prev => ({ ...prev, minSources: nextMinSources })),
    [updateFilters],
  );
  const setSort = useCallback(
    (nextSort: DropsSort) => updateFilters(prev => ({ ...prev, sort: nextSort })),
    [updateFilters],
  );
  const setSourcePlatform = useCallback(
    (sourcePlatform: DropsSourcePlatform) => updateFilters(prev => ({ ...prev, sourcePlatform })),
    [updateFilters],
  );
  const setQuery = useCallback(
    (nextQuery: string) => updateFilters(prev => ({ ...prev, query: nextQuery })),
    [updateFilters],
  );
  const resetFilters = useCallback(() => updateFilters(() => DEFAULT_FILTERS), [updateFilters]);

  return { ...filters, limit, setLimit, allRequested, requestAll, setTaskType, setChain, toggleHideRisk, toggleShowEnded, setMinSources, setSort, setSourcePlatform, setQuery, resetFilters, flushHashSync };
}

export function useDropsFilters(items: FeedItem[], controls: ReturnType<typeof useDropsFilterControls>) {
  const { taskType, chain, hideRisk, showEnded, minSources, sort, sourcePlatform, query, limit, setLimit } = controls;
  const chainOptions = useMemo(() => buildChainOptions(items, chain), [items, chain]);
  const curatedChains = useMemo(() => new Set(items.flatMap(it => (it.curated ? it.chains : []))), [items]);

  const { visible, endedCount } = useMemo(() => {
    const now = Date.now();
    const q = query.trim().toLowerCase();
    const filtered = items.filter(it => {
      if (hideRisk && it.risk.level === 'risk') return false;
      if (it.sourceCount < minSources) return false;
      if (sourcePlatform !== 'all' && !hasFeedSourcePlatform(it.sources, sourcePlatform)) return false;
      if (taskType !== 'All' && !it.taskTypes.includes(taskType)) return false;
      if (chain !== 'All' && !it.chains.includes(chain)) return false;
      if (!q) return true;
      return (
        it.project.toLowerCase().includes(q) ||
        (it.ticker?.toLowerCase().includes(q) ?? false) ||
        (it.domain?.toLowerCase().includes(q) ?? false) ||
        it.summary.toLowerCase().includes(q) ||
        it.chains.some(c => c.toLowerCase().includes(q))
      );
    });
    const open = filtered.filter(it => !isEndedDrop(it, now));
    const shown = (showEnded ? filtered : open).slice().sort((a, b) => {
      if (sort === 'new') return b.lastSeen - a.lastSeen || b.score - a.score;
      return b.score - a.score || b.lastSeen - a.lastSeen;
    });
    return { visible: shown, endedCount: filtered.length - open.length };
  }, [items, hideRisk, showEnded, minSources, taskType, chain, sourcePlatform, query, sort]);

  const rendered = useMemo(() => visible.slice(0, limit), [visible, limit]);
  const remaining = Math.max(0, visible.length - rendered.length);
  const hasAnyFilter =
    sort !== 'score' ||
    searchesWholeFeed({ taskType, chain, hideRisk, showEnded, minSources, sort, sourcePlatform, query });

  return {
    chainOptions,
    curatedChains,
    visible,
    rendered,
    remaining,
    /** Drops matching the other filters whose deadline has passed. */
    endedCount,
    hasAnyFilter,
    ...controls,
    showMore: () => setLimit(l => l + DROPS_PAGE_STEP),
    showAll: () => setLimit(Number.MAX_SAFE_INTEGER),
  };
}

export type DropsFiltersState = ReturnType<typeof useDropsFilters>;

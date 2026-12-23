import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { publicDropItems } from '../../shared/publicDrops';
import { filterGamblingFeedItems } from '../../shared/gamblingFilter';
import type { FeedItem } from '../../shared/types';
import { createFeedSession, reconcileFeedUpdate, type FeedSort } from '../lib/feedFetch';
import { createPollLifecycle, type PollMode } from '../lib/polling';
import { mergeFullFeed, useFullFeed, type FullFeedStatus } from './useFullFeed';

const FEED_POLL_MS = 60_000;

export interface FeedState {
  items: FeedItem[];
  pendingCount: number;
  generatedAt: number | null;
  isLiveApi: boolean;
  loading: boolean;
  failed: boolean;
  applyPending: () => void;
  refresh: () => void;
  /** Live lookup of the currently visible feed state, for freshness-sensitive consumers. */
  getVisibleItems: () => FeedItem[];
  /** The server has drops beyond the first page. */
  hasMore: boolean;
  /** Loading state of the drops beyond the first page. */
  rest: FullFeedStatus;
  retryRest: () => void;
}

type SortedFeedState = Omit<FeedState, 'rest' | 'retryRest'> & { pendingItems: FeedItem[] };

function countUnseenPending(items: FeedItem[], pendingItems: FeedItem[]): number {
  if (pendingItems.length === 0) return 0;
  const visibleIds = new Set(items.map(it => it.id));
  return pendingItems.reduce((acc, it) => (visibleIds.has(it.id) ? acc : acc + 1), 0);
}

function useSortedFeed(sort: FeedSort, enabled: boolean): SortedFeedState {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [pendingItems, setPendingItems] = useState<FeedItem[]>([]);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [isLiveApi, setIsLiveApi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const [poll] = useState(createPollLifecycle);
  const [session] = useState(() => createFeedSession(undefined, { sort }));
  const knownIdsRef = useRef(new Set<string>());
  const hasLiveRef = useRef(false);

  // Mirrors of state for stable callbacks (no re-creation per render).
  const pendingItemsRef = useRef<FeedItem[]>([]);
  const itemsRef = useRef<FeedItem[]>([]);
  useEffect(() => {
    pendingItemsRef.current = pendingItems;
    itemsRef.current = items;
    knownIdsRef.current = new Set(items.map(it => it.id));
  }, [pendingItems, items]);

  const fetchNow = useCallback((mode: PollMode) => {
    if (mode === 'manual' || (mode === 'initial' && itemsRef.current.length === 0)) {
      setLoading(true);
    }
    const { signal, skipped } = poll.beginRequest(mode);
    if (skipped) return;

    session
      .fetch(signal, { resetResume: mode === 'manual' })
      .then(res => {
        if (signal.aborted) return;
        if (res.status === 200) {
          if (res.source === 'snapshot' && hasLiveRef.current) {
            poll.settle(false);
            setFailed(true);
            setLoading(false);
            return;
          }
          const isLiveResult = res.source === 'api';
          const known = knownIdsRef.current ?? new Set<string>();
          const cleanItems = publicDropItems(filterGamblingFeedItems(res.body.items));
          const cleanBody = cleanItems === res.body.items ? res.body : { ...res.body, items: cleanItems };
          // Never label retained snapshot items as live, even during a partial
          // cursor scan. The first complete live result replaces fallback data.
          const updateMode = isLiveResult && !hasLiveRef.current ? 'initial' : mode;
          const update = reconcileFeedUpdate(itemsRef.current, known, cleanBody, updateMode);
          if (update.preserved) {
            poll.settle(true);
            setLoading(false);
            return;
          }
          hasLiveRef.current = isLiveResult;
          setIsLiveApi(isLiveResult);
          setHasMore(isLiveResult && res.body.hasMore === true);
          if (update.generatedAt !== null) {
            setGeneratedAt(update.generatedAt);
          }
          knownIdsRef.current = update.knownIds;
          itemsRef.current = update.items;
          pendingItemsRef.current = update.pending ?? [];
          setItems(update.items);
          setPendingItems(update.pending ?? []);
        }
        // An available fallback is usable, but its failed live refresh is not a success.
        const liveFailed = res.status === 200 && res.source === 'snapshot' && res.liveFailed === true;
        poll.settle(!liveFailed);
        setFailed(liveFailed);
        setLoading(false);
      })
      .catch(() => {
        if (signal.aborted) return;
        poll.settle(false);
        setFailed(true);
        setLoading(false);
      });
  }, [poll, session]);

  const fetchNowRef = useRef(fetchNow);
  useEffect(() => {
    fetchNowRef.current = fetchNow;
  }, [fetchNow]);

  poll.useInterval(fetchNowRef, FEED_POLL_MS, enabled);

  const applyPending = useCallback(() => {
    const pending = pendingItemsRef.current;
    if (pending.length === 0) return;
    itemsRef.current = pending;
    pendingItemsRef.current = [];
    knownIdsRef.current = new Set(pending.map(it => it.id));
    setItems(pending);
    setPendingItems([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const newCount = countUnseenPending(items, pendingItems);
  const refresh = useCallback(() => fetchNow('manual'), [fetchNow]);

  // Freshness check for first-copy: the queued snapshot may be stale; risk is
  // validated against what the feed actually shows NOW.
  const getVisibleItems = useCallback(() => itemsRef.current, []);

  return {
    items,
    pendingItems,
    pendingCount: newCount,
    hasMore,
    generatedAt,
    isLiveApi,
    loading,
    failed,
    applyPending,
    refresh,
    getVisibleItems,
  };
}

// Exactly two bounded datasets. A sort never borrows the other's displayed items,
// pending results, cursor or validators; only the selected session can poll.
// `wantsAll` adds the drops beyond the first page, shared by both sorts.
export function useFeed(
  sort: FeedSort,
  enabled: boolean,
  onItemsChange?: (items: readonly FeedItem[]) => void,
  wantsAll = false,
): FeedState {
  const score = useSortedFeed('score', enabled && sort === 'score');
  const newest = useSortedFeed('new', enabled && sort === 'new');
  const { pendingItems, items: head, hasMore, getVisibleItems: getHead, ...active } = sort === 'new' ? newest : score;

  const full = useFullFeed(enabled && wantsAll && hasMore);
  const rest = hasMore ? full.items : NO_ITEMS;
  const items = useMemo(() => mergeFullFeed(head, rest, pendingItems), [head, rest, pendingItems]);

  const restRef = useRef(rest);
  const pendingRef = useRef(pendingItems);
  const onItemsChangeRef = useRef(onItemsChange);
  useEffect(() => {
    restRef.current = rest;
    pendingRef.current = pendingItems;
    onItemsChangeRef.current = onItemsChange;
  }, [rest, pendingItems, onItemsChange]);

  // An open drawer closes when its drop leaves the list. An empty list before the first load is not a removal.
  const hasLoaded = items.length > 0;
  useEffect(() => {
    if (hasLoaded) onItemsChangeRef.current?.(items);
  }, [items, hasLoaded]);

  const getVisibleItems = useCallback(
    () => mergeFullFeed(getHead(), restRef.current, pendingRef.current),
    [getHead],
  );

  return { ...active, items, hasMore, rest: full.status, retryRest: full.retry, getVisibleItems };
}

const NO_ITEMS: readonly FeedItem[] = [];

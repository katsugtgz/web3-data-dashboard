import { useCallback, useEffect, useRef, useState } from 'react';
import { isPublicDropNoise } from '../../shared/dropNoise';
import { filterGamblingFeedItems } from '../../shared/gamblingFilter';
import type { FeedItem } from '../../shared/types';
import { createFeedSession, reconcileFeedUpdate, type FeedSort } from '../lib/feedFetch';
import { createPollLifecycle, type PollMode } from '../lib/polling';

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
}

function countUnseenPending(items: FeedItem[], pendingItems: FeedItem[]): number {
  if (pendingItems.length === 0) return 0;
  const visibleIds = new Set(items.map(it => it.id));
  return pendingItems.reduce((acc, it) => (visibleIds.has(it.id) ? acc : acc + 1), 0);
}

function useSortedFeed(sort: FeedSort, enabled: boolean, onItemsChange?: (nextItems: readonly FeedItem[]) => void): FeedState {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [pendingItems, setPendingItems] = useState<FeedItem[]>([]);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [isLiveApi, setIsLiveApi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [poll] = useState(createPollLifecycle);
  const [session] = useState(() => createFeedSession(undefined, { sort }));
  const knownIdsRef = useRef(new Set<string>());
  const hasLiveRef = useRef(false);
  const onItemsChangeRef = useRef(onItemsChange);
  useEffect(() => {
    onItemsChangeRef.current = onItemsChange;
  }, [onItemsChange]);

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
          const cleanItems = filterGamblingFeedItems(res.body.items).filter(i=>!isPublicDropNoise(i));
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
          if (update.generatedAt !== null) {
            setGeneratedAt(update.generatedAt);
          }
          knownIdsRef.current = update.knownIds;
          itemsRef.current = update.items;
          pendingItemsRef.current = update.pending ?? [];
          setItems(update.items);
          setPendingItems(update.pending ?? []);
          onItemsChangeRef.current?.(update.items);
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
    onItemsChangeRef.current?.(pending);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const newCount = countUnseenPending(items, pendingItems);
  const refresh = useCallback(() => fetchNow('manual'), [fetchNow]);

  // Freshness check for first-copy: the queued snapshot may be stale; risk is
  // validated against what the feed actually shows NOW.
  const getVisibleItems = useCallback(() => itemsRef.current, []);

  return {
    items,
    pendingCount: newCount,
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
export function useFeed(sort: FeedSort, enabled: boolean, onItemsChange?: (items: readonly FeedItem[]) => void): FeedState {
  const score = useSortedFeed('score', enabled && sort === 'score', onItemsChange);
  const newest = useSortedFeed('new', enabled && sort === 'new', onItemsChange);
  return sort === 'new' ? newest : score;
}

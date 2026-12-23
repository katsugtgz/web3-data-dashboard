import { useCallback, useEffect, useMemo, useState } from 'react';
import { publicDropItems } from '../../shared/publicDrops';
import { filterGamblingFeedItems } from '../../shared/gamblingFilter';
import type { FeedItem } from '../../shared/types';
import { createFeedSession, type FeedSession } from '../lib/feedFetch';

/**
 * The first page is polled every minute. The rest is fetched on demand and
 * refreshed slowly: it takes one request per 100 drops, and the Worker's daily
 * request quota is shared by every visitor.
 */
const FULL_FEED_REFRESH_MS = 5 * 60_000;
/** Backstop far above the feed's size, so a bad cursor chain cannot page forever. */
const FULL_FEED_LIMIT = 5_000;

export type FullFeedStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface FullFeedState {
  items: readonly FeedItem[];
  status: FullFeedStatus;
  retry: () => void;
}

/** One complete read of the feed. Null means nothing changed since the last read. */
export async function readFullFeed(session: FeedSession, signal: AbortSignal): Promise<FeedItem[] | null> {
  const res = await session.fetch(signal, { resetResume: true });
  if (res.status === 304) return null;
  // A saved snapshot or an unfinished scan is not the full live feed.
  if (res.source !== 'api' || res.body.cursor) throw new Error('Full feed unavailable');
  return publicDropItems(filterGamblingFeedItems(res.body.items));
}

/**
 * Adds the rest of the feed to the polled first page. The polled copy of a drop
 * always wins, and drops waiting behind the "new drops" button stay there.
 */
export function mergeFullFeed(
  head: FeedItem[],
  full: readonly FeedItem[],
  pending: readonly FeedItem[] = [],
): FeedItem[] {
  if (full.length === 0) return head;
  const seen = new Set(head.map(item => item.id));
  for (const item of pending) seen.add(item.id);
  const rest = full.filter(item => !seen.has(item.id));
  return rest.length === 0 ? head : [...head, ...rest];
}

const NONE: readonly FeedItem[] = [];

export function useFullFeed(wanted: boolean): FullFeedState {
  // Newest-first keeps page boundaries steady while scores change underneath.
  const [session] = useState(() => createFeedSession(undefined, { sort: 'new', limit: FULL_FEED_LIMIT }));
  const [items, setItems] = useState<readonly FeedItem[]>(NONE);
  const [status, setStatus] = useState<FullFeedStatus>('idle');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    const ctrl = new AbortController();
    let inFlight = false;
    let lastRun = 0;
    const load = () => {
      if (inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      lastRun = Date.now();
      setStatus(prev => (prev === 'ready' ? prev : 'loading'));
      readFullFeed(session, ctrl.signal)
        .then(next => {
          if (ctrl.signal.aborted) return;
          if (next) setItems(next);
          setStatus('ready');
        })
        .catch(() => {
          // A failed refresh drops the old copy: its risk labels can no longer be trusted.
          if (ctrl.signal.aborted) return;
          setItems(NONE);
          setStatus('failed');
        })
        .finally(() => {
          inFlight = false;
        });
    };
    const loadIfDue = () => {
      if (Date.now() - lastRun >= FULL_FEED_REFRESH_MS) load();
    };
    load();
    const id = setInterval(loadIfDue, FULL_FEED_REFRESH_MS);
    document.addEventListener('visibilitychange', loadIfDue);
    return () => {
      ctrl.abort();
      clearInterval(id);
      document.removeEventListener('visibilitychange', loadIfDue);
    };
  }, [wanted, session, attempt]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  return useMemo(() => ({ items, status, retry }), [items, status, retry]);
}

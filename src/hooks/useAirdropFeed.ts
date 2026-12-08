import { useCallback, useEffect, useRef, useState } from 'react';
import { applyGalxeSunsetToAirdropFeed } from '../../shared/galxeSunset';
import { earliestOpportunityCutoff, isOpportunityCardCurrent, pruneExpiredOpportunities, withOpportunities } from '../../shared/opportunities';
import { withOfficialTestnets } from '../../shared/officialTestnets';
import type { AirdropFeed, Card } from '../../shared/types';
import { getJson } from '../lib/api';
import { createPollLifecycle, type PollMode } from '../lib/polling';

export const POLL_MS = 120_000;

export interface AirdropFeedState {
  feed: AirdropFeed | null;
  loading: boolean;
  failed: boolean;
  isLiveApi: boolean;
  refresh: () => void;
  /** Live lookup of currently visible cards for freshness-sensitive brief revalidation. */
  getVisibleCards: () => Card[];
}

/** Polls /airdrops.json with ETag support. Pauses in background tabs and keeps the last loaded list on error. */
export function useAirdropFeed(onCardsChange?: (cards: readonly Card[]) => void, enabled = true): AirdropFeedState {
  const [feed, setFeed] = useState<AirdropFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [isLiveApi, setIsLiveApi] = useState(false);

  const [poll] = useState(createPollLifecycle);
  const etagRef = useRef<string | null>(null);
  const hasLiveRef = useRef(false);
  const feedRef = useRef<AirdropFeed | null>(null);
  const onCardsChangeRef = useRef(onCardsChange);

  useEffect(() => {
    onCardsChangeRef.current = onCardsChange;
  }, [onCardsChange]);

  const publishFeed = useCallback((next: AirdropFeed) => {
    feedRef.current = next;
    setFeed(next);
    onCardsChangeRef.current?.(next.cards);
  }, []);

  const nextExpiry = earliestOpportunityCutoff(feed?.cards ?? []);
  useEffect(() => {
    if (nextExpiry === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const current = feedRef.current;
      if (!current) return;
      const now = Date.now();
      const next = pruneExpiredOpportunities(current, now);
      if (next !== current) {
        publishFeed(next);
      } else {
        // A different response or a clock adjustment may move the next cutoff.
        const cutoff = earliestOpportunityCutoff(next.cards);
        if (cutoff !== undefined) {
          timer = setTimeout(check, Math.min(Math.max(0, cutoff - now), 2_147_483_647));
        }
      }
    };
    timer = setTimeout(check, Math.min(Math.max(0, nextExpiry - Date.now()), 2_147_483_647));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [nextExpiry, publishFeed]);

  const fetchNow = useCallback((mode: PollMode) => {
    if (mode !== 'background') setLoading(true);
    const { signal, skipped } = poll.beginRequest(mode);
    if (skipped) return;

    getJson<AirdropFeed>('/airdrops.json', etagRef.current, signal)
      .then(res => {
        if (signal.aborted) return;
        if (res.status === 200) {
          if (res.source === 'snapshot' && hasLiveRef.current) {
            poll.settle(false);
            setFailed(true);
            if (mode !== 'background') setLoading(false);
            return;
          }
          hasLiveRef.current = res.source === 'api';
          etagRef.current = res.etag;
          const now = Date.now();
          const sanitized = applyGalxeSunsetToAirdropFeed(withOpportunities(withOfficialTestnets(res.body), [], now), now);
          publishFeed(sanitized);
          setIsLiveApi(res.source === 'api');
        }
        const failedLive = res.status === 200 && res.liveFailed === true;
        poll.settle(!failedLive);
        setFailed(failedLive);
        if (mode !== 'background') setLoading(false);
      })
      .catch(() => {
        if (signal.aborted) return;
        poll.settle(false);
        setFailed(true);
        if (mode !== 'background') setLoading(false);
      });
  }, [poll, publishFeed]);

  const fetchNowRef = useRef(fetchNow);
  useEffect(() => {
    fetchNowRef.current = fetchNow;
  }, [fetchNow]);

  poll.useInterval(fetchNowRef, POLL_MS, enabled);

  const refresh = useCallback(() => fetchNow('manual'), [fetchNow]);
  const getVisibleCards = useCallback(() => {
    const now = Date.now();
    return (feedRef.current?.cards ?? []).filter(card => isOpportunityCardCurrent(card, now));
  }, []);

  return { feed, loading, failed: failed || feed?.refreshFailed === true, isLiveApi, refresh, getVisibleCards };
}

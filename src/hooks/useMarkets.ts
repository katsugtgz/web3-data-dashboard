import { useCallback, useEffect, useRef, useState } from 'react';
import { filterPublicMarkets } from '../../shared/publicMarkets';
import type { MarketsResponse } from '../../shared/types';
import { getJson } from '../lib/api';
import { createPollLifecycle, type PollMode } from '../lib/polling';

const POLL_MS = 120_000;

export interface MarketsState {
  markets: MarketsResponse | null;
  loading: boolean;
  failed: boolean;
  isLiveApi: boolean;
  refresh: () => void;
}

export function useMarkets(enabled = true): MarketsState {
  const [markets, setMarkets] = useState<MarketsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [isLiveApi, setIsLiveApi] = useState(false);

  const [poll] = useState(createPollLifecycle);
  const etagRef = useRef<string | null>(null);
  const hasLiveRef = useRef(false);

  const fetchNow = useCallback((mode: PollMode) => {
    if (mode !== 'background') setLoading(true);
    const { signal, skipped } = poll.beginRequest(mode);
    if (skipped) return;

    getJson<MarketsResponse>('/markets.json', etagRef.current, signal)
      .then(res => {
        if (signal.aborted) return;
        if (res.status === 200) {
          if (res.source === 'snapshot' && hasLiveRef.current) {
            // Transient outage: keep the live prices the user sees and flag the
            // refresh failure instead of silently swapping in a stale snapshot.
            poll.settle(false);
            setFailed(true);
            if (mode !== 'background') setLoading(false);
            return;
          }
          hasLiveRef.current = res.source === 'api';
          etagRef.current = res.etag;
          setMarkets(filterPublicMarkets(res.body));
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
  }, [poll]);

  const fetchNowRef = useRef(fetchNow);
  useEffect(() => {
    fetchNowRef.current = fetchNow;
  }, [fetchNow]);

  poll.useInterval(fetchNowRef, POLL_MS, enabled);

  const refresh = useCallback(() => fetchNow('manual'), [fetchNow]);

  return { markets, loading, failed, isLiveApi, refresh };
}

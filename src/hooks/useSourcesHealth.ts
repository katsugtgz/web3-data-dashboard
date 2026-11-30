import { useCallback, useEffect, useRef, useState } from 'react';
import { isGamblingSourceHandle } from '../../shared/gamblingFilter';
import type { SourceHealth } from '../../shared/types';
import { getJson } from '../lib/api';
import { createPollLifecycle, type PollMode } from '../lib/polling';

const SOURCES_POLL_MS = 180_000;

export function useSourcesHealth(enabled = true) {
  const [sources, setSources] = useState<SourceHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLiveApi, setIsLiveApi] = useState(false);
  const [failed, setFailed] = useState(false);

  const [poll] = useState(createPollLifecycle);
  const etagRef = useRef<string | null>(null);
  const hasLiveRef = useRef(false);

  const fetchNow = useCallback((mode: PollMode) => {
    const { signal, skipped } = poll.beginRequest(mode);
    if (skipped) return;
    getJson<SourceHealth[]>('/sources.json', etagRef.current, signal)
      .then(res => {
        if (signal.aborted) return;
        if (res.status === 200) {
          if (res.source === 'snapshot' && hasLiveRef.current) {
            poll.settle(false);
            setFailed(true);
            setLoading(false);
            return;
          }
          hasLiveRef.current = res.source === 'api';
          etagRef.current = res.etag;
          setSources(res.body.filter(s => !isGamblingSourceHandle(s.handle)));
          setIsLiveApi(res.source === 'api');
        }
        const failedLive = res.status === 200 && res.liveFailed === true;
        poll.settle(!failedLive);
        setFailed(failedLive);
        setLoading(false);
      })
      .catch(() => {
        if (!signal.aborted) {
          poll.settle(false);
          setFailed(true);
          setLoading(false);
        }
      });
  }, [poll]);

  const fetchNowRef = useRef(fetchNow);
  useEffect(() => {
    fetchNowRef.current = fetchNow;
  }, [fetchNow]);

  poll.useInterval(fetchNowRef, SOURCES_POLL_MS, enabled);

  const refresh = useCallback(() => fetchNow('manual'), [fetchNow]);
  return { sources, loading, isLiveApi: isLiveApi && !failed, failed, refresh };
}

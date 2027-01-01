import { useEffect, useState } from 'react';
import type { FeedItem, FeedSourceDetailResponse, FeedSourceRef } from '../../shared/types';
import { API_BASE } from '../lib/api';
import { canRequestSourceDetails, fetchDropSourceDetails, sourceDetailIdentity, type SourceDetailIdentity } from '../lib/dropSourceDetails';

export type SourceEvidenceState =
  | { status: 'loading' | 'unavailable'; refs: readonly FeedSourceRef[] }
  | { status: 'ready'; refs: readonly FeedSourceRef[]; response: FeedSourceDetailResponse };

/** New identity/reference set invalidates previous evidence; closing the drawer aborts the only read. */
export function useDropSourceDetails(item: FeedItem, apiBase = API_BASE, read = fetchDropSourceDetails): SourceEvidenceState {
  const identity = sourceDetailIdentity(item);
  const key = JSON.stringify(identity);
  const [result, setResult] = useState<{ key: string; response: FeedSourceDetailResponse | null } | null>(null);
  useEffect(() => {
    const requested = JSON.parse(key) as SourceDetailIdentity;
    if (!canRequestSourceDetails(requested, apiBase)) return;
    const ctrl = new AbortController();
    void read(requested, ctrl.signal, apiBase)
      .then(response => {
        if (!ctrl.signal.aborted) setResult({ key, response });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key, response: null });
      });
    return () => ctrl.abort();
  }, [apiBase, key, read]);

  if (!canRequestSourceDetails(identity, apiBase)) return { status: 'unavailable', refs: identity.refs };
  if (result?.key !== key) return { status: 'loading', refs: identity.refs };
  if (!result.response) return { status: 'unavailable', refs: identity.refs };
  return { status: 'ready', refs: identity.refs, response: result.response };
}

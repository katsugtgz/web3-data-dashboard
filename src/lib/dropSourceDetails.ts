import type { FeedItem, FeedSourceDetail, FeedSourceDetailResponse, FeedSourceRef } from '../../shared/types';
import { API_BASE, resolveApiPrefix } from './api';

const DROP_ID = /^[a-f0-9]{40}$/;
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_SOURCES = 10;
const MAX_TEXT_BYTES = 8192;
const MAX_STEPS = 24;
const MAX_STEP_LENGTH = 512;

const PARTIAL_REASONS = {
  'display-size-limit': 'Captured text exceeds the display size limit.',
  'capture-ends-in-ellipsis': 'The stored capture ends in an ellipsis; no missing text was inferred.',
  'unsafe-controls-removed': 'Unsafe control characters were removed from the capture.',
  'step-list-limit': 'Some marked rows could not be shown as source actions.',
} as const;
const UNAVAILABLE_REASONS = {
  'source-unavailable': 'No matching public capture is available.',
  'scan-budget-limit': 'This source was not read because this card reached its evidence size limit.',
  'empty-or-over-limit': 'The capture is empty or exceeds safe size limits.',
  'unverified-source': 'The capture could not be matched to verified source evidence.',
  'source-policy': 'The capture is withheld by publication policy.',
  'empty-capture': 'No readable captured text is available.',
} as const;

/** Translate only the known server reason enum; never expose arbitrary response strings. */
export function sourceDetailReasonText(status: FeedSourceDetail['status'], reason: unknown): string | undefined {
  if (typeof reason !== 'string') return undefined;
  const labels: Readonly<Record<string, string>> = status === 'partial' ? PARTIAL_REASONS :
    status === 'unavailable' ? UNAVAILABLE_REASONS : {};
  return Object.hasOwn(labels, reason) ? labels[reason] : undefined;
}

export interface SourceDetailIdentity {
  id: string;
  refs: FeedSourceRef[];
}

export const sourceRefKey = (ref: FeedSourceRef): string =>
  JSON.stringify([ref.platform, ref.handle, ref.postUrl, ref.postedAt]);

export function sourceDetailIdentity(item: Pick<FeedItem, 'id' | 'sources'>): SourceDetailIdentity {
  const unique = new Map(item.sources.map(ref => [sourceRefKey(ref), ref]));
  return {
    id: item.id,
    refs: [...unique.values()].map(({ platform, handle, postUrl, postedAt }) => ({
      platform, handle, postUrl, postedAt,
    })).sort((a, b) => b.postedAt - a.postedAt),
  };
}

export function canRequestSourceDetails(identity: SourceDetailIdentity, apiBase = API_BASE): boolean {
  return resolveApiPrefix(apiBase) !== null && DROP_ID.test(identity.id) && identity.refs.length > 0;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reconcile the exact public source identities. Never link to a URL received only in the detail payload. */
export function validateSourceDetails(raw: unknown, identity: SourceDetailIdentity): FeedSourceDetailResponse | null {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.id !== identity.id ||
      raw.scope !== 'displayed-public-references' || !Array.isArray(raw.sources) ||
      raw.sources.length > MAX_SOURCES) return null;

  const expected = new Map(identity.refs.map(ref => [sourceRefKey(ref), ref]));
  const seen = new Set<string>();
  const sources: FeedSourceDetail[] = [];
  const encoder = new TextEncoder();
  for (const row of raw.sources) {
    if (!isRecord(row) || typeof row.postUrl !== 'string' || typeof row.platform !== 'string' ||
        typeof row.handle !== 'string' || typeof row.postedAt !== 'number' || !Number.isFinite(row.postedAt) ||
        (typeof row.status !== 'string' || !['captured', 'partial', 'unavailable'].includes(row.status)) ||
        !Array.isArray(row.steps) || row.steps.length > MAX_STEPS || typeof row.stepsTruncated !== 'boolean') return null;
    const key = JSON.stringify([row.platform, row.handle, row.postUrl, row.postedAt]);
    const ref = expected.get(key);
    if (!ref || seen.has(key)) return null;
    seen.add(key);
    const status = row.status as FeedSourceDetail['status'];
    const text = row.text;
    const steps: unknown[] = row.steps;
    if (text !== undefined && (typeof text !== 'string' || encoder.encode(text).byteLength > MAX_TEXT_BYTES)) return null;
    if (steps.some(s => typeof s !== 'string' || !s.trim() || [...s].length > MAX_STEP_LENGTH)) return null;
    // A withheld/unavailable row must never accidentally expose its body.
    if (status === 'unavailable' && (text !== undefined || steps.length > 0)) return null;
    if (status === 'captured' && (typeof text !== 'string' || !text.trim())) return null;
    const reason = typeof row.reason === 'string' && sourceDetailReasonText(status, row.reason) ? row.reason : undefined;
    sources.push({
      ...ref, status, ...(typeof text === 'string' ? { text } : {}),
      steps: steps as string[], stepsTruncated: row.stepsTruncated, ...(reason ? { reason } : {}),
    });
  }
  return { schemaVersion: 1, id: identity.id, scope: 'displayed-public-references', sources };
}

async function readBoundedJson(res: Response, signal: AbortSignal): Promise<unknown> {
  const length = res.headers.get('content-length');
  if (length !== null && Number(length) > MAX_RESPONSE_BYTES) throw new Error('Source response too large');
  if (!res.body) throw new Error('Source response body unavailable');
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error('Source response too large');
      chunks.push(value);
    }
    signal.throwIfAborted();
  } catch (err) {
    void reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

/** On-demand only; never ask a static snapshot for an invented source payload, or fetch a third-party post. */
export async function fetchDropSourceDetails(
  identity: SourceDetailIdentity,
  signal: AbortSignal,
  apiBase = API_BASE,
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = fetch,
): Promise<FeedSourceDetailResponse | null> {
  if (!canRequestSourceDetails(identity, apiBase)) return null;
  const prefix = resolveApiPrefix(apiBase);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  deadline.throwIfAborted();
  const res = await fetchImpl(`${prefix}/drops/${identity.id}/sources.json`, {
    method: 'GET', signal: deadline, credentials: 'omit', redirect: 'error',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = await readBoundedJson(res, deadline);
  return validateSourceDetails(raw, identity);
}

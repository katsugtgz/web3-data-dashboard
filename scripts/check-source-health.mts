import type { SourceHealth } from '../shared/types';

const SOURCE_REVIEW_AGE_MS = 7 * 86_400_000;

type SourceReview = SourceHealth & {
  lastSuccessAgeHours: number | null;
  reason: 'last_success_7d_or_older' | 'last_success_unknown';
};

function isSourceHealth(value: unknown, now: number): value is SourceHealth {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Partial<SourceHealth>;
  return typeof row.id === 'string' && row.id.trim().length > 0
    && typeof row.platform === 'string' && row.platform.trim().length > 0
    && typeof row.handle === 'string' && row.handle.trim().length > 0
    && (row.status === 'ok' || row.status === 'degraded' || row.status === 'down')
    && (row.lastOkAt === null || (typeof row.lastOkAt === 'number'
      && Number.isFinite(row.lastOkAt) && row.lastOkAt > 0 && row.lastOkAt <= now));
}

/** Last-success age is not proof of continuous downtime or a deleted handle. */
export function reviewSourceHealth(payload: unknown, observedAt: number) {
  if (!Number.isFinite(observedAt) || observedAt <= 0) throw new Error('Invalid observation time');
  if (!Array.isArray(payload) || payload.length === 0
    || !payload.every(row => isSourceHealth(row, observedAt))
    || new Set(payload.map(row => row.id)).size !== payload.length) {
    throw new Error('Source report contains unavailable or invalid source metadata');
  }
  const sourcesNeedingReview: SourceReview[] = payload.flatMap((source: SourceHealth) => {
    if (source.status !== 'down') return [];
    if (source.lastOkAt !== null && observedAt - source.lastOkAt < SOURCE_REVIEW_AGE_MS) return [];
    return [{
      id: source.id,
      platform: source.platform,
      handle: source.handle,
      status: source.status,
      lastOkAt: source.lastOkAt,
      lastSuccessAgeHours: source.lastOkAt === null ? null : Math.floor((observedAt - source.lastOkAt) / 3_600_000),
      reason: source.lastOkAt === null ? 'last_success_unknown' : 'last_success_7d_or_older',
    }];
  });
  return { observedAt, sourceCount: payload.length, reviewRequired: sourcesNeedingReview.length > 0, sourcesNeedingReview };
}

/** Read existing public status only; never poll, disable or rewrite a source. */
export async function checkSourceHealth(
  endpoint: string,
  now?: number,
  read: (url: URL, options: RequestInit) => Promise<Response> = fetch,
) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/sources.json' || url.search || url.hash) {
    throw new Error('Expected an HTTPS Worker /sources.json URL');
  }
  const observedAt = now ?? Date.now();
  if (!Number.isFinite(observedAt) || observedAt <= 0) throw new Error('Invalid observation time');
  const response = await read(url, {
    method: 'GET',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Source report returned HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  return reviewSourceHealth(payload, observedAt);
}

if (import.meta.main) {
  try {
    const endpoint = process.argv[2];
    if (!endpoint) throw new Error('Usage: bun scripts/check-source-health.mts https://<worker>/sources.json');
    const report = await checkSourceHealth(endpoint);
    console.log(JSON.stringify(report, null, 2));
    if (report.reviewRequired) process.exitCode = 1;
  } catch (error) {
    console.error('Source health check unavailable:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  }
}

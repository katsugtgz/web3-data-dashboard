import { freshness } from '../shared/freshness';
import type { HealthResponse } from '../shared/types';

const HEAVY_KEYS = [
  'markets:defi',
  'markets:yields',
  'airdrops:asso7878',
  'airdrops:arndxt',
  'airdrops:defillama',
] as const;

/** Poll the public Worker metadata independently of the ingest schedule. */
export async function checkHeavyFreshness(
  endpoint: string,
  now?: number,
  read: (url: URL, options: RequestInit) => Promise<Response> = fetch,
) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/health' || url.search || url.hash) {
    throw new Error('Expected an HTTPS Worker /health URL');
  }
  const reply = await read(url, {
    method: 'GET',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!reply.ok) {
    await reply.body?.cancel();
    throw new Error(`Health endpoint returned HTTP ${reply.status}`);
  }
  const health = await reply.json() as Partial<HealthResponse> | null;
  if (!health?.snapshots || typeof health.snapshots !== 'object' || Array.isArray(health.snapshots)) {
    throw new Error('Health response is missing snapshot metadata');
  }
  const observedAt = now ?? Date.now();
  const snapshots = HEAVY_KEYS.map(key => {
    const row = health.snapshots?.[key];
    const fetchedAt = typeof row?.fetchedAt === 'number' && typeof row.ok === 'boolean' ? row.fetchedAt : null;
    const status = freshness(key, fetchedAt, row?.ok !== true, observedAt);
    return {
      key,
      status,
      ageMinutes: status === 'unavailable' || fetchedAt === null ? null : Math.floor((observedAt - fetchedAt) / 60_000),
    };
  });
  return { fresh: snapshots.every(row => row.status === 'fresh'), snapshots };
}

if (import.meta.main) {
  try {
    const endpoint = process.argv[2];
    if (!endpoint) throw new Error('Usage: bun scripts/check-heavy-freshness.mts https://<worker>/health');
    const report = await checkHeavyFreshness(endpoint);
    console.log(JSON.stringify(report, null, 2));
    if (!report.fresh) process.exitCode = 1;
  } catch (error) {
    console.error('Heavy snapshot freshness check unavailable:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  }
}

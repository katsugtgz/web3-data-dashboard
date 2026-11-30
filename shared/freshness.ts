// A source can be reachable yet serve old content. Keep transport and age separate.
export type Freshness = 'fresh' | 'stale' | 'unavailable';
export const DROPS_MAX_AGE = 24 * 3_600_000;
export const AIRDROPS_MAX_AGE = 6 * 3_600_000;

export function maxFeedAge(key: string): number {
  if (key === 'markets:crypto' || key === 'markets:trending') return 15 * 60_000;
  if (key.startsWith('markets:') || key.startsWith('airdrops:')) return 90 * 60_000;
  return key === 'airdrops' ? AIRDROPS_MAX_AGE : DROPS_MAX_AGE;
}

export function freshness(key: string, lastSuccess: number | null | undefined, failed: boolean, now: number): Freshness {
  if (!lastSuccess || !Number.isFinite(lastSuccess) || lastSuccess <= 0 || lastSuccess > now) return 'unavailable';
  return failed || now - lastSuccess > maxFeedAge(key) ? 'stale' : 'fresh';
}

/** A failed refresh does not change where the retained data came from. */
export function describeStatus(fetchedAt: number | null, isLive: boolean, stale: boolean, failed: boolean): string {
  if (!fetchedAt) return 'Unavailable';
  return `${isLive ? 'Live' : 'Fallback'} · ${failed || stale ? 'Stale' : 'Fresh'}${failed ? ' · Refresh failed' : ''}`;
}

import type { SourceHealth } from './types';

// A degraded poll is not a sustained outage. Require zero reported healthy
// sources and a known latest success at least six hours old. Unknown age
// cannot establish duration.
export const SOURCE_PLATFORM_STALL_MS = 6 * 3600_000;

export interface PlatformSourceHealth {
  total: number;
  ok: number;
  degraded: number;
  down: number;
  latestOkAt: number | null;
  stalled: boolean;
}

export interface SourceIngestionHealth {
  status: 'ok' | 'degraded' | 'down' | 'unknown';
  platforms: Record<string, PlatformSourceHealth>;
}

/** Reports source availability, not snapshot freshness or the root cause. */
export function summarizeSourceHealth(rows: Pick<SourceHealth,'platform'|'status'|'lastOkAt'>[], now: number): SourceIngestionHealth {
  const groups = new Map<string, PlatformSourceHealth>();
  for (const row of rows) {
    const group = groups.get(row.platform) ?? {total:0,ok:0,degraded:0,down:0,latestOkAt:null,stalled:false};
    group.total++;
    const hasReportedSuccess = typeof row.lastOkAt === 'number' && Number.isFinite(row.lastOkAt) && row.lastOkAt > 0;
    group[row.status === 'ok' && !hasReportedSuccess ? 'degraded' : row.status]++;
    if (hasReportedSuccess && row.lastOkAt !== null) {
      group.latestOkAt = Math.max(group.latestOkAt ?? 0, row.lastOkAt);
    }
    groups.set(row.platform, group);
  }
  for (const group of groups.values()) {
    group.stalled = group.ok === 0 && group.latestOkAt !== null
      && now - group.latestOkAt >= SOURCE_PLATFORM_STALL_MS;
  }
  const values = [...groups.values()];
  return {
    status: !values.length ? 'unknown' : values.some(g=>g.stalled) ? 'down'
      : values.some(g=>g.ok!==g.total) ? 'degraded' : 'ok',
    platforms: Object.fromEntries(groups),
  };
}

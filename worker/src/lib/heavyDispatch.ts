import { runIfDue } from './cronGate';

/**
 * GitHub delays or drops busy scheduled runs (3-6 a day instead of 48), so the
 * Worker's own cron starts the heavy ingest workflow. The snapshots it fills go
 * stale at 90 minutes; asking at 30 leaves room for two failed attempts.
 */
export const HEAVY_REFRESH_AFTER_MS = 30 * 60_000;
const DISPATCH_GAP_MS = 25 * 60_000;
const DISPATCH_TIMEOUT_MS = 10_000;
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

export interface HeavyDispatchEnv {
  DB: D1Database;
  /** `owner/repo` that hosts ingest-heavy.yml. */
  HEAVY_DISPATCH_REPO?: string;
  /** Fine-grained token limited to that repo with Actions: write. Unset disables the trigger. */
  HEAVY_DISPATCH_TOKEN?: string;
}

/** Starts the heavy ingest when its data is due. Returns whether a run was requested. */
export async function dispatchHeavyIngestIfDue(env: HeavyDispatchEnv, nowMs: number): Promise<boolean> {
  const token = env.HEAVY_DISPATCH_TOKEN?.trim();
  const repo = env.HEAVY_DISPATCH_REPO?.trim() ?? '';
  if (!token || !REPO_RE.test(repo)) return false;

  const row = await env.DB
    .prepare(`SELECT fetched_at FROM snapshots WHERE key = 'markets:defi'`)
    .first<{ fetched_at: number }>();
  if (row && nowMs - row.fetched_at < HEAVY_REFRESH_AFTER_MS) return false;

  return runIfDue(env.DB, 'heavy_dispatch', DISPATCH_GAP_MS, nowMs, async () => {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ingest-heavy.yml/dispatches`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'web3-radar-worker',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ ref: 'master' }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`heavy dispatch HTTP ${res.status}`);
  });
}

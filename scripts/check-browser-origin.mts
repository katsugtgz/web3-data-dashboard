/** Read-only readiness probe. Source of truth is the configuration in the served Vite artifact. */
import { MARKET_SECTIONS_ORDER } from '../shared/constants';
import { freshness, type Freshness } from '../shared/freshness';
import { reviewSourceHealth } from './check-source-health.mts';
import type { AirdropFeed, FeedResponse, MarketsResponse } from '../shared/types';

type ReadJson = (url: string) => Promise<unknown>;
type Report = {
  origin: 'live' | 'fallback';
  ready: boolean;
  feeds: Record<string, Freshness>;
  sourceReview: ReturnType<typeof reviewSourceHealth> | null;
};

const safeUrl = (raw: string) => {
  const u = new URL(raw);
  if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname))) ||
      u.username || u.password || u.search || u.hash) throw new Error('Expected a site URL without credentials, query or fragment');
  return u;
};

export async function checkBrowserOrigin(siteUrl: string, read?: ReadJson, now?: number): Promise<Report> {
  const site = safeUrl(siteUrl.replace(/\/+$/, '') + '/');
  const get: ReadJson = read ?? (async url => {
    const crossOrigin = new URL(url).origin !== site.origin;
    const res = await fetch(url, { credentials:'omit', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:crossOrigin ? { Origin:site.origin } : {} });
    const allow = res.headers.get('Access-Control-Allow-Origin');
    if (!res.ok || (crossOrigin && allow !== '*' && allow !== site.origin)) {
      await res.body?.cancel();
      throw new Error('Origin unavailable to browser');
    }
    return res.json();
  });
  const config = await get(new URL('radar-origin.json',site).href) as { apiBase?: unknown };
  if (typeof config?.apiBase !== 'string') throw new Error('Missing origin manifest; cannot verify the served build');
  const live = config.apiBase !== '';
  const base = config.apiBase === 'same-origin' ? site.origin+'/' : live ? safeUrl(config.apiBase.replace(/\/+$/, '')+'/').href : new URL('data/', site).href;
  const readFeed = (name: string) => get(new URL(name+'.json',base).href).catch(() => null);
  const [drops, airdrops, markets, sources] = await Promise.all(['feed','airdrops','markets','sources'].map(readFeed));
  const observedAt = now ?? Date.now();
  const d = drops as FeedResponse | null, a = airdrops as AirdropFeed | null, m = markets as MarketsResponse | null;
  const feeds: Record<string, Freshness> = {
    drops: freshness('drops', Array.isArray(d?.items) ? d.generatedAt : null, false, observedAt),
    airdrops: freshness('airdrops', Array.isArray(a?.cards) ? a.fetchedAt : null, !!a?.refreshFailed, observedAt),
  };
  for (const id of MARKET_SECTIONS_ORDER) {
    const key = 'markets:' + id;
    const section = Array.isArray(m?.sections) ? m.sections.find(s=>s?.id===id && Array.isArray(s.rows)) : undefined;
    feeds[key] = freshness(key, section?.fetchedAt, !!section?.stale || !!section?.refreshFailed, observedAt);
  }
  // sources.json is a registry with its own per-source status, not a snapshot with a write clock.
  const ready = Array.isArray(sources) && sources.length > 0 && Object.values(feeds).every(s=>s==='fresh');
  let sourceReview: Report['sourceReview'] = null;
  try { sourceReview = reviewSourceHealth(sources, observedAt); } catch { /* unavailable or invalid metadata is not a clear review */ }
  return { origin:live ? 'live':'fallback', ready, feeds, sourceReview };
}

if (import.meta.main) {
  if (!process.argv[2]) throw new Error('Usage: bun scripts/check-browser-origin.mts <public-dashboard-base-url>');
  const report = await checkBrowserOrigin(process.argv[2]);
  console.log(JSON.stringify(report));
  if (!report.ready) process.exitCode = 1;
}

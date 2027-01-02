import { DROPS_MAX_AGE } from '../../../shared/freshness';
import { encodeXFailureMask, type XFailureReason as XFailure } from '../../../shared/xSourceHealth';
import type { AirdropFeed } from '../../../shared/types';
import { FETCH_TIMEOUT_MS, USER_AGENT } from '../lib/format';
import { runXSourceUpdate } from '../lib/xDiagnostics';
import {
  buildSurfIndex,
  ingestPostIntoCluster,
  type IngestPostResult,
  type SurfIndex,
} from '../normalize/cluster';
import {
  BENIGN_DNS_IPS,
  cleanUrl,
  extractBareDomainUrls,
  extractSuspiciousRawIpUrls,
  extractUrls,
  getRegistrableDomain,
  isRawIpHost,
} from '../normalize/domains';
import { parseDropPost, type ParseContext } from '../normalize/parse';
import { loadKnownDomains, URL_SHORTENERS } from '../safety';
import { decodeHtmlEntities } from './telegram';

export interface ParsedXPost {
  idStr: string;
  postUrl: string;
  postedAt: number;
  text: string;
  urls: string[];
  /** Whether the raw timeline item identifies the subscribed account, not a canonical URL we synthesized. */
  accountMatch?: boolean;
}

interface NextTweetEntityUrl {
  expanded_url?: string;
  display_url?: string;
  url?: string;
}

interface NextTweet {
  id_str?: string;
  id?: string | number;
  created_at?: string;
  full_text?: string;
  text?: string;
  permalink?: string;
  user?: { screen_name?: string };
  entities?: {
    urls?: NextTweetEntityUrl[];
  };
}

function extractTweetEntityUrls(entities?: NextTweetEntityUrl[]): string[] {
  const out: string[] = [];
  for (const item of entities ?? []) {
    const primary = item.expanded_url || item.url;
    if (primary && /^https?:\/\//i.test(primary)) {
      try {
        const host = new URL(primary).hostname.toLowerCase();
        if (isRawIpHost(host) && BENIGN_DNS_IPS.has(host)) continue;
      } catch {
        continue;
      }
      out.push(primary);

      const reg = getRegistrableDomain(primary);
      if (reg && URL_SHORTENERS[reg] && item.display_url) {
        for (const extra of extractBareDomainUrls(item.display_url)) {
          out.push(extra);
        }
      }
    }
  }
  return [...new Set(out)];
}

const MAX_FUTURE_SKEW_MS = 15 * 60_000;

/** Evidence must come from an actual status URL or explicit author, not a generated permalink. */
function matchesAccountStatus(raw: string, handle: string, id: string, isMirrorHost = (_host: string) => false): boolean {
  try {
    const link = new URL(raw);
    if ((link.protocol !== 'https:' && link.protocol !== 'http:') || link.username || link.password) return false;
    const author = link.pathname.match(/^\/([\w]+)\/status(?:es)?\/(\d+)\/?$/i);
    return author?.[1].toLowerCase() === handle.toLowerCase() && author[2] === id &&
      (/^(?:(?:www|mobile)\.)?(?:twitter|x)\.com$/.test(link.hostname) || isMirrorHost(link.hostname));
  } catch {
    return false;
  }
}

function nextTweetAccountMatch(tweet: NextTweet, handle: string, id: string): boolean {
  const author = typeof tweet.user?.screen_name === 'string' ? tweet.user.screen_name : null;
  if (author && author.toLowerCase() !== handle.toLowerCase()) return false;
  if (tweet.permalink) {
    const raw = tweet.permalink.startsWith('/') ? `https://x.com${tweet.permalink}` : tweet.permalink;
    return matchesAccountStatus(raw, handle, id);
  }
  return author?.toLowerCase() === handle.toLowerCase();
}

/**
 * Nitter rewrites outbound `t.co` links to `<mirror>/t.co/<slug>`. Stripping those
 * with the rest of the mirror tokens used to throw away every drop link, because the
 * RSS description carries the shortlink as plain text, not as expanded anchor text.
 * Keep the slug and canonicalise it back to `https://t.co/<slug>`; a later step
 * resolves it to the real destination. Only a host in the mirror set qualifies:
 * `/t.co/<slug>` on any other site is that site's own content, not a shortlink.
 */
const MIRROR_TCO_SOURCE = String.raw`(?<![:/@.\w=-])https?:\/\/([^\s<>"'\x60/:]+)(?::\d{1,5})?\/t\.co\/([A-Za-z0-9_-]{5,})`;
const MIRROR_TCO_RE = new RegExp(MIRROR_TCO_SOURCE, 'gi');
const MIRROR_TCO_PATH_RE = /^\/t\.co\/([A-Za-z0-9_-]{5,})$/i;
const CANONICAL_TCO_RE = /^https:\/\/t\.co\/[A-Za-z0-9_-]{5,}$/;

interface TimelineReadResult {
  posts: ParsedXPost[];
  emptyReason?: XFailure;
}

export function parseNextDataTimeline(html: string, handle: string, nowMs = Date.now()): ParsedXPost[] {
  return readNextDataTimeline(html, handle, nowMs).posts;
}

function readNextDataTimeline(html: string, handle: string, nowMs: number): TimelineReadResult {
  if (!html.trim()) return { posts: [], emptyReason: 'empty' };
  const m = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return { posts: [], emptyReason: 'invalid_payload' };
  const maxAllowedTs = nowMs + MAX_FUTURE_SKEW_MS;
  try {
    const json = JSON.parse(m[1]) as {
      props?: { pageProps?: { timeline?: { entries?: { content?: { tweet?: NextTweet } }[] } } };
    };
    const entries = json?.props?.pageProps?.timeline?.entries;
    if (!Array.isArray(entries)) return { posts: [], emptyReason: 'invalid_payload' };
    const out: ParsedXPost[] = [];
    let sawTweet = false;
    for (const entry of entries) {
      const tweet = entry?.content?.tweet;
      if (!tweet) continue;
      sawTweet = true;
      const idStr = String(tweet.id_str ?? tweet.id ?? '');
      if (!idStr) continue;
      const text = (tweet.full_text ?? tweet.text ?? '').trim();
      if (!text) continue;
      // Undated/invalid/future-skewed timestamps must be REJECTED, not stamped as now:
      // the 14-day cutoff would otherwise admit stale undated tweets forever.
      const parsedTime = tweet.created_at ? Date.parse(tweet.created_at) : NaN;
      if (!Number.isFinite(parsedTime) || parsedTime > maxAllowedTs) continue;
      const urls = extractTweetEntityUrls(tweet.entities?.urls);
      const postUrl = tweet.permalink
        ? tweet.permalink.startsWith('http')
          ? tweet.permalink
          : `https://x.com${tweet.permalink}`
        : `https://x.com/${handle}/status/${idStr}`;
      out.push({
        idStr,
        postUrl,
        postedAt: parsedTime,
        text,
        urls,
        accountMatch: nextTweetAccountMatch(tweet, handle, idStr),
      });
    }
    return { posts: out, ...(out.length === 0 ? { emptyReason: sawTweet ? 'parser_rejected' : 'empty' } : {}) };
  } catch {
    return { posts: [], emptyReason: 'parser_rejected' };
  }
}

export function parseCdnSyndication(body: string, handle: string, nowMs = Date.now()): ParsedXPost[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  const maxAllowedTs = nowMs + MAX_FUTURE_SKEW_MS;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed) as { entries?: NextTweet[] } | NextTweet[];
      const list = Array.isArray(data) ? data : (data.entries ?? []);
      return list
        .map((tweet): ParsedXPost | null => {
          const idStr = String(tweet.id_str ?? tweet.id ?? '');
          const text = (tweet.full_text ?? tweet.text ?? '').trim();
          if (!idStr || !text) return null;
          // Same rejection as the __NEXT_DATA__ path: no valid non-future timestamp, no post.
          const parsedTime = tweet.created_at ? Date.parse(tweet.created_at) : NaN;
          if (!Number.isFinite(parsedTime) || parsedTime > maxAllowedTs) return null;
          const urls = extractTweetEntityUrls(tweet.entities?.urls);
          return {
            idStr,
            postUrl: `https://x.com/${handle}/status/${idStr}`,
            postedAt: parsedTime,
            text,
            urls,
            accountMatch: nextTweetAccountMatch(tweet, handle, idStr),
          };
        })
        .filter((p): p is ParsedXPost => p !== null);
    } catch {
      return [];
    }
  }
  return parseNextDataTimeline(trimmed, handle, nowMs);
}

const TWENTY_FOUR_H_MS = 24 * 3_600_000;
const SIX_H_MS = 6 * 3_600_000;
const FOURTEEN_DAYS_MS = 14 * 86_400_000;
const MAX_POSTS_PER_POLL = 10;
const MIRROR_TIMEOUT_MS = Math.min(FETCH_TIMEOUT_MS, 7000);

// The five-minute cron also polls other feeds. Budget the X slice separately:
// 3 × (4 physical RSS hops + 1 syndication) + 8 shared t.co resolutions = 23.
const MAX_X_BATCH = 3;
const MAX_RSS_REQUESTS = 4;
const COMPARE_TIMEOUT_MS = 3_000;

/**
 * Hosts an operator may point X_RSS_MIRROR_BASE at over plain http: loopback or a
 * single-label Docker Compose service name such as `rsshub`. Every other raw IP
 * (cloud metadata 169.254.169.254, RFC1918), IPv6 literals and multi-label
 * internal DNS names stay rejected.
 */
const LOCAL_MIRROR_HOST_RE = /^(?:localhost|127\.0\.0\.1|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;

/**
 * Returns the mirror host for a public `https:` URL, or for a local http(s) URL
 * whose origin equals `localOrigin` (the explicitly configured mirror base).
 * Redirect targets never receive that trust: a different port, host or scheme
 * falls back to the public rule, so private/http targets stay rejected.
 */
function validateSafeMirrorUrl(u: URL, localOrigin?: string): string | null {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  const isLocal = localOrigin !== undefined && u.origin === localOrigin;
  if (
    !isLocal &&
    (u.protocol !== 'https:' ||
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      !host.includes('.') ||
      host.includes(':') ||
      isRawIpHost(host) ||
      !getRegistrableDomain(u.origin))
  ) {
    return null;
  }
  return host;
}

function parseSafeMirrorBase(
  rssMirrorBase?: string,
): { base: string; host: string; localOrigin?: string } | null {
  const trimmed = rssMirrorBase?.trim();
  if (!trimmed) return null;
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.search || u.hash) return null;
  const localOrigin = LOCAL_MIRROR_HOST_RE.test(u.hostname.toLowerCase()) ? u.origin : undefined;
  const host = validateSafeMirrorUrl(u, localOrigin);
  if (!host) return null;
  const pathname = u.pathname.replace(/\/+$/, '');
  return { base: `${u.origin}${pathname}`, host, localOrigin };
}

function parseSafeMirrorRedirectUrl(
  location: string,
  currentUrl: string,
  localOrigin?: string,
): { url: string; host: string } | null {
  const trimmed = location.trim();
  if (!trimmed) return null;
  let u: URL;
  try {
    u = new URL(trimmed, currentUrl);
  } catch {
    return null;
  }
  const host = validateSafeMirrorUrl(u, localOrigin);
  if (!host) return null;
  u.hash = '';
  return { url: u.toString(), host };
}

export function computeXBackoff(
  prevFailCount: number,
  prevFirstFailAt: number | null,
  nowMs: number,
): {
  failCount: number;
  firstFailAt: number;
  status: 'degraded' | 'down';
  nextPollAt: number;
} {
  const failCount = prevFailCount + 1;
  const firstFailAt = prevFirstFailAt ?? nowMs;
  if (nowMs - firstFailAt >= TWENTY_FOUR_H_MS) {
    return {
      failCount,
      firstFailAt,
      status: 'down',
      nextPollAt: nowMs + SIX_H_MS,
    };
  }
  const expMinutes = Math.min(120, 5 * 2 ** Math.min(5, failCount - 1));
  return {
    failCount,
    firstFailAt,
    status: 'degraded',
    nextPollAt: nowMs + expMinutes * 60_000,
  };
}

export function parseXRssTimeline(
  xml: string,
  handle: string,
  mirrorHost?: string | string[],
  nowMs = Date.now(),
): ParsedXPost[] {
  return readMirror(xml, handle, mirrorHost, nowMs).posts;
}

function readMirror(xml: string, handle: string, mirrorHost: string | string[] | undefined, nowMs: number) {
  let hasRecentMatch = false;
  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  const out: ParsedXPost[] = [];
  const seenIds = new Set<string>();
  const maxAllowedTs = nowMs + MAX_FUTURE_SKEW_MS;
  const rawMirrorHosts = Array.isArray(mirrorHost) ? mirrorHost : mirrorHost ? [mirrorHost] : [];
  const mirrorHostsLower = new Set<string>();
  const mirrorRegs = new Set<string>();
  for (const h of rawMirrorHosts) {
    const lower = h.trim().toLowerCase().replace(/\.+$/, '');
    if (!lower) continue;
    mirrorHostsLower.add(lower);
    const reg = getRegistrableDomain(`https://${lower}`);
    if (reg) mirrorRegs.add(reg);
  }

  const isMirrorHost = (hostRaw: string): boolean => {
    if (mirrorHostsLower.size === 0) return false;
    const host = hostRaw.trim().toLowerCase().replace(/\.+$/, '');
    if (!host) return false;
    if (mirrorHostsLower.has(host)) return true;
    const reg = getRegistrableDomain(`https://${host}`);
    return Boolean(reg && mirrorRegs.has(reg));
  };

  const isMirrorUrl = (u: string): boolean => {
    if (mirrorHostsLower.size === 0) return false;
    try {
      return isMirrorHost(new URL(u).hostname);
    } catch {
      return true;
    }
  };

  // Canonicalise mirror-rewritten t.co links BEFORE any mirror stripping, otherwise
  // `stripMirrorTokens` deletes every drop link in the timeline as a mirror token.
  // The host must be a known mirror; `/t.co/<slug>` elsewhere is ordinary content.
  const canonicaliseTco = (input: string): string =>
    input
      ? input.replace(MIRROR_TCO_RE, (match: string, host: string, slug: string) =>
          isMirrorHost(host) ? `https://t.co/${slug}` : match,
        )
      : input;

  const stripMirrorTokens = (input: string): string => {
    if (!input) return input;
    const canonicalised = canonicaliseTco(input);
    if (mirrorHostsLower.size === 0) return canonicalised;
    const stripped = canonicalised.replace(
      /https?:\/\/[^\s<>"'`]+|(?<![:/@.\w=-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})(?::\d{1,5})?(?:[/?][^\s<>"'`]*|(?![a-z0-9_-]|\.[a-z0-9]|:[a-z0-9]))/gi,
      token => {
        const candidate = token.replace(/[),.;!?\]}>]+$/g, '');
        if (!candidate) return token;
        const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
        try {
          const host = new URL(withScheme).hostname;
          if (isMirrorHost(host)) {
            return token.slice(candidate.length);
          }
        } catch {
          // Leave unparseable token intact so non-mirror text is never stripped
        }
        return token;
      },
    );
    return stripped
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  };

  for (const block of items) {
    const getTag = (name: string): string => {
      const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
      return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').trim() : '';
    };

    const rawDate = getTag('pubDate');
    const postedAt = rawDate ? Date.parse(decodeHtmlEntities(rawDate)) : NaN;
    if (!Number.isFinite(postedAt) || postedAt > maxAllowedTs) continue;

    const rawLink = decodeHtmlEntities(getTag('link'));
    const rawGuid = decodeHtmlEntities(getTag('guid'));
    const statusMatch =
      rawLink.match(/(?:status|statuses)\/(\d{5,})/i) ?? rawGuid.match(/(?:status|statuses)\/(\d{5,})/i);
    const idStr = statusMatch?.[1] ?? '';
    if (!idStr || seenIds.has(idStr)) continue;
    seenIds.add(idStr);

    const rawTitle = decodeHtmlEntities(getTag('title'));
    const rawDesc = decodeHtmlEntities(getTag('description'));
    const hrefs: string[] = [];
    const tcoHrefs: string[] = [];
    const rawIpHrefs: string[] = [];
    for (const m of rawDesc.matchAll(/href\s*=\s*["']([^"'\s>]+)["']/gi)) {
      const rawHref = decodeHtmlEntities(m[1]).trim();
      if (!/^https?:\/\//i.test(rawHref)) continue;
      try {
        const parsedHref = new URL(rawHref);
        const host = parsedHref.hostname.toLowerCase();
        if (isMirrorHost(host)) {
          const tcoPath = parsedHref.pathname.match(MIRROR_TCO_PATH_RE);
          if (tcoPath) {
            const canonical = `https://t.co/${tcoPath[1]}`;
            hrefs.push(canonical);
            tcoHrefs.push(canonical);
            continue;
          }
        }
        if (isRawIpHost(host)) {
          if (!BENIGN_DNS_IPS.has(host)) {
            rawIpHrefs.push(parsedHref.toString());
          }
          continue;
        }
      } catch {
        continue;
      }
      const cleaned = cleanUrl(rawHref);
      if (!cleaned || isMirrorUrl(cleaned)) continue;
      hrefs.push(cleaned);
    }

    const plainDesc = rawDesc
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
    const rawIpSourceText = (plainDesc || rawTitle).trim();
    const rawIpUrls = extractSuspiciousRawIpUrls(rawIpSourceText, rawIpHrefs);

    const cleanedDesc = stripMirrorTokens(plainDesc);
    const cleanedTitle = stripMirrorTokens(rawTitle);
    const text = (cleanedDesc || cleanedTitle).trim();
    if (!text) continue;

    const allRawIpUrls = (
      !cleanedDesc && plainDesc
        ? [...new Set([...rawIpUrls, ...extractSuspiciousRawIpUrls(rawTitle)])]
        : rawIpUrls
    ).filter(u => !isMirrorUrl(u));
    const cleanUrls = [...hrefs, ...extractUrls(text, tcoHrefs)].filter(
      u => !isMirrorUrl(u) || CANONICAL_TCO_RE.test(u),
    );
    const urls = [...new Set([...cleanUrls, ...allRawIpUrls])];

    // A repost can be useful, but a recent date on someone else's status
    // is not a reason to stop looking for this account. Check the raw link,
    // not the canonical feed URL we generate for the parser below.
    const accountMatch = Boolean(statusMatch?.input && matchesAccountStatus(statusMatch.input, handle, idStr, isMirrorHost));
    if (accountMatch && postedAt <= nowMs && nowMs - postedAt <= DROPS_MAX_AGE) hasRecentMatch = true;

    out.push({
      idStr,
      postUrl: `https://x.com/${handle}/status/${idStr}`,
      postedAt,
      text,
      urls,
      accountMatch,
    });
  }

  // The regex parser accepted no items: distinguish an empty valid-looking feed
  // from an unexpected HTTP-200 body or a feed containing unparseable items.
  let emptyReason: XFailure | undefined;
  if (out.length === 0) {
    if (!xml.trim()) emptyReason = 'empty';
    else if (!/<rss\b[^>]*>[\s\S]*<\/rss>/i.test(xml) || !/<channel\b[^>]*>[\s\S]*<\/channel>/i.test(xml)) {
      emptyReason = 'invalid_payload';
    } else {
      emptyReason = /<item\b/i.test(xml) ? 'parser_rejected' : 'empty';
    }
  }
  return { posts: out, hasRecentMatch, emptyReason };
}

/**
 * Public Nitter instances. Availability varies by time and egress network.
 * Order matters only as a tie-break; the starting index is derived from the handle so
 * one instance does not absorb every poll of a batch.
 */
export const DEFAULT_X_MIRROR_BASES = [
  'https://xitter.cf',
  'https://nitter.cf',
  'https://nitter.gq',
  'https://teapawt.org',
] as const;

/** Stable non-negative hash so instance choice is spread but reproducible per handle. */
function handleHash(handle: string): number {
  let h = 0;
  for (let i = 0; i < handle.length; i++) h = (h * 31 + handle.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const TCO_RESOLVE_TIMEOUT_MS = 3_000;
const TCO_MAX_PER_POST = 3;
/** Subrequests a whole `pollXBatch` run may spend resolving t.co links. */
const TCO_MAX_PER_POLL = 8;

/** Remaining t.co resolutions for a poll run, shared across every source in the batch. */
export interface TcoResolveBudget {
  remaining: number;
}

const TCO_URL_RE = /^https:\/\/t\.co\//i;
/** How long an unresolved drop may hold the cursor back before the poll gives up on it. */
const TCO_RETRY_WINDOW_MS = 2 * 3_600_000;

/**
 * Resolves `https://t.co/<slug>` to its real destination. t.co answers either a
 * redirect (Location header) or a 200 body whose only useful content is a
 * `<meta http-equiv="refresh" content="0;URL=...">`. Resolved links replace the
 * shortlink in place; anything that fails stays a shortlink rather than being
 * dropped, so the post keeps its link.
 */
async function resolveTcoLink(shortUrl: string): Promise<string | null> {
  try {
    const res = await fetch(shortUrl, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(TCO_RESOLVE_TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel();
      if (!location) return null;
      const target = cleanUrl(location);
      return target && !/^https:\/\/t\.co\//i.test(target) ? target : null;
    }
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const body = (await res.text()).slice(0, 4096);
    const meta = body.match(/URL=([^"'\s>]+)/i)?.[1];
    if (!meta) return null;
    const target = cleanUrl(decodeHtmlEntities(meta));
    return target && !/^https:\/\/t\.co\//i.test(target) ? target : null;
  } catch {
    return null;
  }
}

/**
 * Replaces t.co shortlinks with their destinations, bounded so one poll cannot
 * exhaust the Worker subrequest budget. Pass a shared `budget` to bound a whole
 * batch rather than each source, and a `retry` set to learn which posts still
 * carry a shortlink this poll did not resolve (no budget left, or the resolution
 * failed) so the caller can revisit them instead of skipping past them.
 * Failures leave the shortlink untouched.
 */
export async function resolveTcoUrlsInPosts(
  posts: ParsedXPost[],
  maxResolves = TCO_MAX_PER_POLL,
  budget?: TcoResolveBudget,
  retry?: Set<ParsedXPost>,
): Promise<ParsedXPost[]> {
  const limit = Math.max(0, Math.min(maxResolves, budget?.remaining ?? Number.POSITIVE_INFINITY));
  const pending: { post: ParsedXPost; index: number; url: string }[] = [];
  const attempts = new Map<ParsedXPost, number>();
  const candidates = new Map<ParsedXPost, number>();
  for (const post of posts) {
    const seen = new Set<string>();
    for (let index = 0; index < post.urls.length && seen.size < TCO_MAX_PER_POST; index++) {
      const url = post.urls[index];
      if (!TCO_URL_RE.test(url) || seen.has(url)) continue;
      seen.add(url);
      candidates.set(post, seen.size);
      if (pending.length >= limit) continue;
      pending.push({ post, index, url });
      attempts.set(post, (attempts.get(post) ?? 0) + 1);
    }
  }
  // Claim the shared budget synchronously, before the first await, so concurrent
  // sources cannot each read the same full allowance.
  if (budget) budget.remaining = Math.max(0, budget.remaining - pending.length);

  const resolved = pending.length > 0 ? await Promise.all(pending.map(p => resolveTcoLink(p.url))) : [];
  const touched = new Set<ParsedXPost>();
  const succeeded = new Map<ParsedXPost, number>();
  for (let i = 0; i < pending.length; i++) {
    const target = resolved[i];
    if (!target) continue;
    const { post, index, url } = pending[i];
    succeeded.set(post, (succeeded.get(post) ?? 0) + 1);
    if (post.urls[index] !== url) continue;
    post.urls[index] = target;
    touched.add(post);
  }
  // A replacement can land on a URL the post already lists (two shortlinks to the
  // same destination), so dedupe every rewritten array, not just unseen targets.
  for (const post of touched) post.urls = [...new Set(post.urls)];

  if (retry) {
    for (const post of posts) {
      const tried = attempts.get(post) ?? 0;
      const wanted = candidates.get(post) ?? 0;
      // Some shortlinks were never claimed (budget ran out) or a claimed one failed.
      if (tried < wanted || (succeeded.get(post) ?? 0) < tried) retry.add(post);
    }
  }
  return posts;
}

class XTimelineError extends Error {
  constructor(readonly failures: readonly XFailure[]) {
    super('X endpoints unavailable');
  }
}

function httpFailure(status: number): XFailure {
  if (status === 401) return 'http_401';
  if (status === 403) return 'http_403';
  if (status === 429) return 'rate_limited';
  if (status >= 500 && status <= 599) return 'upstream_5xx';
  return 'upstream_http';
}

function transportFailures(error: unknown): readonly XFailure[] {
  if (error instanceof XTimelineError) return error.failures;
  return [error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'transport'];
}

// Scope circuits to a single batch, not an isolate. Wait for the previous
// headers on this origin before issuing a sibling request: otherwise all
// three concurrent handles can hit the same denied host before the first 429.
class TimelineTransport {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly denied = new Map<string, XFailure>();

  get(url: string, signal: AbortSignal, accept?: string): Promise<Response> {
    const origin = new URL(url).origin;
    const previous = this.pending.get(origin);
    const request = (async () => {
      await previous;
      const reason = this.denied.get(origin);
      if (reason) throw new XTimelineError([reason]);
      signal.throwIfAborted();
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...(accept && { Accept: accept }) },
        redirect: 'manual',
        signal,
      });
      if ([401, 403, 429].includes(response.status)) {
        this.denied.set(origin, httpFailure(response.status));
      }
      return response;
    })();
    // One handle's timeout or network failure is not a denial for other handles.
    this.pending.set(origin, request.then(() => undefined, () => undefined));
    // Queued comparisons must not inherit a previous handle's longer deadline.
    // Keep the queue intact even if this caller leaves early.
    if (!previous) return request;
    return new Promise<Response>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      request.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }
}

/** Fetches one mirror's RSS with manual redirect validation and mirror-host filtering. */
async function fetchMirrorTimeline(
  base: string,
  handle: string,
  nowMs: number,
  transport: TimelineTransport,
  budget: { remaining: number },
  signal: AbortSignal,
) {
  const mirror = parseSafeMirrorBase(base);
  if (!mirror) return null;
  let currentUrl = `${mirror.base}/${encodeURIComponent(handle)}/rss`;
  const mirrorHosts: string[] = [mirror.host];
  let res: Response | null = null;
  while (budget.remaining > 0) {
    budget.remaining--;
    const candidate = await transport.get(currentUrl, signal, 'application/rss+xml,application/xml,text/xml,*/*');
    if (candidate.status >= 300 && candidate.status < 400) {
      const location = candidate.headers.get('location');
      await candidate.body?.cancel();
      if (!location || !budget.remaining) return null;
      const nextTarget = parseSafeMirrorRedirectUrl(location, currentUrl, mirror.localOrigin);
      if (!nextTarget) return null;
      mirrorHosts.push(nextTarget.host);
      currentUrl = nextTarget.url;
      continue;
    }
    res = candidate;
    break;
  }
  if (!res) return null;
  if (!res.ok) {
    await res.body?.cancel();
    throw new XTimelineError([httpFailure(res.status)]);
  }
  const body = await res.text();
  if (res.url) {
    try {
      const finalHost = new URL(res.url).hostname.toLowerCase();
      if (finalHost) mirrorHosts.push(finalHost);
    } catch {
      // Ignore unparseable res.url
    }
  }
  try {
    return readMirror(body, handle, mirrorHosts, nowMs);
  } catch {
    throw new XTimelineError(['parser_rejected']);
  }
}

export async function fetchXTimelineBestEffort(
  handle: string,
  rssMirrorBaseOrNowMs?: string | number,
  nowMsArg?: number,
  transport = new TimelineTransport(),
  failures = new Set<XFailure>(),
): Promise<ParsedXPost[]> {
  const rssMirrorBase = typeof rssMirrorBaseOrNowMs === 'string' ? rssMirrorBaseOrNowMs : undefined;
  const nowMs =
    typeof rssMirrorBaseOrNowMs === 'number' ? rssMirrorBaseOrNowMs : (nowMsArg ?? Date.now());
  const cutoffMs = nowMs - FOURTEEN_DAYS_MS;

  // A configured mirror wins and is tried alone: an operator who set one wants that
  // host contacted, not a public instance. With none configured, rotate the public
  // pool so a batch of handles spreads across instances instead of stacking on one.
  const bases = rssMirrorBase?.trim()
    ? [rssMirrorBase.trim()]
    : DEFAULT_X_MIRROR_BASES.map((_, i, pool) => pool[(handleHash(handle) + i) % pool.length]);

  const recentPosts = (posts: ParsedXPost[], emptyReason?: XFailure) => {
    const recent = posts.filter(p => p.postedAt >= cutoffMs);
    if (recent.length === 0) failures.add(posts.length === 0 ? (emptyReason ?? 'empty') : 'stale');
    return recent;
  };
  // Preserve whole eligible posts by ID: a newer cache can omit an older,
  // unprocessed post that advancing the source cursor would otherwise skip.
  // The Drops age is an early stop, NOT a tighter ingestion window.
  const selected = new Map<string, ParsedXPost>();
  const budget = { remaining: MAX_RSS_REQUESTS };
  let comparison: AbortSignal | undefined;
  for (const base of bases) {
    if (!budget.remaining || comparison?.aborted) break;
    try {
      const signal = comparison ?? AbortSignal.timeout(MIRROR_TIMEOUT_MS);
      const result = await fetchMirrorTimeline(base, handle, nowMs, transport, budget, signal);
      if (!result) {
        failures.add('transport');
        continue;
      }
      for (const post of recentPosts(result.posts, result.emptyReason)) {
        const prior = selected.get(post.idStr);
        // A later source with explicit account evidence is preferable to a
        // canonical URL manufactured from a repost/GUID-only item.
        if (!prior || (!prior.accountMatch && post.accountMatch)) selected.set(post.idStr, post);
      }
      if (result.hasRecentMatch) break;
      // Once we have a usable timeline, all optional comparisons share one deadline.
      if (selected.size) comparison ??= AbortSignal.timeout(COMPARE_TIMEOUT_MS);
    } catch (error) {
      for (const reason of transportFailures(error)) failures.add(reason);
    }
  }

  if (selected.size) return [...selected.values()];

  // Only syndication.twitter.com is attempted (cdn.syndication.twimg.com returns
  // 200 with empty 0B body and was removed to avoid wasted subrequests).
  const syndicationUrl = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}`;
  try {
    const res = await transport.get(syndicationUrl, AbortSignal.timeout(FETCH_TIMEOUT_MS));
    if (res.ok) {
      const result = readNextDataTimeline(await res.text(), handle, nowMs);
      const posts = recentPosts(result.posts, result.emptyReason);
      if (posts.length > 0) return posts;
    } else {
      failures.add(httpFailure(res.status));
      await res.body?.cancel();
    }
  } catch (error) {
    for (const reason of transportFailures(error)) failures.add(reason);
  }

  throw new XTimelineError([...failures]);
}

interface XSourceRow {
  id: string;
  handle: string;
  lang: string | null;
  trust: number;
  last_seen_id: string | null;
  fail_count: number;
  first_fail_at: number | null;
}

export interface XPollSummary {
  polled: number;
  insertedPosts: number;
  degraded: number;
  ingestedResults: IngestPostResult[];
  failures?: Partial<Record<XFailure, number>>;
}

function compareSnowflakeIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

async function pollSingleXSource(
  db: D1Database,
  src: XSourceRow,
  parseCtx: ParseContext,
  surfIndex: SurfIndex,
  projectDomains: Map<string, string>,
  platformDomains: Set<string> | undefined,
  nowMs: number,
  fetcher: (handle: string, nowMs?: number, reasons?: Set<XFailure>) => Promise<ParsedXPost[]>,
  tcoBudget?: TcoResolveBudget,
): Promise<{ insertedPosts: number; failures: readonly XFailure[]; ingestedResults: IngestPostResult[] }> {
  const cutoffMs = nowMs - FOURTEEN_DAYS_MS;
  const maxAllowedTs = nowMs + MAX_FUTURE_SKEW_MS;
  let committedId = src.last_seen_id ?? '';
  const ingestedResults: IngestPostResult[] = [];
  const diagnostics = new Set<XFailure>();
  try {
    const posts = await fetcher(src.handle, nowMs, diagnostics);
    const validPosts = posts.filter(p => Number.isFinite(p.postedAt) && p.postedAt <= maxAllowedTs);
    if (validPosts.length === 0) throw new XTimelineError([posts.length ? 'parser_rejected' : 'empty']);
    if (!validPosts.some(p => p.postedAt >= cutoffMs)) throw new XTimelineError(['stale']);
    // Receiving readable old content is not evidence that a timeline is fresh.
    // Keep the 14-day backfill window, but require an attributable non-future
    // post in the visible Drops window before resetting the source's health.
    const attributablePosts = validPosts.filter(p =>
      /^\d+$/.test(p.idStr) && p.postedAt <= nowMs &&
      p.accountMatch === true
    );
    const hasFreshEvidence = attributablePosts.some(p => nowMs - p.postedAt <= DROPS_MAX_AGE);

    // Do not use a repost/GUID-only or future-skewed high ID as this
    // account's cursor, or manufacture source attribution for ingestion.
    let maxSeen = src.last_seen_id ?? '';
    const newPosts = attributablePosts.filter(p => {
      if (!maxSeen || compareSnowflakeIds(p.idStr, maxSeen) > 0) maxSeen = p.idStr;
      if (src.last_seen_id && compareSnowflakeIds(p.idStr, src.last_seen_id) <= 0) return false;
      return p.postedAt >= cutoffMs;
    });

    const sourceParseCtx: ParseContext = {
      ...parseCtx,
      sourceLang: src.lang ?? undefined,
      surfByDomain: surfIndex.byDomain,
      surfByTicker: surfIndex.byTicker,
    };

    // Nitter RSS only carries the t.co shortlink, and parseDropPost needs the real
    // destination to identify a project domain. Resolution is CPU-cheap to triage but
    // a network subrequest each, so spend the shared budget on posts that already look
    // like drops first; the rest only get whatever allowance is left.
    const preResolved = newPosts.map(p => ({ post: p, parsed: parseDropPost(p.text, p.urls, { ...sourceParseCtx, postedAt: p.postedAt, postUrl: p.postUrl }) }));
    const candidatePosts = preResolved.filter(r => r.parsed.isRelevantDrop).map(r => r.post);
    const otherPosts = preResolved.filter(r => !r.parsed.isRelevantDrop).map(r => r.post);
    const unresolved = new Set<ParsedXPost>();
    await resolveTcoUrlsInPosts(candidatePosts, TCO_MAX_PER_POLL, tcoBudget, unresolved);
    await resolveTcoUrlsInPosts(otherPosts, TCO_MAX_PER_POLL, tcoBudget);

    const orderedPosts = [...newPosts].sort((a, b) => compareSnowflakeIds(a.idStr, b.idStr));

    // A drop candidate whose shortlink is still unresolved has never been seen before:
    // hold the cursor at it so the next poll retries the link instead of skipping the
    // drop forever. Two bounds keep the hold finite. The post is ingested anyway when it
    // classifies as a drop, so an existing row no longer needs the hold. And a post that
    // never classifies (its only signal was behind the shortlink) gives up after the
    // retry window, so the cursor can never stall permanently.
    let holdId: string | null = null;
    const pending = orderedPosts.filter(p => unresolved.has(p) && nowMs - p.postedAt < TCO_RETRY_WINDOW_MS);
    if (pending.length > 0) {
      // Combined feeds can exceed D1's 100-bind cap. Keep one indexed query,
      // with only IDs that can still hold the cursor, not one query per chunk.
      const postIds = pending.map(p => `x:${src.handle}:${p.idStr}`);
      const rows = await db
        .prepare('SELECT id FROM posts WHERE id IN (SELECT value FROM json_each(?1))')
        .bind(JSON.stringify(postIds))
        .all<{ id: string }>();
      const ingested = new Set((rows.results ?? []).map(r => r.id));
      for (const p of pending) {
        if (ingested.has(`x:${src.handle}:${p.idStr}`)) continue;
        holdId = p.idStr;
        break;
      }
    }

    let capped = false;
    for (const p of orderedPosts) {
      const parsed = parseDropPost(p.text, p.urls, { ...sourceParseCtx, postedAt: p.postedAt, postUrl: p.postUrl });
      if (parsed.isRelevantDrop) {
        if (ingestedResults.length >= MAX_POSTS_PER_POLL) {
          capped = true;
          break;
        }
        const res = await ingestPostIntoCluster(
          db,
          {
            postId: `x:${src.handle}:${p.idStr}`,
            sourceId: src.id,
            sourceTrust: src.trust,
            postUrl: p.postUrl,
            postedAt: p.postedAt,
            text: p.text,
            htmlUrls: p.urls,
            sourceLang: src.lang ?? undefined,
          },
          sourceParseCtx,
          surfIndex,
          projectDomains,
          platformDomains,
          nowMs,
          parsed,
        );
        ingestedResults.push(res);
      }
      if (holdId && compareSnowflakeIds(p.idStr, holdId) >= 0) continue;
      if (!committedId || compareSnowflakeIds(p.idStr, committedId) > 0) {
        committedId = p.idStr;
      }
    }

    // While holding for an unresolved drop, the cursor must not fall forward to
    // maxSeen: only the posts below the hold point count as processed.
    const finalSeen = capped || holdId
      ? committedId
      : committedId && (!maxSeen || compareSnowflakeIds(committedId, maxSeen) > 0)
        ? committedId
        : maxSeen;
    // Historical ingestion/cursor progress is independent of current coverage.
    // A quiet or cached timeline is degraded/unverified, not proof of outright
    // transport failure. Reuse the bounded retry delay without refreshing last_ok_at.
    if (!hasFreshEvidence) {
      committedId = finalSeen;
      throw new XTimelineError(['stale_evidence']);
    }
    await runXSourceUpdate(db, diagnostic =>
        `UPDATE sources
         SET last_seen_id = CASE
               WHEN ?2 IS NOT NULL AND ?2 != '' AND (
                 last_seen_id IS NULL
                 OR length(?2) > length(last_seen_id)
                 OR (length(?2) = length(last_seen_id) AND ?2 > last_seen_id)
               )
               THEN ?2
               ELSE last_seen_id
             END,
             last_ok_at = ?3,
             last_polled_at = ?3,
             status = 'ok',
             fail_count = 0,
             first_fail_at = NULL,
             next_poll_at = NULL${diagnostic}
         WHERE id = ?1`,
      [src.id, finalSeen || src.last_seen_id, nowMs], 0, nowMs);

    return { insertedPosts: ingestedResults.length, failures: [], ingestedResults };
  } catch (err) {
    // Keep observed failures from optional comparisons only when coverage was
    // not verified. No raw error strings, bodies, headers, hosts or URLs stored.
    for (const reason of err instanceof XTimelineError ? err.failures : ['processing'] as const) diagnostics.add(reason);
    const failures = [...diagnostics];
    const backoff = computeXBackoff(src.fail_count ?? 0, src.first_fail_at ?? null, nowMs);
    await runXSourceUpdate(db, diagnostic =>
        `UPDATE sources
         SET last_polled_at = ?2,
             fail_count = ?3,
             first_fail_at = ?4,
             status = ?5,
             next_poll_at = ?6,
             last_seen_id = CASE
               WHEN ?7 IS NOT NULL AND ?7 != '' AND (
                 last_seen_id IS NULL
                 OR length(?7) > length(last_seen_id)
                 OR (length(?7) = length(last_seen_id) AND ?7 > last_seen_id)
               )
               THEN ?7
               ELSE last_seen_id
             END${diagnostic}
         WHERE id = ?1`,
      [src.id, nowMs, backoff.failCount, backoff.firstFailAt, failures.includes('stale_evidence') ? 'degraded' : backoff.status, backoff.nextPollAt, committedId || null],
      encodeXFailureMask(failures), nowMs);
    return { insertedPosts: ingestedResults.length, failures, ingestedResults };
  }
}

export async function pollXBatch(
  db: D1Database,
  batchSize = 3,
  nowMs = Date.now(),
  surfFeed?: AirdropFeed | null,
  fetcher?: (handle: string, nowMs?: number) => Promise<ParsedXPost[]>,
  rssMirrorBase?: string,
): Promise<XPollSummary> {
  const transport = new TimelineTransport();
  const effectiveFetcher =
    fetcher ?? ((handle: string, ts?: number, reasons?: Set<XFailure>) => fetchXTimelineBestEffort(handle, rssMirrorBase, ts, transport, reasons));
  const res = await db
    .prepare(
      `SELECT id, handle, lang, trust, last_seen_id, fail_count, first_fail_at
       FROM sources
       WHERE platform = 'x' AND enabled = 1 AND (next_poll_at IS NULL OR next_poll_at <= ?1)
       ORDER BY last_polled_at ASC NULLS FIRST
       LIMIT ?2`,
    )
    .bind(nowMs, Math.max(0, Math.min(batchSize, MAX_X_BATCH)))
    .all<XSourceRow>();

  const sources = res.results ?? [];
  if (sources.length === 0) {
    return { polled: 0, insertedPosts: 0, degraded: 0, ingestedResults: [] };
  }

  let projectDomains: Map<string, string>;
  let platformDomains: Set<string> | undefined;
  try {
    ({ projectDomains, platformDomains } = await loadKnownDomains(db, nowMs));
  } catch {
    await Promise.all(
      sources.map(src => runXSourceUpdate(db, diagnostic =>
        `UPDATE sources SET last_polled_at = ?2, status = 'degraded'${diagnostic} WHERE id = ?1`,
        [src.id, nowMs], encodeXFailureMask(['processing']), nowMs),
      ),
    );
    return { polled: sources.length, insertedPosts: 0, degraded: sources.length, ingestedResults: [], failures: { processing: sources.length } };
  }
  const surfIndex = buildSurfIndex(surfFeed);
  const parseCtx: ParseContext = { knownDomains: projectDomains };
  // One shared allowance for the whole run: three sources at eight each would blow
  // the documented per-poll subrequest bound.
  const tcoBudget: TcoResolveBudget = { remaining: TCO_MAX_PER_POLL };

  const outcomes = (
    await Promise.all(
      sources.map(async src => {
        try {
          return await pollSingleXSource(
            db,
            src,
            parseCtx,
            surfIndex,
            projectDomains,
            platformDomains,
            nowMs,
            effectiveFetcher,
            tcoBudget,
          );
        } catch {
          return { insertedPosts: 0, failures: ['processing'] as const, ingestedResults: [] };
        }
      }),
    )
  ).flat();

  let insertedPosts = 0;
  let degraded = 0;
  const failures: NonNullable<XPollSummary['failures']> = {};
  const ingestedResults: IngestPostResult[] = [];
  for (const o of outcomes) {
    insertedPosts += o.insertedPosts;
    if (o.failures.length > 0) degraded++;
    for (const reason of o.failures) failures[reason] = (failures[reason] ?? 0) + 1;
    ingestedResults.push(...o.ingestedResults);
  }

  return { polled: sources.length, insertedPosts, degraded, ingestedResults, ...(degraded ? { failures } : {}) };
}

import { publicDropLinks } from '../../shared/publicDrops';
import type { Card, FeedItem, FeedSourceRef, SourceHealth } from '../../shared/types';
import { formatRaiseShort, normalizeExternalUrl } from './format';

/** Match reported provenance only; action links are not source posts. */
export function hasFeedSourcePlatform(sources: readonly FeedSourceRef[], platform: FeedSourceRef['platform']): boolean {
  return sources.some(source => source.platform === platform && normalizeExternalUrl(source.postUrl) !== null);
}

export interface DisplayLink {
  url: string;
  label: string;
  known: boolean;
}

export interface DisplayRiskNote {
  id: string;
  text: string;
}

export interface FormattedSummary {
  lead: string;
  bullets: string[];
  text: string;
}

const RAW_IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const BENIGN_DNS_IPS = new Set(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4', '9.9.9.9']);
const LEADING_TITLE_NOISE_RE = /^[\s*#•·\-–—:>|\u200B-\u200D\uFEFF]+/;
const TRAILING_TITLE_NOISE_RE = /[\s:|\-–—•·]+$/;
const TRAILING_ENCODED_EMOJI_RE =
  /(?:%F0%9F(?:%[0-9A-F]{2}){2}|%E2%9C%[0-9A-F]{2}|%EF%B8%8F)[^\s&#]*$/i;
const REFERRAL_CODE_PATH_RE = /^\/(?:r|ref|invite)\/([a-z0-9_-]{3,24})\/?$/i;
const JOIN_PATH_RE = /^\/join\/([a-z0-9_-]{3,24})\/?$/i;
const CLEAN_SUBPATH_WORDS = new Set([
  'creator',
  'creators',
  'waitlist',
  'whitelist',
  'rewards',
  'beta',
  'early-access',
  'quest',
  'airdrop',
]);

type ReferralPathKind = 'root' | 'join' | 'invite';

function referralPathKind(pathname: string): ReferralPathKind | null {
  const refMatch = pathname.match(REFERRAL_CODE_PATH_RE);
  if (refMatch) {
    if (CLEAN_SUBPATH_WORDS.has(refMatch[1].toLowerCase())) return null;
    return /^\/invite\//i.test(pathname) ? 'invite' : 'root';
  }
  const joinMatch = pathname.match(JOIN_PATH_RE);
  if (!joinMatch) return null;
  const seg = joinMatch[1];
  const isCode = /\d/.test(seg) || seg.length <= 3 || (/[A-Z]/.test(seg) && /[a-z]/.test(seg));
  return isCode ? 'join' : null;
}

function cleanEquivalentPath(kind: ReferralPathKind): string {
  if (kind === 'join') return '/join';
  if (kind === 'invite') return '/invite';
  return '/';
}

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase() || '/';
}

function isTelegramBotHandle(handle?: string): boolean {
  return Boolean(handle && /bot$/i.test(handle));
}
const MEANINGFUL_HASH_RE = /^#[a-z0-9_-]{2,}$/i;
const CHANNEL_VARIANT_SUFFIX_RE = /_(?:chat|group|news|channel|ann|announcements|community|official)$/;

const TRACKING_PARAMS = new Set([
  'ref',
  'ref_',
  'ref_src',
  'ref_url',
  'referral',
  'referralcode',
  'referral_code',
  'refcode',
  'ref_code',
  'referrer',
  'invite',
  'invitecode',
  'invite_code',
  'inviter',
  'aff',
  'aff_id',
  'affiliate',
  'via',
  'fbclid',
  'gclid',
  'igshid',
  'si',
  'mc_cid',
  'mc_eid',
  'boost',
]);

const X_SHARE_PARAMS = new Set(['s', 't', 'a', 'src', 'ref_src', 'ref_url']);

const SOCIAL_HOSTS = new Set([
  'x.com',
  'twitter.com',
  't.me',
  'telegram.me',
  'youtube.com',
  'youtu.be',
  'discord.gg',
  'discord.com',
  'instagram.com',
  'tiktok.com',
]);

const BIO_AGGREGATOR_HOSTS = new Set([
  'linktr.ee',
  'linktree.com',
  'beacons.ai',
  'bio.link',
]);

const GENERIC_LEAF_SEGMENTS = new Set(['overview', 'index', 'index.html', 'home']);

const UNVERIFIED_DOMAIN_RE = /^Domain not in verified registry:\s*(\S+)$/i;
const PLAIN_HTTP_RE = /^Insecure transport \(plain http\):\s*(\S+)$/i;

const TURKISH_CHAR_RE = /[\u011e\u011f\u015e\u015f\u0130\u0131]/;
const TURKISH_APOSTROPHE_RE =
  /\b[A-Z0-9]{2,}'(?:ye|ya|te|ta|de|da|nin|n\u0131n|nun|n\u00fcn|in|\u0131n|un|\u00fcn|den|dan|ten|tan)\b/i;
const TURKISH_WORD_RE =
  /\b(?:bir kaynak|a\u00e7\u0131klad\u0131|s\u00f6yledi|bildirdi|belirtti|duyurdu|hakk\u0131nda|g\u00f6re|yapt\u0131\u011f\u0131|olarak|i\u00e7in|olmad\u0131\u011f\u0131n\u0131|oldu\u011funu|kald\u0131\u011f\u0131n\u0131|de\u011fil|veya)\b/i;

const DANGLING_LABEL_RE =
  /\s*(?:(?:[\u{1F4D6}\u{1F4CC}\u{1F517}\u{27A1}\u{FE0F}\u{1F449}\u{2192}]+\s*)?(?:source|sorce|link|register|apply\s+here|apply\s+now|check\s+here|go\s+to|join\s+waitlist|winnerlist|lfg)\s*:|[\u{1F4D6}\u{1F4CC}\u{1F517}\u{27A1}\u{1F449}\u{2192}]\u{FE0F}?\s*(?:source|sorce|link|register|check\s+here|apply\s+now)?|[\u{27A1}\u{1F449}\u{2192}]\u{FE0F}?)\s*$/iu;

const DANGLING_PHRASE_RE =
  /\s+(?:as\s+part|such\s+as|as\s+well\s+as|in\s+order|due\s+to|up\s+to|based\s+on|along\s+with|according\s+to)$/i;

const DANGLING_CONNECTOR_RE =
  /\s+(?:and|or|but|nor|so|yet|the|a|an|of|to|in|for|with|on|at|by|from|as|into|onto|upon|over|under|about|around|through|across|between|among|during|without|within|against|toward|towards|via|per|including|such|like|than|then|that|this|these|those|which|who|whom|whose|where|when|while|is|are|was|were|be|been|being|has|have|had|will|would|could|should|can|may|might|must|not|no|your|our|their|its|his|her|my|dan|atau|yang|di|ke|dari|untuk|dengan|pada|oleh)$/i;

const COMPLETE_SHORT_ELLIPSIS_WORDS = new Set([
  'soon',
  'more',
  'now',
  'here',
  'today',
  'live',
  'open',
  'free',
  'next',
  'ready',
]);

const LINK_BOUNDARY_RE = /[\/\-_?&=#.]/;

const MAX_LINK_LABEL_LEN = 48;
const MAX_DISPLAY_BULLETS = 4;

interface LinkCandidate {
  url: URL;
  href: string;
  bareHost: string;
  known: boolean;
  isSocial: boolean;
  isBioAggregator: boolean;
  referralKind: ReferralPathKind | null;
  tier: number;
  order: number;
}

function bareHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function isRawIpHost(host: string): boolean {
  return RAW_IPV4_RE.test(host) || host.startsWith('[');
}

function hostMatchesDomain(host: string, domain: string): boolean {
  const normDomain = bareHostname(domain);
  return host === normDomain || host.endsWith(`.${normDomain}`);
}

export function dedupeFeedSources(sources: FeedItem['sources']): FeedItem['sources'] {
  const seen = new Set<string>();
  const out: FeedItem['sources'] = [];
  for (const src of sources) {
    const url = normalizeExternalUrl(src.postUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url === src.postUrl ? src : { ...src, postUrl: url });
  }
  return out;
}

export function formatProjectTitle(project: string): string {
  const cleaned = project
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LEADING_TITLE_NOISE_RE, '')
    .replace(TRAILING_TITLE_NOISE_RE, '')
    .trim();
  return cleaned || 'Web3 Project';
}

function sanitizeFeedUrl(raw: string): { url: URL; hadBoostParam: boolean } | null {
  const decoded = raw.trim().replace(/&amp;/gi, '&');
  if (!decoded || /\s/.test(decoded)) return null;
  if (decoded.includes('\u2026') || /%e2%80%a6/i.test(decoded)) return null;

  const strippedEmoji = decoded.replace(TRAILING_ENCODED_EMOJI_RE, '');
  let parsed: URL;
  try {
    parsed = new URL(strippedEmoji);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;

  const host = bareHostname(parsed.hostname);
  if (!host.includes('.') || isRawIpHost(host)) return null;

  const hadBoostParam = parsed.searchParams.has('boost');
  const isXHost = host === 'x.com' || host === 'twitter.com';
  const isSubstackHost = hostMatchesDomain(host, 'substack.com');
  for (const key of [...parsed.searchParams.keys()]) {
    const lk = key.toLowerCase();
    if (
      lk.startsWith('utm_') ||
      lk.startsWith('ref_') ||
      TRACKING_PARAMS.has(lk) ||
      (isXHost && X_SHARE_PARAMS.has(lk)) ||
      (isSubstackHost && lk === 'r')
    ) {
      parsed.searchParams.delete(key);
    }
  }

  if (parsed.hash === '#' || /^#update$/i.test(parsed.hash)) {
    parsed.hash = '';
  }

  return { url: parsed, hadBoostParam };
}

function buildSourceMatchers(sources: FeedItem['sources']): { handles: Set<string>; stems: Set<string> } {
  const handles = new Set<string>();
  const stems = new Set<string>();
  for (const src of sources) {
    const handle = src.handle.trim().toLowerCase();
    if (!handle) continue;
    handles.add(handle);
    if (handle.includes('_')) {
      const stem = handle.split('_')[0];
      if (stem.length >= 4) stems.add(stem);
    }
  }
  return { handles, stems };
}

function isDroppedNoiseUrl(
  url: URL,
  hadBoostParam: boolean,
  sourceMatchers: { handles: Set<string>; stems: Set<string> },
): boolean {
  const host = bareHostname(url.hostname);
  const segs = url.pathname.split('/').filter(Boolean);

  if (host === 't.me' || host === 'telegram.me') {
    if (segs.length === 0 || hadBoostParam) return true;
    const handle = segs[0].toLowerCase();
    if (handle === 'c' || handle === 'joinchat' || handle.startsWith('+')) return true;
    if (sourceMatchers.handles.has(handle)) return true;
    if (CHANNEL_VARIANT_SUFFIX_RE.test(handle)) {
      const stem = handle.split('_')[0];
      if (sourceMatchers.stems.has(stem)) return true;
    }
    return false;
  }

  if (host === 'x.com' || host === 'twitter.com') {
    const first = segs[0]?.toLowerCase() ?? '';
    return !first || first === 'search' || first === 'hashtag' || first === 'explore' || first === 'home';
  }

  if (BIO_AGGREGATOR_HOSTS.has(host)) {
    if (segs.length === 0) return true;
    return sourceMatchers.handles.has(segs[0].toLowerCase());
  }

  return false;
}

function canonicalLinkKey(url: URL, bareHost: string): string {
  const segs = url.pathname.split('/').filter(Boolean);

  if (bareHost === 't.me' || bareHost === 'telegram.me') {
    const handle = (segs[0] ?? '').toLowerCase();
    if (!isTelegramBotHandle(handle)) {
      return `tg:${handle}`;
    }
    const subpath = segs.slice(1).join('/').toLowerCase();
    const sortedParams = [...url.searchParams.entries()]
      .sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    return `tg:${handle}${subpath ? `/${subpath}` : ''}${sortedParams ? `?${sortedParams}` : ''}`;
  }

  if (bareHost === 'x.com' || bareHost === 'twitter.com') {
    const first = (segs[0] ?? '').toLowerCase();
    return first === 'i' ? 'x:i' : `x:${first}`;
  }

  const normPath = url.pathname.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const sortedParams = [...url.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const hashKey = normPath === '/' && MEANINGFUL_HASH_RE.test(url.hash) ? url.hash.toLowerCase() : '';
  return `${bareHost}${normPath}${sortedParams ? `?${sortedParams}` : ''}${hashKey}`;
}

function shouldReplaceCandidate(existing: LinkCandidate, incoming: LinkCandidate): boolean {
  const existingHttps = existing.url.protocol === 'https:';
  const incomingHttps = incoming.url.protocol === 'https:';
  if (incomingHttps !== existingHttps) return incomingHttps;
  if (incoming.known !== existing.known) return incoming.known;
  return false;
}

function meaningfulPathSegments(url: URL): string[] {
  const raw = url.pathname.split('/').filter(Boolean);
  const filtered: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const seg = raw[i];
    // Strip YYYY/MM/DD date segments inside article URLs.
    if (/^(?:19|20)\d{2}$/.test(seg) && i < raw.length - 1) {
      while (i + 1 < raw.length - 1 && /^\d{1,2}$/.test(raw[i + 1])) {
        i += 1;
      }
      continue;
    }
    filtered.push(seg);
  }
  while (filtered.length > 1 && GENERIC_LEAF_SEGMENTS.has(filtered[filtered.length - 1].toLowerCase())) {
    filtered.pop();
  }
  return filtered;
}

function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const budget = Math.max(1, maxLen - 1);
  let slice = text.slice(0, budget);
  if (budget >= 8 && !LINK_BOUNDARY_RE.test(text[budget] ?? '')) {
    const minKeep = Math.max(4, Math.floor(budget * 0.55));
    for (let i = slice.length - 1; i >= minKeep; i -= 1) {
      if (LINK_BOUNDARY_RE.test(slice[i])) {
        slice = slice.slice(0, i);
        break;
      }
    }
  }
  const cleaned = slice.replace(/[-/_?&=#.]+$/, '') || text.slice(0, budget);
  return `${cleaned}\u2026`;
}

function formatBotLabelWithSuffix(handle: string, suffix: string, maxLen: number): string {
  const full = `t.me/${handle}${suffix}`;
  if (full.length <= maxLen) return full;
  const minPrefixLen = 't.me/'.length + Math.min(handle.length, 4) + 1;
  const safeSuffix = suffix.length <= maxLen - minPrefixLen ? suffix : truncateLabel(suffix, maxLen - minPrefixLen);
  const handleChars = Math.max(0, maxLen - 't.me/'.length - 1 - safeSuffix.length);
  if (handleChars === 0) return truncateLabel(full, maxLen);
  return `t.me/${handle.slice(0, handleChars)}\u2026${safeSuffix}`;
}

function buildSameHostSuffix(url: URL, sameHostUrls: URL[]): string {
  const cleanSegs = meaningfulPathSegments(url);
  if (cleanSegs.length === 0) {
    return MEANINGFUL_HASH_RE.test(url.hash) ? `/${url.hash}` : '';
  }

  // If peer URLs on this host share the exact first two segments, show the trailing pair so labels diverge.
  const firstTwo = cleanSegs.slice(0, 2).join('/');
  const collidesOnFirstTwo =
    cleanSegs.length >= 3 &&
    sameHostUrls.some(peer => peer !== url && meaningfulPathSegments(peer).slice(0, 2).join('/') === firstTwo);

  const subPath = collidesOnFirstTwo ? cleanSegs.slice(-2).join('/') : cleanSegs.slice(0, 2).join('/');
  const pathCollidesWithPeer = sameHostUrls.some(
    peer => peer !== url && meaningfulPathSegments(peer).join('/') === cleanSegs.join('/'),
  );
  if (pathCollidesWithPeer) {
    const firstParam = [...url.searchParams.entries()][0];
    if (firstParam) {
      return `/${subPath}?${firstParam[0]}=${firstParam[1]}`;
    }
  }
  return `/${subPath}`;
}

function tailTruncateSuffix(suffix: string, maxLen: number): string {
  if (suffix.length <= maxLen) return suffix;
  const keep = Math.max(1, maxLen - 2);
  const startIdx = suffix.length - keep;
  let tail = suffix.slice(startIdx);
  if (startIdx > 0 && !LINK_BOUNDARY_RE.test(suffix[startIdx - 1])) {
    const minTail = Math.max(6, Math.floor(keep * 0.4));
    for (let i = 0; i < tail.length - minTail; i += 1) {
      if (LINK_BOUNDARY_RE.test(tail[i])) {
        tail = tail.slice(i + 1);
        break;
      }
    }
  }
  tail = tail.replace(/^[-/_]+/, '');
  return `/\u2026${tail || suffix.slice(-keep)}`;
}

function maxCommonPrefixIndex(value: string, peers: string[]): number {
  let diffIdx = 0;
  for (const peer of peers) {
    if (peer === value) continue;
    let i = 0;
    const limit = Math.min(value.length, peer.length);
    while (i < limit && value[i] === peer[i]) i += 1;
    if (i > diffIdx) diffIdx = i;
  }
  return diffIdx;
}

function diffWindowSuffix(suffix: string, peers: string[], maxLen: number): string {
  const diffIdx = maxCommonPrefixIndex(suffix, peers);
  const innerBudget = Math.max(1, maxLen - 3);
  let start = Math.max(0, Math.min(diffIdx, Math.max(0, suffix.length - innerBudget)));
  if (start > 0 && !LINK_BOUNDARY_RE.test(suffix[start - 1])) {
    const backLimit = Math.max(0, start - Math.min(12, Math.floor(innerBudget * 0.45)));
    let snapped = false;
    for (let i = start - 1; i >= backLimit; i -= 1) {
      if (LINK_BOUNDARY_RE.test(suffix[i])) {
        start = i + 1;
        snapped = true;
        break;
      }
    }
    if (!snapped) {
      for (let i = start; i < diffIdx; i += 1) {
        if (LINK_BOUNDARY_RE.test(suffix[i])) {
          start = i + 1;
          break;
        }
      }
    }
  }
  let end = Math.min(suffix.length, start + innerBudget);
  if (end < suffix.length && !LINK_BOUNDARY_RE.test(suffix[end])) {
    const minEnd = Math.max(diffIdx + 2, start + Math.max(4, Math.floor(innerBudget * 0.5)));
    for (let i = end - 1; i >= minEnd; i -= 1) {
      if (LINK_BOUNDARY_RE.test(suffix[i])) {
        end = i;
        break;
      }
    }
  }
  const chunk = suffix.slice(start, end).replace(/^[-/_]+/, '').replace(/[-/_]+$/, '') || suffix.slice(start, end);
  return end >= suffix.length ? `/\u2026${chunk}` : `/\u2026${chunk}\u2026`;
}

function hostPrefixAndBudget(host: string, maxLen: number): { hostPrefix: string; suffixBudget: number } {
  if (host.length <= maxLen - 12) {
    return { hostPrefix: host, suffixBudget: maxLen - host.length };
  }
  const minHostChars = Math.min(host.length, 10);
  const trimmedHost = host.slice(0, minHostChars).replace(/[-._/]+$/, '') || host.slice(0, minHostChars);
  const hostPrefix = `${trimmedHost}\u2026`;
  return { hostPrefix, suffixBudget: maxLen - hostPrefix.length };
}

function dualDiffWindowSuffix(
  fullKey: string,
  subDiffIdx: number,
  outerDiffIdx: number,
  maxLen: number,
): string {
  if (maxLen <= 5) return truncateLabel(fullKey, maxLen);
  const lo = Math.min(subDiffIdx, outerDiffIdx);
  const hi = Math.max(subDiffIdx, outerDiffIdx);
  // If both diff indices fit in one window, use a single window starting at `lo`.
  const singleBudget = Math.max(1, maxLen - 3);
  if (hi - lo < singleBudget - 2) {
    const start = lo <= 2 ? 0 : Math.max(0, Math.min(lo, Math.max(0, fullKey.length - singleBudget)));
    const end = start + singleBudget;
    const chunk = fullKey.slice(start, end);
    const prefix = start === 0 ? '' : '/\u2026';
    const trailer = end >= fullKey.length ? '' : '\u2026';
    return `${prefix}${chunk}${trailer}`.slice(0, maxLen);
  }

  // Split budget across both distinguishing positions (leading window + ellipsis + second window).
  const firstStart = lo <= 3 ? 0 : lo;
  const firstPrefix = firstStart === 0 ? '' : '/\u2026';
  const available = maxLen - firstPrefix.length - 1; // reserve 1 char for middle ellipsis
  if (available < 4) return truncateLabel(fullKey, maxLen);
  const leftLen = Math.max(2, Math.floor(available / 2));
  const rightBudget = available - leftLen;
  const leftChunk = fullKey.slice(firstStart, firstStart + leftLen);
  const rightStart = Math.max(firstStart + leftLen, Math.min(hi, Math.max(0, fullKey.length - Math.max(1, rightBudget - 1))));
  const needsTailEllipsis = rightStart + rightBudget < fullKey.length;
  const rightLen = Math.max(1, rightBudget - (needsTailEllipsis ? 1 : 0));
  const rightChunk = fullKey.slice(rightStart, rightStart + rightLen);
  return `${firstPrefix}${leftChunk}\u2026${rightChunk}${needsTailEllipsis ? '\u2026' : ''}`;
}

function appendOrdinalDisambiguator(baseLabel: string, usedLower: Set<string>, maxLen: number): string {
  for (let n = 2; n < 1000; n += 1) {
    const tag = ` #${n}`;
    const trimmedBase = truncateLabel(baseLabel, Math.max(1, maxLen - tag.length));
    const candidate = `${trimmedBase}${tag}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return baseLabel;
}

function disambiguateSelectedLabels(
  selected: LinkCandidate[],
  initialLabels: string[],
  byHost: Map<string, URL[]>,
): string[] {
  const labels = [...initialLabels];
  const groups = new Map<string, number[]>();
  for (let i = 0; i < labels.length; i += 1) {
    const key = labels[i].toLowerCase();
    const list = groups.get(key) ?? [];
    list.push(i);
    groups.set(key, list);
  }
  if (groups.size === labels.length) return labels;

  const usedLower = new Set<string>();
  for (const [key, indices] of groups) {
    if (indices.length === 1) usedLower.add(key);
  }

  for (const indices of groups.values()) {
    if (indices.length <= 1) continue;

    // Stage 1: for same-host collisions, compute subgroup + global diff windows over full path+query+hash.
    const host = selected[indices[0]].bareHost;
    const sameHostGroup = indices.every(idx => selected[idx].bareHost === host);
    if (sameHostGroup) {
      const { hostPrefix, suffixBudget } = hostPrefixAndBudget(host, MAX_LINK_LABEL_LEN);
      const sameHostKeys = (byHost.get(host) ?? []).map(u => `${u.pathname}${u.search}${u.hash}` || '/');
      const groupKeys = indices.map(idx => {
        const u = selected[idx].url;
        return `${u.pathname}${u.search}${u.hash}` || '/';
      });

      const candidates = indices.map((_, pos) => {
        const key = groupKeys[pos];
        const subPeers = groupKeys.filter((_, p) => p !== pos);
        const outerPeers = sameHostKeys.filter(k => k !== key);
        const subDiff = maxCommonPrefixIndex(key, subPeers);
        const outerDiff = maxCommonPrefixIndex(key, outerPeers);
        const suffix = dualDiffWindowSuffix(key, subDiff, outerDiff, suffixBudget);
        return `${hostPrefix}${suffix}`;
      });

      const candLower = candidates.map(c => c.toLowerCase());
      const allDistinct =
        new Set(candLower).size === candidates.length &&
        candLower.every(c => !usedLower.has(c)) &&
        candidates.every(c => c.length <= MAX_LINK_LABEL_LEN);
      if (allDistinct) {
        for (let pos = 0; pos < indices.length; pos += 1) {
          labels[indices[pos]] = candidates[pos];
          usedLower.add(candLower[pos]);
        }
        continue;
      }
    }

    // Stage 2: guaranteed collision-free backstop within MAX_LINK_LABEL_LEN (never drop selected links).
    for (let pos = 0; pos < indices.length; pos += 1) {
      const idx = indices[pos];
      const base = labels[idx];
      if (!usedLower.has(base.toLowerCase())) {
        usedLower.add(base.toLowerCase());
      } else {
        const unique = appendOrdinalDisambiguator(base, usedLower, MAX_LINK_LABEL_LEN);
        labels[idx] = unique;
        usedLower.add(unique.toLowerCase());
      }
    }
  }

  return labels;
}

function formatDisambiguatedHostLabel(
  host: string,
  suffix: string,
  peerSuffixes: string[],
  maxLen: number,
): string {
  const keepFullHost = host.length <= maxLen - 12;
  let hostPrefix: string;
  let suffixBudget: number;

  if (keepFullHost) {
    hostPrefix = host;
    suffixBudget = maxLen - host.length;
  } else {
    const minHostChars = Math.min(host.length, 10);
    const maxSuffixBudget = maxLen - minHostChars - 1;
    if (suffix.length <= maxSuffixBudget) {
      const hostChars = maxLen - 1 - suffix.length;
      const trimmedHost = host.slice(0, hostChars).replace(/[-._/]+$/, '') || host.slice(0, hostChars);
      return `${trimmedHost}\u2026${suffix}`;
    }
    const trimmedHost = host.slice(0, minHostChars).replace(/[-._/]+$/, '') || host.slice(0, minHostChars);
    hostPrefix = `${trimmedHost}\u2026`;
    suffixBudget = maxLen - hostPrefix.length;
  }

  const distinctPeers = peerSuffixes.filter(p => p && p !== suffix);
  const head = truncateLabel(suffix, suffixBudget);
  const headCollides = distinctPeers.some(p => truncateLabel(p, suffixBudget).toLowerCase() === head.toLowerCase());
  if (!headCollides) return `${hostPrefix}${head}`;

  const tail = tailTruncateSuffix(suffix, suffixBudget);
  const tailCollides = distinctPeers.some(p => tailTruncateSuffix(p, suffixBudget).toLowerCase() === tail.toLowerCase());
  if (!tailCollides) return `${hostPrefix}${tail}`;

  return `${hostPrefix}${diffWindowSuffix(suffix, distinctPeers, suffixBudget)}`;
}

function formatLinkLabel(url: URL, sameHostUrls: URL[]): string {
  const host = bareHostname(url.hostname);
  const segs = url.pathname.split('/').filter(Boolean);

  if (host === 't.me' || host === 'telegram.me') {
    const handle = segs[0];
    if (!handle) return 't.me';
    if (isTelegramBotHandle(handle)) {
      const handleLower = handle.toLowerCase();
      const sameBotPeers = sameHostUrls.filter(
        peer => (peer.pathname.split('/').filter(Boolean)[0] ?? '').toLowerCase() === handleLower,
      );
      if (sameBotPeers.length > 1) {
        const subpath = segs.slice(1).join('/');
        const launchKey = ['start', 'startapp', 'startgroup', 'startchannel'].find(k => url.searchParams.has(k));
        const paramPair = launchKey
          ? ([launchKey, url.searchParams.get(launchKey) ?? ''] as const)
          : [...url.searchParams.entries()][0];
        const querySuffix = paramPair ? `?${paramPair[0]}=${paramPair[1]}` : '';
        const suffix = `${subpath ? `/${subpath}` : ''}${querySuffix}`;
        if (suffix) {
          return formatBotLabelWithSuffix(handle, suffix, MAX_LINK_LABEL_LEN);
        }
      }
    }
    return truncateLabel(`t.me/${handle}`, MAX_LINK_LABEL_LEN);
  }
  if (host === 'x.com' || host === 'twitter.com') {
    if (segs[0] && segs[0].toLowerCase() !== 'i') {
      return truncateLabel(`${host}/@${segs[0]}`, MAX_LINK_LABEL_LEN);
    }
    return `${host}/post`;
  }
  if (host === 'youtube.com') {
    return segs[0]?.startsWith('@') ? truncateLabel(`youtube.com/${segs[0]}`, MAX_LINK_LABEL_LEN) : 'youtube.com';
  }
  if (host === 'discord.gg') {
    return segs[0] ? truncateLabel(`discord.gg/${segs[0]}`, MAX_LINK_LABEL_LEN) : 'discord.gg';
  }
  if (BIO_AGGREGATOR_HOSTS.has(host)) {
    return segs[0] ? truncateLabel(`${host}/${segs[0]}`, MAX_LINK_LABEL_LEN) : host;
  }

  if (sameHostUrls.length <= 1) return host;

  const suffix = buildSameHostSuffix(url, sameHostUrls);
  if (!suffix) return host;

  const full = `${host}${suffix}`;
  if (full.length <= MAX_LINK_LABEL_LEN) return full;

  const simple = truncateLabel(full, MAX_LINK_LABEL_LEN);
  const peerSuffixes = sameHostUrls
    .filter(peer => peer !== url)
    .map(peer => buildSameHostSuffix(peer, sameHostUrls));
  const simpleCollides = peerSuffixes.some(
    ps => ps && truncateLabel(`${host}${ps}`, MAX_LINK_LABEL_LEN).toLowerCase() === simple.toLowerCase(),
  );
  if (!simpleCollides && host.length <= MAX_LINK_LABEL_LEN - 12) {
    return simple;
  }

  return formatDisambiguatedHostLabel(host, suffix, peerSuffixes, MAX_LINK_LABEL_LEN);
}

function selectBalancedCandidates(candidates: LinkCandidate[], max: number): LinkCandidate[] {
  const nonSocial = candidates.filter(c => !c.isSocial);
  const social = candidates.filter(c => c.isSocial);
  const picked: LinkCandidate[] = [];
  const used = new Set<LinkCandidate>();

  // Pass 1: one top link per distinct non-social host for host diversity.
  const seenNonSocialHosts = new Set<string>();
  for (const c of nonSocial) {
    if (picked.length >= max) break;
    if (seenNonSocialHosts.has(c.bareHost)) continue;
    seenNonSocialHosts.add(c.bareHost);
    picked.push(c);
    used.add(c);
  }

  // Pass 2: fill remaining slots with additional actionable paths on non-social hosts.
  for (const c of nonSocial) {
    if (picked.length >= max) break;
    if (used.has(c)) continue;
    picked.push(c);
    used.add(c);
  }

  // Pass 3: fill any remaining slots with social links.
  for (const c of social) {
    if (picked.length >= max) break;
    if (used.has(c)) continue;
    picked.push(c);
    used.add(c);
  }

  return picked;
}

export function prepareFeedLinks(
  item: Parameters<typeof publicDropLinks>[0],
  options?: { max?: number },
): DisplayLink[] {
  const max = options?.max ?? 3;
  if (item.links.length === 0 || max <= 0) return [];

  const sourceMatchers = buildSourceMatchers(item.sources);
  const deduped = new Map<string, LinkCandidate>();

  publicDropLinks(item).forEach((rawLink, order) => {
    const parsed = sanitizeFeedUrl(rawLink.url);
    if (!parsed) return;
    if (isDroppedNoiseUrl(parsed.url, parsed.hadBoostParam, sourceMatchers)) return;

    const host = bareHostname(parsed.url.hostname);
    const segs = parsed.url.pathname.split('/').filter(Boolean);
    const isTgBot = (host === 't.me' || host === 'telegram.me') && isTelegramBotHandle(segs[0]);
    const isBioAggregator = BIO_AGGREGATOR_HOSTS.has(host);
    const isSocial = (SOCIAL_HOSTS.has(host) && !isTgBot) || isBioAggregator;
    const referralKind = isSocial ? null : referralPathKind(parsed.url.pathname);
    const matchesDomain = Boolean(item.domain && hostMatchesDomain(host, item.domain));

    const known = rawLink.known === true && parsed.url.protocol === 'https:';
    const tier = !isSocial ? (known ? 0 : matchesDomain ? 1 : 2) : 3;
    const candidate: LinkCandidate = {
      url: parsed.url,
      href: parsed.url.href,
      bareHost: host,
      known,
      isSocial,
      isBioAggregator,
      referralKind,
      tier,
      order,
    };

    const key = canonicalLinkKey(parsed.url, host);
    const prev = deduped.get(key);
    if (!prev) {
      deduped.set(key, candidate);
    } else if (shouldReplaceCandidate(prev, candidate)) {
      deduped.set(key, { ...candidate, order: Math.min(prev.order, candidate.order) });
    }
  });

  let candidates = [...deduped.values()];

  const hasNonSocial = candidates.some(c => !c.isSocial);
  if (hasNonSocial) {
    candidates = candidates.filter(c => !c.isBioAggregator);
  }

  const cleanPathsByHost = new Map<string, Set<string>>();
  for (const c of candidates) {
    if (c.isSocial || c.referralKind !== null) continue;
    let paths = cleanPathsByHost.get(c.bareHost);
    if (!paths) {
      paths = new Set<string>();
      cleanPathsByHost.set(c.bareHost, paths);
    }
    paths.add(normalizePathname(c.url.pathname));
  }
  candidates = candidates.filter(c => {
    if (!c.referralKind) return true;
    return !cleanPathsByHost.get(c.bareHost)?.has(cleanEquivalentPath(c.referralKind));
  });

  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const aHttps = a.url.protocol === 'https:' ? 0 : 1;
    const bHttps = b.url.protocol === 'https:' ? 0 : 1;
    if (aHttps !== bHttps) return aHttps - bHttps;
    return a.order - b.order;
  });

  const selected = selectBalancedCandidates(candidates, max);

  const byHost = new Map<string, URL[]>();
  for (const c of selected) {
    const list = byHost.get(c.bareHost) ?? [];
    list.push(c.url);
    byHost.set(c.bareHost, list);
  }

  const initialLabels = selected.map(c => formatLinkLabel(c.url, byHost.get(c.bareHost) ?? [c.url]));
  const labels = disambiguateSelectedLabels(selected, initialLabels, byHost);
  return selected.map((c, idx) => ({ url: c.href, label: labels[idx], known: c.known }));
}

export function formatRiskReasons(item: Pick<FeedItem, 'risk' | 'links' | 'domain'>): DisplayRiskNote[] {
  if (item.risk.reasons.length === 0) return [];

  if (item.risk.level === 'risk') {
    const unique = new Set<string>();
    const out: DisplayRiskNote[] = [];
    for (const raw of item.risk.reasons) {
      const cleaned = raw.replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
      if (!cleaned || unique.has(cleaned)) continue;
      unique.add(cleaned);
      out.push({ id: cleaned, text: cleaned });
    }
    return out;
  }

  const verifiedHttpsHosts = new Set<string>();
  for (const link of item.links) {
    if (link.known !== true) continue;
    try {
      const u = new URL(link.url.trim());
      if (u.protocol === 'https:' && !u.username && !u.password) {
        verifiedHttpsHosts.add(bareHostname(u.hostname));
      }
    } catch {
      // Ignore unparseable links.
    }
  }

  const plainHttpCounts = new Map<string, number>();
  const otherNotes = new Set<string>();

  for (const raw of item.risk.reasons) {
    const cleaned = raw.replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    const unverifiedMatch = cleaned.match(UNVERIFIED_DOMAIN_RE);
    if (unverifiedMatch) {
      const host = bareHostname(unverifiedMatch[1]);
      const contradicted = [...verifiedHttpsHosts].some(vh => hostMatchesDomain(vh, host));
      if (!contradicted) {
        otherNotes.add(`Domain not in verified registry: ${host}`);
      }
      continue;
    }

    const httpMatch = cleaned.match(PLAIN_HTTP_RE);
    if (httpMatch) {
      try {
        const u = new URL(httpMatch[1]);
        const host = bareHostname(u.hostname);
        if (BENIGN_DNS_IPS.has(host)) continue;
        if (isRawIpHost(host)) {
          otherNotes.add(cleaned);
          continue;
        }
        plainHttpCounts.set(host, (plainHttpCounts.get(host) ?? 0) + 1);
      } catch {
        otherNotes.add(cleaned);
      }
      continue;
    }

    otherNotes.add(cleaned);
  }

  if (plainHttpCounts.size === 1) {
    const [[host, count]] = [...plainHttpCounts.entries()];
    otherNotes.add(
      count === 1
        ? `Plain HTTP link detected: ${host}`
        : `Plain HTTP links detected: ${host} (${count} links)`,
    );
  } else if (plainHttpCounts.size === 2) {
    const hosts = [...plainHttpCounts.keys()];
    otherNotes.add(`Plain HTTP links detected: ${hosts[0]}, ${hosts[1]}`);
  } else if (plainHttpCounts.size >= 3) {
    const hosts = [...plainHttpCounts.keys()];
    otherNotes.add(`Plain HTTP links detected: ${hosts[0]}, ${hosts[1]} (+${hosts.length - 2} more domains)`);
  }

  return [...otherNotes].map(text => ({ id: text, text }));
}

function hasTurkishSignal(segment: string): boolean {
  return TURKISH_CHAR_RE.test(segment) || TURKISH_APOSTROPHE_RE.test(segment) || TURKISH_WORD_RE.test(segment);
}

function hasSubstantialAscii(segment: string): boolean {
  const letters = segment.match(/[A-Za-z]/g);
  return (letters?.length ?? 0) >= 12;
}

const EXPLICIT_TR_MARKER_RE = /^(?:\[?\s*(?:TR|T\u00fcrk\u00e7e|Turkish)\s*\]?\s*[:\-\u2013\u2014])/i;

function normalizeAsciiFold(input: string): string {
  return input
    .replace(/\u011e/g, 'G')
    .replace(/\u011f/g, 'g')
    .replace(/\u015e/g, 'S')
    .replace(/\u015f/g, 's')
    .replace(/\u0130/g, 'I')
    .replace(/\u0131/g, 'i')
    .replace(/[\u00d6\u00f6]/g, m => (m === '\u00d6' ? 'O' : 'o'))
    .replace(/[\u00dc\u00fc]/g, m => (m === '\u00dc' ? 'U' : 'u'))
    .replace(/[\u00c7\u00e7]/g, m => (m === '\u00c7' ? 'C' : 'c'));
}

function normalizeDuplicateKey(text: string): string {
  return normalizeAsciiFold(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function filterTurkishSegments(parts: string[]): string[] | null {
  const nonTurkish = parts.filter(p => !hasTurkishSignal(p));
  if (nonTurkish.length === 0 || nonTurkish.length >= parts.length || !nonTurkish.some(hasSubstantialAscii)) {
    return null;
  }
  const nonTurkishKeys = new Set(nonTurkish.map(normalizeDuplicateKey).filter(Boolean));
  let droppedAny = false;
  const kept = parts.filter(part => {
    if (!hasTurkishSignal(part)) return true;
    const isTranslation =
      EXPLICIT_TR_MARKER_RE.test(part) || nonTurkishKeys.has(normalizeDuplicateKey(part));
    if (isTranslation) {
      droppedAny = true;
      return false;
    }
    return true;
  });
  return droppedAny && kept.length > 0 ? kept : null;
}

function stripBilingualTurkishDuplicate(input: string): string {
  const lineParts = input
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean);
  if (lineParts.length >= 2) {
    const kept = filterTurkishSegments(lineParts);
    if (kept) return kept.join(' ');
  }

  const wireParts = input
    .split(/\s+\*(?=\S)/)
    .map(p => p.trim())
    .filter(Boolean);
  if (wireParts.length >= 2) {
    const kept = filterTurkishSegments(wireParts);
    if (kept) return kept.join(' ');
  }

  const sentences = input
    .split(/(?<=[.!?])\s+/)
    .map(p => p.trim())
    .filter(Boolean);
  if (sentences.length >= 2) {
    const kept = filterTurkishSegments(sentences);
    if (kept) return kept.join(' ');
  }

  return input;
}

function dedupeDoubledText(input: string): string {
  if (input.length >= 16 && input.length % 2 === 0) {
    const half = input.length / 2;
    if (input.slice(0, half).toLowerCase() === input.slice(half).toLowerCase()) {
      return input.slice(0, half).trim();
    }
  }
  if (input.length >= 17 && input.length % 2 === 1) {
    const mid = Math.floor(input.length / 2);
    if (input[mid] === ' ' && input.slice(0, mid).toLowerCase() === input.slice(mid + 1).toLowerCase()) {
      return input.slice(0, mid).trim();
    }
  }
  return input;
}

function stripDanglingLabels(input: string): string {
  let current = input.trim();
  for (let i = 0; i < 4; i += 1) {
    const next = current.replace(DANGLING_LABEL_RE, '').trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

function stripOrphanVariationSelectors(input: string): string {
  return input
    .replace(/(^|[\s\x20-\x7E\u00b7\u2022\u2013\u2014\u2026])\uFE0F+/g, '$1')
    .replace(/\uFE0F{2,}/g, '\uFE0F');
}

function findLastUnclosedIndex(input: string, openChar: string, closeChar: string): number {
  const stack: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] === openChar) {
      stack.push(i);
    } else if (input[i] === closeChar && stack.length > 0) {
      stack.pop();
    }
  }
  return stack.length > 0 ? stack[stack.length - 1] : -1;
}

function hasUnclosedEnclosure(input: string): boolean {
  return findLastUnclosedIndex(input, '(', ')') >= 0 || findLastUnclosedIndex(input, '[', ']') >= 0;
}

function stripUnclosedEnclosures(input: string): string {
  let current = input;
  for (let i = 0; i < 4; i += 1) {
    const openParen = findLastUnclosedIndex(current, '(', ')');
    const openBracket = findLastUnclosedIndex(current, '[', ']');
    const idx = Math.max(openParen, openBracket);
    if (idx < 0) break;
    const before = current.slice(0, idx).trimEnd();
    if (before.length > 0) {
      current = before;
    } else {
      current = `${current.slice(0, idx)}${current.slice(idx + 1)}`.trim();
    }
  }
  return current;
}

function stripDanglingSuffixes(input: string): string {
  let current = input.trimEnd();
  for (let i = 0; i < 8; i += 1) {
    let next = stripUnclosedEnclosures(current);
    next = next.replace(DANGLING_PHRASE_RE, '').trimEnd();
    next = next.replace(DANGLING_CONNECTOR_RE, '').trimEnd();
    next = next.replace(/[,:;\-–—(\[{\u00b7"“'‘]+$/, '').trimEnd();
    if (next === current) break;
    current = next;
  }
  return current;
}

const ORPHAN_AFTER_SENTENCE_RE = /^(.{24,}?[.!?])\s+([^\s.!?][^.!?\n]{0,17})$/;
const LIST_OR_INITIAL_END_RE = /(?:\b[A-Z]|\b\d{1,2})\.$/;

function finalizeTrimmedTruncatedTail(cleaned: string, fallback: string): string {
  const trimmed = cleaned.trimEnd();
  if (!trimmed) return fallback;

  if (/[.!?]$/.test(trimmed) && !LIST_OR_INITIAL_END_RE.test(trimmed)) {
    return trimmed;
  }

  const orphanMatch = trimmed.match(ORPHAN_AFTER_SENTENCE_RE);
  if (orphanMatch && !LIST_OR_INITIAL_END_RE.test(orphanMatch[1])) {
    return orphanMatch[1];
  }

  const withoutDot = trimmed.replace(/\.+$/, '').trimEnd();
  return withoutDot ? `${withoutDot}\u2026` : fallback;
}

function cleanTruncatedTail(input: string): string {
  let text = input.trim();
  const hadDoubleEllipsis = /(?:\u2026|\.{3})\s*\S{1,4}(?:\u2026|\.{3})\s*$/.test(text);
  if (hadDoubleEllipsis) {
    text = text.replace(/(?:\u2026|\.{3})\s*\S{1,4}(?:\u2026|\.{3})\s*$/, '\u2026');
  }

  const spacedMatch = text.match(/^(.*?\S)\s+(\u2026|\.{3})$/);
  if (spacedMatch) {
    return finalizeTrimmedTruncatedTail(stripDanglingSuffixes(spacedMatch[1]), text);
  }

  const match = text.match(/^(.*\s)(\S+)(\u2026|\.{3})$/);
  if (!match) return text;

  const [, prefix, lastToken, ellipsis] = match;
  const looksCut =
    hadDoubleEllipsis ||
    text.length >= 80 ||
    hasUnclosedEnclosure(text) ||
    lastToken.length <= 3 ||
    (ellipsis === '\u2026' && !COMPLETE_SHORT_ELLIPSIS_WORDS.has(lastToken.toLowerCase())) ||
    (ellipsis === '...' && /^[A-Z][a-z]{1,4}$/.test(lastToken)) ||
    /-[a-z]{1,3}$/i.test(lastToken);

  if (!looksCut || !prefix.trim()) return text;

  return finalizeTrimmedTruncatedTail(stripDanglingSuffixes(prefix), text);
}

function cleanBaseSummaryText(raw: string): string {
  let text = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r\n/g, '\n');

  text = stripBilingualTurkishDuplicate(text);
  text = text.replace(/\s+/g, ' ').trim();
  text = stripOrphanVariationSelectors(text);
  text = dedupeDoubledText(text);
  text = text.replace(/^\*+\s*/, '');
  text = text.replace(/(\u{1F6A8}|\u{1F525}|\u{26A1}|\u{1FA82}|\u{1F4E2})(?:\s*\1)+/gu, '$1');
  text = text.replace(/([A-Za-z0-9])#([A-Za-z])/g, '$1 #$2');
  text = text.replace(/\s+[\u2013\u2014-]\s*Link(?=\s+[A-Z0-9])/g, '.');
  text = text.replace(/\s+[\u2013\u2014-]\s*Link\s*$/i, '');
  text = text.replace(/\s+News\s*\|\s*Markets(?:\s*\|\s*YouTube)?\s*$/i, '');
  text = text.replace(/\s*(?:\u{1F4F0}\s*)?@[A-Za-z0-9_]{3,}\s*$/u, '');
  text = text.replace(
    /\b((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+)\/\?(?:ref|ref_|invite|inviteCode|referral)=[^\s]+/gi,
    '$1',
  );
  text = text.replace(/\s+:/g, ':');
  text = stripDanglingLabels(text);
  text = cleanTruncatedTail(text);
  text = stripOrphanVariationSelectors(text);
  return text;
}

const INLINE_BULLET_PATTERNS = [
  /\s*\u2796\s*/,
  /\s*\u2022\s*/,
  /\s*\u{1F7E2}\s*/u,
  /\s*\u2615\uFE0F?\s*/,
  /\s+\u00b7\s+/,
];

function splitInlineBullets(text: string): { lead: string; bullets: string[] } | null {
  for (const pattern of INLINE_BULLET_PATTERNS) {
    const globalRe = new RegExp(pattern.source, `${pattern.flags.includes('u') ? 'u' : ''}g`);
    const matches = text.match(globalRe);
    if (!matches || matches.length < 2) continue;

    const parts = text.split(pattern);
    const lead = stripOrphanVariationSelectors(stripDanglingLabels(parts[0] ?? ''));
    const seen = new Set<string>();
    const bullets: string[] = [];

    for (const rawPart of parts.slice(1)) {
      let item = stripOrphanVariationSelectors(
        rawPart.replace(/^[\uFE0F\u20E3\u2705\s]+/, '').trim(),
      );
      item = stripDanglingLabels(item);
      item = cleanTruncatedTail(item);
      item = item.replace(/\s*\u2705\uFE0F?\s*done[.!]?\s*$/i, '').trim();
      item = stripOrphanVariationSelectors(item).replace(/\s*[:;]+$/, '').trim();
      if (!item || /^done[.!]?$/i.test(item)) continue;
      if (/^[\u2026.!?:\-–—\s]+$/.test(item)) continue;
      if (!/\s/.test(item) && /\u2026$/.test(item)) continue;
      const donePrefix = item.match(/^done\b[\s:.-]+(.+)$/i);
      if (donePrefix) {
        item = donePrefix[1].trim();
      }
      if (!item) continue;
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      bullets.push(item);
      if (bullets.length >= MAX_DISPLAY_BULLETS) break;
    }

    if (bullets.length >= 2) {
      return { lead, bullets };
    }
  }
  return null;
}

function stripRedundantProjectPrefix(lead: string, project?: string): string {
  if (!project) return lead;
  const cleanTitle = formatProjectTitle(project);
  const prefix = `${cleanTitle}: `;
  if (lead.toLowerCase().startsWith(prefix.toLowerCase()) && lead.length - prefix.length >= 8) {
    const rest = lead.slice(prefix.length).trim();
    return rest ? `${rest[0].toUpperCase()}${rest.slice(1)}` : lead;
  }
  return lead;
}

export function formatFeedSummary(summary: string, project?: string): FormattedSummary {
  const cleaned = cleanBaseSummaryText(summary);
  if (!cleaned) return { lead: '', bullets: [], text: '' };

  const structured = splitInlineBullets(cleaned);
  if (structured) {
    const lead = stripRedundantProjectPrefix(structured.lead, project);
    const text = [lead, ...structured.bullets].filter(Boolean).join(' · ');
    return { lead, bullets: structured.bullets, text };
  }

  const lead = stripRedundantProjectPrefix(cleaned, project);
  return { lead, bullets: [], text: lead };
}

const SOCIAL_SOURCE_PLATFORMS = new Set(['telegram', 'x']);

const PLATFORM_SUMMARY_ORDER = ['telegram', 'x', 'sheet', 'feed', 'surf'] as const;

const PLATFORM_SUMMARY_LABEL: Record<string, string> = {
  telegram: 'TG',
  x: 'X',
  sheet: 'Sheets',
  feed: 'Feeds',
  surf: 'Surf',
};

export function formatSourceHandle(platform: string, handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) return '';
  if (SOCIAL_SOURCE_PLATFORMS.has(platform.trim().toLowerCase())) {
    const clean = trimmed.replace(/^@+/, '');
    return clean ? `@${clean}` : '';
  }
  return trimmed;
}

export function formatSourcesSummary(sources: Pick<SourceHealth, 'platform' | 'status'>[]): string {
  const counts = new Map<string, number>();
  let okCount = 0;
  let degradedCount = 0;
  let downCount = 0;

  for (const src of sources) {
    const key = src.platform.trim().toLowerCase() || 'other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (src.status === 'ok') okCount += 1;
    else if (src.status === 'degraded') degradedCount += 1;
    else if (src.status === 'down') downCount += 1;
  }

  const parts: string[] = [];
  const emitted = new Set<string>();
  for (const platform of PLATFORM_SUMMARY_ORDER) {
    const count = counts.get(platform);
    if (!count) continue;
    parts.push(`${PLATFORM_SUMMARY_LABEL[platform]} ${count}`);
    emitted.add(platform);
  }
  const extraPlatforms = [...counts.keys()].filter(p => !emitted.has(p)).sort();
  for (const platform of extraPlatforms) {
    const count = counts.get(platform)!;
    const label = platform[0].toUpperCase() + platform.slice(1);
    parts.push(`${label} ${count}`);
  }

  const platformSummary = parts.length > 0 ? parts.join(' · ') : '0 sources';
  return `${platformSummary} — ${okCount} ok · ${degradedCount} degraded · ${downCount} down`;
}

/* ---- Rich drop metadata: reward, deadline, cost, TVL, funding, steps, timeline, radar link ---- */

const META_CONTROL_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const META_PLACEHOLDER_RE = /^[\s\-–—·•\u2026]+$/;
const STEP_ENUMERATOR_RE = /^\s*(?:(?:step|#)\s*)?\d{1,3}\s*[.):\-–—]\s*|^\s*step\s+\d{1,3}\s*[\-–—:]\s*/i;
const ISO_DEADLINE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|([+-])(\d{2}):?(\d{2}))?)?$/;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * Single-line display text for an untrusted metadata value. Returns null for
 * blank, control-only, or placeholder-only input (an em dash alone is a placeholder).
 */
export function cleanMetaText(raw: string | null | undefined, max = 64): string | null {
  if (typeof raw !== 'string') return null;
  // Fold line breaks first so stripped control characters never glue two words together.
  const cleaned = raw.replace(/\s+/g, ' ').replace(META_CONTROL_RE, '').trim();
  if (!cleaned || META_PLACEHOLDER_RE.test(cleaned)) return null;
  if (cleaned.length <= max) return cleaned;
  const window = cleaned.slice(0, max);
  const lastSpace = window.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(max * 0.6) ? window.slice(0, lastSpace) : window;
  return `${cut.trimEnd()}\u2026`;
}

export type FeedMetaId = 'reward' | 'deadline' | 'cost' | 'tvl' | 'funding';

export interface FeedMetaPill {
  id: FeedMetaId;
  label: string;
  value: string;
}

function usdCompact(value: number | null | undefined): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? formatRaiseShort(value) : null;
}

/** Structured pills for the offer facts a drop carries. Missing facts are omitted, never guessed. */
export function buildFeedMeta(
  item: Pick<FeedItem, 'rewardPool' | 'deadline' | 'cost' | 'tvlUsd' | 'funding'>,
  maxTextLength = 48,
): FeedMetaPill[] {
  const pill = (id: FeedMetaId, label: string, raw: string | null | undefined): FeedMetaPill[] => {
    const value = cleanMetaText(raw, maxTextLength);
    return value ? [{ id, label, value }] : [];
  };
  const tvl = usdCompact(item.tvlUsd);

  return [
    ...pill('reward', 'Reward pool', item.rewardPool),
    ...pill('deadline', 'Deadline', item.deadline),
    ...pill('cost', 'Cost', item.cost),
    ...(tvl ? [{ id: 'tvl' as const, label: 'TVL', value: tvl }] : []),
    ...pill('funding', 'Funding', item.funding),
  ];
}

export type CardMetaId = 'tvl' | 'apy' | 'deadline' | 'reward';

export interface CardMetaPill {
  id: CardMetaId;
  label: string;
  value: string;
}

/** Same idea as `buildFeedMeta`, for the extra facts a curated card can carry. */
export function buildCardMeta(card: Pick<Card, 'tvlUsd' | 'apy' | 'deadline' | 'rewardPool'>): CardMetaPill[] {
  const pill = (id: CardMetaId, label: string, raw: string | null | undefined): CardMetaPill[] => {
    const value = cleanMetaText(raw, 48);
    return value ? [{ id, label, value }] : [];
  };
  const tvl = usdCompact(card.tvlUsd);

  return [
    ...(tvl ? [{ id: 'tvl' as const, label: 'TVL', value: tvl }] : []),
    ...pill('apy', 'APY', card.apy),
    ...pill('deadline', 'Deadline', card.deadline),
    ...pill('reward', 'Reward pool', card.rewardPool),
  ];
}

export type DeadlineState = 'past' | 'soon' | 'upcoming' | 'unknown';

export interface DeadlineInfo {
  /** Normalized deadline text (the date part for ISO input). */
  text: string;
  state: DeadlineState;
  /** Human countdown such as "in 3d" or "7d ago"; null when the deadline is not an ISO date. */
  countdown: string | null;
}

/**
 * Describes a deadline string. ISO dates get a countdown (a date-only value
 * means the end of that day). Other text is shown as written; it gets a
 * countdown only when the feed resolved it to a moment (`endsAt`).
 */
export function describeDeadline(
  raw: string | null | undefined,
  now = Date.now(),
  endsAt?: number | null,
): DeadlineInfo {
  const text = cleanMetaText(raw, 40);
  if (!text) return { text: '', state: 'unknown', countdown: null };
  if (typeof endsAt === 'number' && Number.isFinite(endsAt) && !ISO_DEADLINE_RE.test(text)) {
    return { text, ...countdownTo(endsAt, now) };
  }

  const match = text.match(ISO_DEADLINE_RE);
  if (!match) return { text, state: 'unknown', countdown: null };

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateOnly = match[4] === undefined;
  const hour = dateOnly ? 23 : Number(match[4]);
  const minute = dateOnly ? 59 : Number(match[5]);
  const second = dateOnly ? 59 : match[6] === undefined ? 0 : Number(match[6]);
  const ms = dateOnly ? 999 : 0;

  if (!dateOnly && (hour > 23 || minute > 59 || second > 59)) {
    return { text, state: 'unknown', countdown: null };
  }

  const baseMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const check = new Date(baseMs);
  // Reject rolled-over calendar dates such as 2026-02-30.
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return { text, state: 'unknown', countdown: null };
  }

  let offsetMs = 0;
  if (!dateOnly && match[8]) {
    const offHour = Number(match[9]);
    const offMin = Number(match[10]);
    if (offHour > 23 || offMin > 59) return { text, state: 'unknown', countdown: null };
    const sign = match[8] === '+' ? 1 : -1;
    // Offset is local minus UTC, so subtract it to recover the UTC instant.
    offsetMs = sign * (offHour * 60 + offMin) * 60_000;
  }
  const deadlineMs = baseMs - offsetMs;

  const label = `${match[1]}-${match[2]}-${match[3]}`;
  if (dateOnly) {
    const days = Math.floor(Date.UTC(year, month - 1, day) / DAY_MS) - Math.floor(now / DAY_MS);
    if (days < 0) return { text: label, state: 'past', countdown: `${-days}d ago` };
    if (days === 0) return { text: label, state: 'soon', countdown: 'today' };
    if (days === 1) return { text: label, state: 'soon', countdown: 'tomorrow' };
    if (days < 60) return { text: label, state: 'upcoming', countdown: `in ${days}d` };
    return { text: label, state: 'upcoming', countdown: `in ~${Math.round(days / 30)} mo` };
  }

  return { text: label, ...countdownTo(deadlineMs, now) };
}

function countdownTo(endsAt: number, now: number): Pick<DeadlineInfo, 'state' | 'countdown'> {
  const hours = (endsAt - now) / HOUR_MS;
  if (hours < 0) {
    const late = Math.ceil(-hours);
    return { state: 'past', countdown: late < 24 ? `${late}h ago` : `${Math.ceil(late / 24)}d ago` };
  }
  if (hours < 1) return { state: 'soon', countdown: 'in <1h' };
  if (hours < 24) return { state: 'soon', countdown: `in ${Math.ceil(hours)}h` };
  const days = hours / 24;
  if (days < 2) return { state: 'soon', countdown: 'tomorrow' };
  if (days < 60) return { state: 'upcoming', countdown: `in ${Math.ceil(days)}d` };
  return { state: 'upcoming', countdown: `in ~${Math.round(days / 30)} mo` };
}

/** Cleaned, de-duplicated task steps in source order. Enumerators and control characters are removed. */
export function cleanFeedSteps(steps: readonly string[] | null | undefined, max = 160): string[] {
  if (!steps) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of steps) {
    if (typeof raw !== 'string') continue;
    const cleaned = cleanMetaText(raw.replace(STEP_ENUMERATOR_RE, ''), max);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function normalizeStepKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Keeps summary bullets that do not repeat one of the structured task steps. */
export function filterUncoveredSummaryBullets(
  bullets: readonly string[],
  steps: readonly string[],
): string[] {
  if (steps.length === 0) return [...bullets];
  const covered = new Set(cleanFeedSteps(steps).map(normalizeStepKey).filter(Boolean));
  return bullets.filter(bullet => {
    const key = normalizeStepKey(bullet);
    return !key || !covered.has(key);
  });
}

export interface FeedTimelineEntry {
  id: string;
  platform: string;
  label: string;
  /** Safe https post URL, or null when the source carries none. */
  url: string | null;
  /** Unix timestamp in ms; 0 when the source has no usable timestamp. */
  postedAt: number;
}

/** Every source post of a drop, newest first. Entries without a timestamp sink to the end. */
export function buildFeedTimeline(item: Pick<FeedItem, 'sources'>): FeedTimelineEntry[] {
  const entries = dedupeFeedSources(item.sources).map((src, index) => ({
    id: `${src.platform}:${index}`,
    platform: src.platform,
    label: formatSourceHandle(src.platform, src.handle) || src.platform,
    url: normalizeExternalUrl(src.postUrl),
    postedAt: Number.isFinite(src.postedAt) && src.postedAt > 0 ? src.postedAt : 0,
  }));
  return entries.sort((a, b) => {
    if (a.postedAt === 0) return b.postedAt === 0 ? 0 : 1;
    if (b.postedAt === 0) return -1;
    return b.postedAt - a.postedAt;
  });
}

/** Curated cards keyed by their upstream id, for O(1) radar cross-links from drops. */
export function indexRadarCards<T extends Pick<Card, 'id'>>(cards: readonly T[]): Map<string, T> {
  const index = new Map<string, T>();
  for (const card of cards) {
    const id = typeof card.id === 'string' ? card.id.trim() : '';
    if (id) index.set(id, card);
  }
  return index;
}

/** Non-empty, non-duplicate tag values (chains, task types) in first-seen order. */
export function dedupeStrings(values: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** Shortens a link label so a trailing ellipsis never sits on a dangling separator. */
export function cleanLinkLabel(label: string): string {
  return label.replace(/[-/_]+(?=\u2026$)/, '').replace(/[-_]+$/, '\u2026');
}

export type TgeDateState = DeadlineState | 'unknown';

export interface TgeDateInfo {
  /** Short label such as "Nov 30"; the year is added when it differs from the current one. */
  dateLabel: string;
  state: TgeDateState;
  /** Countdown for a dated event ("in 3d"), or null. */
  countdown: string | null;
  /** UTC ms used to order a timeline; undated events sort last. */
  sortKey: number;
}

/**
 * Interprets a TGE date cell. Only ISO dates are parsed; "TBA" and free text
 * are shown as written instead of being guessed into a date.
 */
export function describeTgeDate(dateText: string, now = Date.now()): TgeDateInfo {
  const deadline = describeDeadline(dateText, now);
  const isTba = deadline.text.toUpperCase() === 'TBA';
  if (!deadline.countdown) {
    return {
      dateLabel: !deadline.text || isTba ? 'Date TBA' : deadline.text,
      state: 'unknown',
      countdown: null,
      sortKey: Number.MAX_SAFE_INTEGER,
    };
  }

  const date = new Date(`${deadline.text}T00:00:00Z`);
  const sameYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return {
    dateLabel: date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
      timeZone: 'UTC',
    }),
    state: deadline.state,
    countdown: deadline.countdown,
    sortKey: date.getTime(),
  };
}

/** The curated card a drop points at via `radarId`, or null. Names are never used as a fallback. */
export function matchRadarCard<T extends Pick<Card, 'id'>>(
  item: Pick<FeedItem, 'radarId'>,
  index: ReadonlyMap<string, T>,
): T | null {
  const radarId = typeof item.radarId === 'string' ? item.radarId.trim() : '';
  return radarId ? (index.get(radarId) ?? null) : null;
}

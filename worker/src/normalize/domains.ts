import { URL_SHORTENERS } from '../safety/shorteners';

/** Social / messaging platforms — never a project's canonical domain. */
export const SOCIAL_PLATFORM_DOMAINS = new Set<string>([
  't.me',
  'telegram.me',
  'x.com',
  'twitter.com',
  'youtube.com',
  'youtu.be',
  'discord.gg',
  'discord.com',
  'instagram.com',
  'tiktok.com',
  'reddit.com',
  'facebook.com',
  'linkedin.com',
  'twitch.tv',
  'farcaster.xyz',
  'warpcast.com',
  'bsky.app',
]);

/**
 * Shared PaaS / static hosting domains where each subdomain is an independent
 * untrusted tenant. Included in PLATFORM_DOMAINS so they can never be trusted
 * as a project's canonical identity, while safety checks still run lookalike
 * detection against their tenant hostnames (e.g. `arbitrum.attacker.pages.dev`).
 */
export const SHARED_HOSTING_DOMAINS = new Set<string>([
  'vercel.app',
  'netlify.app',
  'github.io',
  'pages.dev',
  'workers.dev',
  'web.app',
  'firebaseapp.com',
  'onrender.com',
  'fly.dev',
  'railway.app',
  'herokuapp.com',
]);

/** General hosting, forms, link-in-bio, event, and mobile deep-link wrappers. */
export const CONTENT_HOST_DOMAINS = new Set<string>([
  'medium.com',
  'substack.com',
  'mirror.xyz',
  'paragraph.xyz',
  'notion.site',
  'notion.so',
  'docs.google.com',
  'drive.google.com',
  'google.com',
  'forms.gle',
  'typeform.com',
  'tally.so',
  'airtable.com',
  'linktr.ee',
  'bio.link',
  'beacons.ai',
  'github.com',
  'gitlab.com',
  'gitbook.io',
  'hackmd.io',
  'arxiv.org',
  'play.google.com',
  'apps.apple.com',
  'apple.com',
  'onelink.me',
  'luma.com',
  'lu.ma',
  'tokopedia.com',
  'bitget.cloud',
  'thedefinvestor.com',
  ...SHARED_HOSTING_DOMAINS,
]);

/** Quest / bounty / allowlist / claim platforms shared across many projects. */
export const QUEST_AGGREGATOR_DOMAINS = new Set<string>([
  'galxe.com',
  'app.galxe.com',
  'zealy.io',
  'layer3.xyz',
  'intract.io',
  'questn.com',
  'guild.xyz',
  'taskon.xyz',
  'soquest.xyz',
  'tideprotocol.xyz',
  'debank.com',
  'superboard.xyz',
  'alphabot.app',
  'premint.xyz',
  'heymint.xyz',
  'tokenops.xyz',
  'moongate.com',
  // Whitelist/giveaway forms: filling the form is the claim action
  // (audited 2026-11-30 — HOKI-style "Submit MEXC UID" posts were rejected).
  'forms.gle',
  'typeform.com',
  'tally.so',
]);

/** News outlets, wire services, newsletters, and regulatory portals. */
export const NEWS_MEDIA_DOMAINS = new Set<string>([
  'coindesk.com',
  'cointelegraph.com',
  'ct.com',
  'theblock.co',
  'decrypt.co',
  'dlnews.com',
  'blockworks.co',
  'chaincatcher.com',
  'watcherguru.com',
  'fortune.com',
  'bloomberg.com',
  'reuters.com',
  'ft.com',
  'wsj.com',
  'cnbc.com',
  'techcrunch.com',
  'theverge.com',
  'wired.com',
  'forbes.com',
  'businessinsider.com',
  'nytimes.com',
  'bbc.com',
  'bbc.co.uk',
  'cnn.com',
  'axios.com',
  'naver.com',
  'heraldcorp.com',
  'panewslab.com',
  'odaily.news',
  'wu-blockchain.com',
  'wublockchain.com',
  'coingape.com',
  'beincrypto.com',
  'cryptoslate.com',
  'bitcoinmagazine.com',
  'thedefiant.io',
  'unchainedcrypto.com',
  'protos.com',
  'cryptobriefing.com',
  'u.today',
  'ambcrypto.com',
  'newsbtc.com',
  'dailyhodl.com',
  'finbold.com',
  'benzinga.com',
  'marketwatch.com',
  'nasdaq.com',
  'yahoo.com',
  'globenewswire.com',
  'sec.gov',
  'cftc.gov',
  'gov.uk',
  'europa.eu',
  'chungdailynote.com',
  'ranked.plus',
]);

/** Shared NFT marketplaces, launchpads, price trackers, and block explorers. */
export const TRACKER_MARKETPLACE_DOMAINS = new Set<string>([
  'opensea.io',
  'magiceden.io',
  'magiceden.us',
  'blur.io',
  'tensor.trade',
  'rarible.com',
  'foundation.app',
  'zora.co',
  'satsea.xyz',
  'pump.fun',
  'dropstab.com',
  'cryptorank.io',
  'airdroptracker.io',
  'airdrops.io',
  'airdropalert.com',
  'coinmarketcap.com',
  'coingecko.com',
  'defillama.com',
  'dexscreener.com',
  'dextools.io',
  'dune.com',
  'arkhamintelligence.com',
  'nansen.ai',
  'whale-alert.io',
  'etherscan.io',
  'basescan.org',
  'arbiscan.io',
  'polygonscan.com',
  'bscscan.com',
  'solscan.io',
  'suiscan.xyz',
  'tonviewer.com',
  'snowtrace.io',
  'glassnode.com',
  'messari.io',
  'tokenterminal.com',
  // Major centralized exchanges
  'binance.com',
  'coinbase.com',
  'bybit.com',
  'okx.com',
  'kucoin.com',
  'bitget.com',
  'gate.io',
  'kraken.com',
  'mexc.com',
  'htx.com',
  'upbit.com',
  'bingx.com',
]);

/**
 * Union of every shared non-project host. Exported as PLATFORM_DOMAINS for
 * backward compatibility across parse, safety, and snapshot callers.
 */
export const PLATFORM_DOMAINS = new Set<string>([
  ...SOCIAL_PLATFORM_DOMAINS,
  ...CONTENT_HOST_DOMAINS,
  ...QUEST_AGGREGATOR_DOMAINS,
  ...NEWS_MEDIA_DOMAINS,
  ...TRACKER_MARKETPLACE_DOMAINS,
]);

/**
 * Curated aggregator hosts that serve third-party protocol campaigns (e.g.
 * Pendle Points markets, Merkl incentives). Kept OUT of PLATFORM_DOMAINS so
 * Pendle/Merkl themselves remain real protocols while third-party campaign
 * cards sourced from them don't collapse into one project or hijack domains.
 */
export const CURATED_AGGREGATOR_DOMAINS = new Set<string>([
  'pendle.finance',
  'merkl.xyz',
]);

const CURATED_AGGREGATOR_SELF_NAMES: Record<string, ReadonlySet<string>> = {
  'pendle.finance': new Set(['pendle', 'pendlefinance']),
  'merkl.xyz': new Set(['merkl', 'merklxyz']),
};

/** Hosts that enforce HTTPS globally (upgrading Telegram's http:// auto-links is safe). */
export const ALWAYS_HTTPS_DOMAINS = PLATFORM_DOMAINS;

/** Well-known public DNS resolver IPs that Telegram auto-links in setup guides (silently stripped). */
export const BENIGN_DNS_IPS = new Set<string>([
  '1.1.1.1',
  '1.0.0.1',
  '8.8.8.8',
  '8.8.4.4',
  '9.9.9.9',
]);

/** App-wrapper domains whose first subdomain label identifies the project (e.g. topnod.onelink.me). */
const SUBDOMAIN_PROJECT_WRAPPERS = new Set<string>(['onelink.me', 'gitbook.io']);

/** Dedicated outbound redirect-wrapper hosts that are never a project's own destination. */
const REDIRECT_WRAPPER_HOSTS = new Set<string>([
  'knto.cc',
  'l.facebook.com',
  'lm.facebook.com',
  'l.instagram.com',
  'out.reddit.com',
  'link.zhihu.com',
  't.umblr.com',
]);

interface RedirectWrapperRule {
  pathRe?: RegExp;
  params: readonly string[];
}

const KNOWN_REDIRECT_RULES: Record<string, RedirectWrapperRule> = {
  'knto.cc': { pathRe: /^\/(?:r|redirect|out|go)\/?$/i, params: ['url'] },
  'l.facebook.com': { pathRe: /^\/l\.php$/i, params: ['u'] },
  'lm.facebook.com': { pathRe: /^\/l\.php$/i, params: ['u'] },
  'l.instagram.com': { params: ['u'] },
  'out.reddit.com': { params: ['url'] },
  'link.zhihu.com': { params: ['target'] },
  't.umblr.com': { pathRe: /^\/redirect\/?$/i, params: ['z'] },
  'google.com': { pathRe: /^\/url\/?$/i, params: ['q', 'url'] },
  'youtube.com': { pathRe: /^\/redirect\/?$/i, params: ['q'] },
};

const STRICT_REDIRECT_PATH_RE = /^\/(?:r|redirect|redir|out|away|exit)\/?$/i;
const WRAPPER_TRACKING_PARAM_RE =
  /^(?:tag|ref|ref_.*|utm_.*|src|source|via|campaign|channel|from|aff(?:_id)?|affiliate|subid|medium|content|fbclid|gclid|igshid|si|mc_cid|mc_eid)$/i;
const MAX_REDIRECT_UNWRAP_DEPTH = 2;

export function isRedirectWrapperDomain(hostOrDomain: string): boolean {
  const host = normalizeDnsHost(hostOrDomain);
  if (!host) return false;
  if (REDIRECT_WRAPPER_HOSTS.has(host)) return true;
  const reg = registrableFromHost(host);
  return Boolean(reg && REDIRECT_WRAPPER_HOSTS.has(reg));
}

function extractRedirectTarget(u: URL): { matched: boolean; target: string | null } {
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const rule = KNOWN_REDIRECT_RULES[host];
  if (rule) {
    if (!rule.pathRe || rule.pathRe.test(u.pathname)) {
      for (const param of rule.params) {
        const raw = u.searchParams.get(param)?.trim();
        if (raw) return { matched: true, target: raw };
      }
      if (REDIRECT_WRAPPER_HOSTS.has(host)) {
        return { matched: true, target: null };
      }
    }
    return { matched: false, target: null };
  }

  if (STRICT_REDIRECT_PATH_RE.test(u.pathname) && u.searchParams.has('url')) {
    const raw = u.searchParams.get('url')?.trim() ?? '';
    if (!raw) return { matched: false, target: null };
    for (const key of u.searchParams.keys()) {
      if (key.toLowerCase() === 'url') continue;
      if (!WRAPPER_TRACKING_PARAM_RE.test(key)) return { matched: false, target: null };
    }
    if (/^(?:https?|javascript|data|vbscript):/i.test(raw)) {
      return { matched: true, target: raw };
    }
  }

  return { matched: false, target: null };
}

function unwrapRedirectUrl(initial: URL): URL | null {
  let current = initial;
  const seen = new Set<string>([current.toString()]);
  for (let depth = 0; depth < MAX_REDIRECT_UNWRAP_DEPTH; depth++) {
    const { matched, target } = extractRedirectTarget(current);
    if (!matched) return current;
    if (!target) return null;
    try {
      const next = new URL(decodeAmpEntities(target));
      if (next.protocol !== 'http:' && next.protocol !== 'https:') return null;
      if (next.username || next.password) return null;
      const serialized = next.toString();
      if (seen.has(serialized)) return null;
      seen.add(serialized);
      current = next;
    } catch {
      return null;
    }
  }
  const trailing = extractRedirectTarget(current);
  return trailing.matched ? null : current;
}

// Curated slice of the Public Suffix List covering multipart ccTLDs seen in feed URLs.
const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'com.au',
  'co.id',
  'com.br',
  'co.jp',
  'com.sg',
  'com.tr',
  'co.kr',
  'com.cn',
  'com.hk',
  'co.in',
  'com.mx',
  'co.nz',
  'com.ar',
  'co.za',
]);

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const RAW_EMOJI_RE = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;
// Percent-encoded UTF-8 sequences for 4-byte emoji (%F0%9F...) and common
// 3-byte symbol/dingbat/arrow emoji (%E2%9[0-9A-F]..., %E2%AC..., %EF%B8...).
const ENCODED_EMOJI_START_RE = /%(?:F0%9[0-9A-F]%[0-9A-F]{2}%[0-9A-F]{2}|E2%(?:8F|9[0-9A-F]|AC|AD)%[0-9A-F]{2}|EF%B8%[0-9A-F]{2})/i;
const ELLIPSIS_RE = /\u2026|%E2%80%A6/i;

// Bare domain with path or query string (e.g. `jrny.club/token-hub/claim`, `getclocked.com/?ref=HQAKP9`).
// Requires a known TLD plus a non-empty path/query so filenames like `config.json` or `index.html` never match.
const BARE_DOMAIN_PATH_RE =
  /(?<![:/@.\w-])(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(?:com|io|xyz|fun|app|gg|ai|org|net|co|me|site|wtf|voyage|cc|one|pro|network|finance|exchange|market|markets|systems|bot|live|club|fi|sh|so|to|id|dev|tech|world|games|game|quest|money|trade|art|digital|cloud|run|zone|space|land|link|click|page|win|top|bet|tv|fm|vc|is|ch|de|uk|fr|jp|kr|sg|au|ca|in|us|eu|info|biz|news|media|studio|labs|foundation|protocol|capital|ventures|dao|nft|crypto|eth)(?:\/[^\s<>"'`\]).,;!?][^\s<>"'`\]]*|\/?\?[^\s<>"'`\]).,;!?][^\s<>"'`\]]*)/gi;

const ACTIONABLE_PATH_RANK_RE =
  /\/(?:claim|mint|waitlist|whitelist|faucet|quest|quests|apply|campaign|checker|rewards|early-access)/;

const GLOBAL_STRIP_PARAMS_RE =
  /^(?:utm_.*|fbclid|gclid|igshid|si|mc_cid|mc_eid|ref|ref_.*|referral|referralcode|referral_code|refcode|ref_code|referrer|invite|invitecode|invite_code|inviter|aff_id|affiliate|via)$/i;
const X_SHARE_PARAMS_RE = /^(?:s|t|a|mx)$/i;
const REFERRAL_SHORT_CODE_RE = /^[A-Za-z0-9_-]{4,24}$/;
const REFERRAL_CODE_PATH_RE = /^\/(?:r|ref|invite)\/([A-Za-z0-9_-]{3,24})\/?$/i;
const JOIN_PATH_RE = /^\/join\/([A-Za-z0-9_-]{3,24})\/?$/i;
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

function matchesDomainSet(domain: string, set: ReadonlySet<string>): boolean {
  let d = domain.toLowerCase();
  if (set.has(d)) return true;
  let dot = d.indexOf('.');
  while (dot !== -1) {
    d = d.slice(dot + 1);
    if (set.has(d)) return true;
    dot = d.indexOf('.');
  }
  return false;
}

export function isRawIpHost(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (!clean) return false;
  const c0 = clean.charCodeAt(0);
  if (c0 === 91) return clean.endsWith(']');
  if (c0 >= 48 && c0 <= 57) return IPV4_RE.test(clean);
  return false;
}

function normalizeDnsHost(hostRaw: string): string | undefined {
  if (!hostRaw) return undefined;
  let host = hostRaw.trim().toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return undefined;
  }
  if (host.startsWith('www.')) host = host.slice(4);
  return host || undefined;
}

function registrableFromHost(hostRaw: string): string | undefined {
  const host = normalizeDnsHost(hostRaw);
  if (!host) return undefined;
  const lastDot = host.lastIndexOf('.');
  if (lastDot <= 0) return undefined;
  const c0 = host.charCodeAt(0);
  if (c0 === 91 && host.endsWith(']')) return host;
  if (c0 >= 48 && c0 <= 57 && IPV4_RE.test(host)) return host;
  const prevDot = host.lastIndexOf('.', lastDot - 1);
  if (prevDot === -1) return host;
  const lastTwo = host.slice(prevDot + 1);
  if (MULTI_PART_TLDS.has(lastTwo)) {
    const thirdDot = host.lastIndexOf('.', prevDot - 1);
    return thirdDot === -1 ? host : host.slice(thirdDot + 1);
  }
  return lastTwo;
}

export function getRegistrableDomain(rawUrl: string): string | undefined {
  // Fast path for standard ASCII http(s)://host[/|?|#] URLs (skips new URL() overhead).
  let start = -1;
  if (rawUrl.startsWith('https://') || rawUrl.startsWith('HTTPS://')) start = 8;
  else if (rawUrl.startsWith('http://') || rawUrl.startsWith('HTTP://')) start = 7;

  if (start !== -1) {
    const len = rawUrl.length;
    let end = start;
    let valid = true;
    let hasDot = false;
    let prevDot = true;
    let lastDotIdx = -1;
    while (end < len) {
      const cc = rawUrl.charCodeAt(end);
      if (cc === 47 || cc === 63 || cc === 35) break; // '/', '?', '#'
      if (cc === 46) {
        if (prevDot) {
          valid = false;
          break;
        }
        hasDot = true;
        prevDot = true;
        lastDotIdx = end;
      } else if (
        (cc >= 97 && cc <= 122) || // a-z
        (cc >= 65 && cc <= 90) || // A-Z
        (cc >= 48 && cc <= 57) || // 0-9
        cc === 45 // '-'
      ) {
        prevDot = false;
      } else {
        // ':', '@', non-ASCII, whitespace, etc. -> fall back to WHATWG new URL()
        valid = false;
        break;
      }
      end++;
    }
    if (valid && hasDot && !prevDot && lastDotIdx + 1 < end) {
      const tldFirst = rawUrl.charCodeAt(lastDotIdx + 1);
      const isAlphaTld = (tldFirst >= 97 && tldFirst <= 122) || (tldFirst >= 65 && tldFirst <= 90);
      if (isAlphaTld) {
        const host = rawUrl.slice(start, end);
        if (!host.includes('xn--') && !host.includes('XN--')) {
          return registrableFromHost(host);
        }
      }
    }
  }

  try {
    return registrableFromHost(new URL(rawUrl).hostname);
  } catch {
    return undefined;
  }
}

export function isPlatformDomain(domain: string): boolean {
  return matchesDomainSet(domain, PLATFORM_DOMAINS);
}

export function isSharedHostingDomain(domain: string): boolean {
  return matchesDomainSet(domain, SHARED_HOSTING_DOMAINS);
}

export function isNewsDomain(domain: string): boolean {
  return matchesDomainSet(domain, NEWS_MEDIA_DOMAINS);
}

export function isQuestDomain(domain: string): boolean {
  return matchesDomainSet(domain, QUEST_AGGREGATOR_DOMAINS);
}

export function isSocialDomain(domain: string): boolean {
  return matchesDomainSet(domain, SOCIAL_PLATFORM_DOMAINS);
}

export function isTrackerOrMarketplaceDomain(domain: string): boolean {
  return matchesDomainSet(domain, TRACKER_MARKETPLACE_DOMAINS);
}

export function isAlwaysHttpsDomain(domain?: string): boolean {
  if (!domain) return false;
  return matchesDomainSet(domain, ALWAYS_HTTPS_DOMAINS);
}

/**
 * Returns true when `domain` is a shared curated-aggregator host (`pendle.finance`
 * or `merkl.xyz`) on any card whose project name is NOT that aggregator itself.
 * Applies regardless of `card.source` so merged Surf/sheet cards inheriting
 * Pendle/Merkl task URLs can never poison `known_domains` or `surfIndex`.
 */
export function isCuratedAggregatorDomain(
  domain: string,
  card: { n: string; source?: string },
): boolean {
  const reg = registrableFromHost(domain);
  if (!reg || !CURATED_AGGREGATOR_DOMAINS.has(reg)) return false;
  const normName = card.n.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (CURATED_AGGREGATOR_SELF_NAMES[reg]?.has(normName)) return false;
  return true;
}

/**
 * Extracts a project hint from branded subdomains on deep-link wrappers
 * (e.g. `https://topnod.onelink.me/orvm/events` -> `"topnod"`).
 */
export function extractWrapperSubdomainHint(rawUrl: string): string | undefined {
  try {
    const host = normalizeDnsHost(new URL(rawUrl).hostname);
    if (!host) return undefined;
    const reg = registrableFromHost(host);
    if (!reg || !SUBDOMAIN_PROJECT_WRAPPERS.has(reg)) return undefined;
    if (host.length <= reg.length + 1 || !host.endsWith(`.${reg}`)) return undefined;
    const prefix = host.slice(0, host.length - reg.length - 1);
    if (!prefix || prefix.includes('.')) return undefined;
    if (/^(?:app|go|www|link|links|docs|m|web)$/.test(prefix)) return undefined;
    return prefix;
  } catch {
    return undefined;
  }
}

/**
 * Detects Telegram's server-side bare-domain auto-link behavior:
 * `<a href="http://rgbstone.com/">rgbstone.com</a>` or
 * `<a href="http://getclocked.com/?ref=HQAKP9">getclocked.com/?ref=HQAKP9</a>`.
 * Returns false if the author explicitly wrote `http://` in the anchor text
 * or used unrelated display text (`Claim now`) for an unknown plain-HTTP host.
 */
export function isBareDomainAutoLink(href: string, anchorText: string): boolean {
  if (!/^http:\/\//i.test(href)) return false;
  const text = anchorText.trim();
  if (!text) return false;
  if (/^http:\/\//i.test(text)) return false;

  const hrefNoScheme = href.replace(/^http:\/\//i, '').replace(/\/+$/, '').toLowerCase();
  const textClean = text
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .replace(/\u2026$/, '')
    .toLowerCase();
  if (textClean.length < 4 || !textClean.includes('.')) return false;

  const hrefNoWww = hrefNoScheme.replace(/^www\./, '');
  const textNoWww = textClean.replace(/^www\./, '');
  if (hrefNoScheme === textClean || hrefNoWww === textNoWww) return true;
  if (text.endsWith('\u2026') && (hrefNoScheme.startsWith(textClean) || hrefNoWww.startsWith(textNoWww))) {
    return true;
  }
  return false;
}

function decodeAmpEntities(input: string): string {
  let out = input;
  for (let i = 0; i < 2; i++) {
    const next = out.replace(/&amp;/gi, '&');
    if (next === out) break;
    out = next;
  }
  return out;
}

const NON_ASCII_URL_RE = /[^\u0000-\u007f]/;

function stripTrailingUrlNoise(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let cleaned = trimmed.includes('&') ? decodeAmpEntities(trimmed) : trimmed;

  // Strip raw trailing emoji and anything glued after an emoji BEFORE new URL(),
  // otherwise URL serialization percent-encodes raw emoji (`s=19🏂` -> `s=19%F0%9F%8F%82`).
  const hasNonAscii = NON_ASCII_URL_RE.test(cleaned);
  if (hasNonAscii) {
    const emojiMatch = cleaned.match(RAW_EMOJI_RE);
    if (emojiMatch && emojiMatch.index !== undefined) {
      cleaned = cleaned.slice(0, emojiMatch.index);
    }
  }
  if (cleaned.includes('%')) {
    const encodedEmojiMatch = cleaned.match(ENCODED_EMOJI_START_RE);
    if (encodedEmojiMatch && encodedEmojiMatch.index !== undefined) {
      cleaned = cleaned.slice(0, encodedEmojiMatch.index);
    }
  }
  if (!cleaned) return '';

  if (hasNonAscii) {
    cleaned = cleaned.replace(/[\uFE0E\uFE0F\u200B-\u200F]+$/g, '');
    if (!cleaned) return '';
  }
  const lastCode = cleaned.charCodeAt(cleaned.length - 1);
  // Only run trailing punctuation strip when last char isn't alphanumeric or '/'.
  if (
    !(
      (lastCode >= 97 && lastCode <= 122) ||
      (lastCode >= 65 && lastCode <= 90) ||
      (lastCode >= 48 && lastCode <= 57) ||
      lastCode === 47
    )
  ) {
    cleaned = cleaned.replace(/[),.;!?\]"'»]+$/, '');
  }
  return cleaned;
}

interface CleanedUrlParts {
  url: URL;
  href: string;
  host: string;
  reg: string;
  pathname: string;
  key: string;
}

/**
 * Fast path for already-clean lowercase `https://host[/safe-path]` URLs with no
 * query/hash/percent/entity/dot-segment/trailing-noise, avoiding WHATWG `new URL()`.
 */
function tryFastCleanHttpsUrl(cleaned: string): string | null {
  if (!cleaned.startsWith('https://')) return null;
  const len = cleaned.length;
  let hostEnd = 8;
  let hasDot = false;
  let prevDot = true;
  let lastDotIdx = -1;
  while (hostEnd < len) {
    const cc = cleaned.charCodeAt(hostEnd);
    if (cc === 47) break; // '/'
    if (cc === 46) {
      if (prevDot) return null;
      hasDot = true;
      prevDot = true;
      lastDotIdx = hostEnd;
    } else if (
      (cc >= 97 && cc <= 122) || // lowercase a-z only (uppercase falls back for host lowercasing)
      (cc >= 48 && cc <= 57) ||
      cc === 45
    ) {
      prevDot = false;
    } else {
      return null;
    }
    hostEnd++;
  }
  if (!hasDot || prevDot || lastDotIdx + 1 >= hostEnd) return null;
  const tldFirst = cleaned.charCodeAt(lastDotIdx + 1);
  if (tldFirst < 97 || tldFirst > 122) return null;
  if (cleaned.indexOf('xn--', 8) !== -1 && cleaned.indexOf('xn--', 8) < hostEnd) return null;

  if (hostEnd === len) {
    return `${cleaned}/`;
  }

  let lastSlash = hostEnd;
  for (let i = hostEnd + 1; i < len; i++) {
    const cc = cleaned.charCodeAt(i);
    if (cc === 47) {
      lastSlash = i;
    } else if (
      !(
        (cc >= 97 && cc <= 122) ||
        (cc >= 65 && cc <= 90) ||
        (cc >= 48 && cc <= 57) ||
        cc === 45 || // '-'
        cc === 95 || // '_'
        cc === 126 // '~'
      )
    ) {
      return null;
    }
  }

  // Defer long digit-prefixed trailing segments to full idGlue logic.
  const segLen = len - lastSlash - 1;
  if (segLen >= 9) {
    const segFirst = cleaned.charCodeAt(lastSlash + 1);
    if (segFirst >= 48 && segFirst <= 57) return null;
  }

  const pathLen = len - hostEnd;
  if (pathLen > 1 && cleaned.charCodeAt(len - 1) === 47) {
    let end = len - 1;
    while (end > hostEnd + 1 && cleaned.charCodeAt(end - 1) === 47) end--;
    return cleaned.slice(0, end);
  }
  return cleaned;
}

const TRAILING_ENCODED_PUNCT_RE = /(?:%(?:2C|2E|29|3B|3A|21|3F|22|27))+$/i;

function cleanUrlParts(raw: string): CleanedUrlParts | null {
  try {
    let cleaned = raw.trim();
    if (!cleaned) return null;
    if (cleaned.includes('&') && /&amp;/i.test(cleaned)) {
      cleaned = decodeAmpEntities(cleaned);
    }

    // Truncated Telegram preview URLs (`https://x.com/T%E2%80%A6lumayan`,
    // `https://discord.gg/acepyr...Musang:`) are broken links — reject them.
    if ((cleaned.includes('\u2026') || cleaned.includes('%')) && ELLIPSIS_RE.test(cleaned)) return null;

    cleaned = stripTrailingUrlNoise(cleaned);
    if (!cleaned) return null;

    // Strip only trailing percent-encoded punctuation, preserving valid %25, %20, %3D.
    if (cleaned.includes('%')) {
      cleaned = cleaned.replace(TRAILING_ENCODED_PUNCT_RE, '');
    }

    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;

    const u = unwrapRedirectUrl(parsed);
    if (!u) return null;

    // Trim glued prose after long numeric ID path segments (`.../status/<id>Update`),
    // operating strictly on pathname while skipping pure hex slugs and YYYYMMDD date slugs.
    const lastSlash = u.pathname.lastIndexOf('/');
    const lastSeg = lastSlash === -1 ? u.pathname : u.pathname.slice(lastSlash + 1);
    const isHexSlug = lastSeg.length >= 8 && /^[0-9a-f]+$/.test(lastSeg);
    const isDateSlug = /^20\d{6}[a-z]/.test(lastSeg);
    if (!isHexSlug && !isDateSlug) {
      const idGlue = lastSeg.match(/^(\d{8,})([A-Za-z][A-Za-z0-9]*)$/);
      if (idGlue) {
        u.pathname = u.pathname.slice(0, lastSlash + 1) + idGlue[1];
      }
    }

    const hostLower = u.hostname.toLowerCase();
    if (!hostLower || !hostLower.includes('.') || isRawIpHost(hostLower)) return null;

    const host = hostLower.startsWith('www.') ? hostLower.slice(4) : hostLower;
    const reg = registrableFromHost(host) ?? '';
    if (u.protocol === 'http:' && isAlwaysHttpsDomain(reg)) {
      u.protocol = 'https:';
    }

    if (u.search.length > 1) {
      const isX = reg === 'x.com' || reg === 'twitter.com';
      const isSubstack = reg === 'substack.com';
      const isTelegram = reg === 't.me' || reg === 'telegram.me';
      const isRoot = u.pathname === '/' || u.pathname === '';

      for (const key of [...u.searchParams.keys()]) {
        if (GLOBAL_STRIP_PARAMS_RE.test(key)) {
          u.searchParams.delete(key);
          continue;
        }
        if (isX && X_SHARE_PARAMS_RE.test(key)) {
          u.searchParams.delete(key);
          continue;
        }
        if (isSubstack && /^r$/i.test(key)) {
          u.searchParams.delete(key);
          continue;
        }
        if (isTelegram && /^boost$/i.test(key)) {
          u.searchParams.delete(key);
          continue;
        }
        // Root-path single-letter referral codes (e.g. `penguclash.io/?p=ggsk2i02`, `site.xyz/?r=abc123`).
        if (isRoot && /^(?:p|r)$/i.test(key)) {
          const val = u.searchParams.get(key) ?? '';
          if (REFERRAL_SHORT_CODE_RE.test(val)) {
            u.searchParams.delete(key);
          }
        }
      }
    }

    // Normalize non-root trailing slash so `/socialcamp/` and `/socialcamp` dedupe.
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.replace(/\/+$/, '');
    }
    if (u.hash === '#' || /^#update$/i.test(u.hash)) {
      u.hash = '';
    }

    const href = u.toString();
    const pathname = u.pathname;
    const normPath = pathname.length > 1 ? pathname : '/';
    const search = u.search.length > 1 ? u.searchParams.toString() : '';
    const key = `${host}${normPath}${search ? `?${search}` : ''}${u.hash}`;
    return { url: u, href, host, reg, pathname, key };
  } catch {
    return null;
  }
}

export function cleanUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fast = tryFastCleanHttpsUrl(trimmed);
  if (fast !== null) return fast;
  return cleanUrlParts(trimmed)?.href ?? null;
}

/**
 * Canonical deduplication key ignoring protocol (`http`/`https`), `www.` prefix,
 * and trailing slash differences.
 */
export function canonicalLinkKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '/';
    const search = u.searchParams.toString();
    return `${host}${path}${search ? `?${search}` : ''}${u.hash}`;
  } catch {
    return rawUrl.toLowerCase();
  }
}

/**
 * Extracts scheme-less bare domains with paths or query strings from text
 * (e.g. `jrny.club/token-hub/claim` -> `https://jrny.club/token-hub/claim`)
 * while skipping existing full URLs, ellipsis fragments, and filenames.
 */
export function extractBareDomainUrls(text: string): string[] {
  const withoutFullUrls = text.replace(/https?:\/\/[^\s<>"'`]+/gi, ' ');
  const matches = withoutFullUrls.match(BARE_DOMAIN_PATH_RE) ?? [];
  const out: string[] = [];
  for (const raw of matches) {
    if (raw.includes('...') || ELLIPSIS_RE.test(raw)) continue;
    const normalized = cleanUrl(`https://${raw}`);
    if (normalized) out.push(normalized);
  }
  return out;
}

/**
 * Extracts explicit raw-IP URLs (`http(s)://<ip>...`) excluding benign public
 * DNS resolver IPs (`1.1.1.1`, `8.8.8.8`, etc.). `cleanUrl` intentionally
 * rejects raw IPs so they never appear in displayed feed links, while this
 * helper preserves them for `evaluateSafety` risk flagging.
 */
export function extractSuspiciousRawIpUrls(text: string, htmlUrls: string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const textMatches = text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? [];

  for (const raw of [...htmlUrls, ...textMatches]) {
    const cleaned = stripTrailingUrlNoise(raw);
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const candidates: URL[] = [parsed];
      const unwrapped = unwrapRedirectUrl(parsed);
      if (unwrapped && unwrapped !== parsed) candidates.push(unwrapped);
      for (const u of candidates) {
        const host = u.hostname.toLowerCase();
        if (!isRawIpHost(host) || BENIGN_DNS_IPS.has(host)) continue;
        const serialized = u.toString();
        if (seen.has(serialized)) continue;
        seen.add(serialized);
        out.push(serialized);
      }
    } catch {
      // Ignore malformed URL
    }
  }

  return out;
}

export function extractUrls(text: string, htmlUrls: string[] = []): string[] {
  const byKey = new Map<string, string>();
  const bareMatches = text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? [];
  const bareDomainMatches = extractBareDomainUrls(text);

  for (const raw of [...htmlUrls, ...bareMatches, ...bareDomainMatches]) {
    const normalized = cleanUrl(raw);
    if (!normalized) continue;
    const key = canonicalLinkKey(normalized);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, normalized);
      continue;
    }
    // Prefer https over http, and non-www over www when collapsing twins.
    const prevHttps = prev.startsWith('https://');
    const nextHttps = normalized.startsWith('https://');
    if (nextHttps && !prevHttps) {
      byKey.set(key, normalized);
    } else if (nextHttps === prevHttps && prev.includes('://www.') && !normalized.includes('://www.')) {
      byKey.set(key, normalized);
    }
  }
  return [...byKey.values()];
}

const GENERIC_CHANNEL_STEMS = new Set([
  'airdrop',
  'airdrops',
  'alpha',
  'crypto',
  'drops',
  'drop',
  'news',
  'daily',
  'testnet',
  'chain',
  'defi',
  'token',
  'web3',
  'free',
  'coin',
  'info',
  'alert',
  'alerts',
  'hunt',
  'hunter',
  'claim',
  'quest',
  'mint',
  'early',
  'wallet',
]);

const COMPANION_BOT_SUFFIX_RE =
  /^(?:cc|io|ai|gg|tv|me|tg|hq|co|xyz|app|pro|net|org|com|fun|mod|admin|help|helper|support|info|news|chat|group|official|alert|alerts)?_?bot$/;

function isNoisyLinkParsed(
  u: URL,
  host: string,
  reg: string,
  sourceHandles?: ReadonlySet<string>,
  projectLabel?: string,
): boolean {
  const pathLower = u.pathname.toLowerCase();

  // Dedicated redirect-wrapper hosts without a resolvable target (e.g. bare `https://knto.cc/`).
  if (isRedirectWrapperDomain(host)) return true;

  // Telegram boost, private chat, addlist, and channel self-promo links.
  if (reg === 't.me' || reg === 'telegram.me') {
    if (u.searchParams.has('boost')) return true;
    const segs = u.pathname.split('/').filter(Boolean);
    if (segs.length === 0) return true;
    const first = segs[0].toLowerCase();
    if (first === 'c' || first === 'addlist' || first === 'share') return true;
    if (sourceHandles && sourceHandles.has(first)) return true;
    // Channel chat / companion bot links (e.g. `atoms_chat` for `atoms_research`,
    // `kntocc_bot` for `knto_alpha`), unless the stem matches the project's own label.
    if (sourceHandles) {
      for (const h of sourceHandles) {
        const stem = h.split('_')[0]?.toLowerCase() ?? '';
        if (stem.length < 4) continue;
        if (projectLabel && projectLabel.startsWith(stem)) continue;
        if (first.startsWith(`${stem}_`)) return true;
        if (
          !GENERIC_CHANNEL_STEMS.has(stem) &&
          first.endsWith('bot') &&
          first.startsWith(stem) &&
          COMPANION_BOT_SUFFIX_RE.test(first.slice(stem.length))
        ) {
          return true;
        }
      }
    }
    // Keep Telegram bot links (`*_bot`) when relevant; treat channel posts as noisy.
    if (!first.endsWith('bot')) return true;
  }

  // Linktree/YouTube self-promo for a source channel.
  if ((reg === 'linktr.ee' || reg === 'youtube.com') && sourceHandles) {
    const seg = u.pathname.split('/').filter(Boolean)[0]?.replace(/^@/, '').toLowerCase() ?? '';
    if (seg && sourceHandles.has(seg)) return true;
  }
  if (reg === 'linktr.ee') return true;

  // X cashtag search pages (`https://x.com/search?q=$ZXO`).
  if ((reg === 'x.com' || reg === 'twitter.com') && pathLower.startsWith('/search')) return true;

  // Cointelegraph footer nav links (`ct.com/category/markets`, `ct.com/`).
  if (host === 'ct.com' && (pathLower === '/' || pathLower.startsWith('/category'))) return true;

  return false;
}

export function isNoisyLink(rawUrl: string, sourceHandles?: ReadonlySet<string>): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const reg = registrableFromHost(host) ?? '';
    return isNoisyLinkParsed(u, host, reg, sourceHandles);
  } catch {
    return true;
  }
}

const AGGREGATOR_NON_PROJECT_SEGS = new Set([
  'latest',
  'speculative',
  'holders',
  'holder',
  'potential',
  'hot',
  'new',
  'featured',
  'exclusive',
  'upcoming',
  'ended',
  'defi',
  'nft',
  'faq',
  'about',
  'contact',
  'privacy',
  'terms',
  'blog',
  'blogs',
  'news',
  'submit',
  'category',
  'categories',
  'tag',
  'tags',
  'page',
  'wp-content',
  'wp-json',
  'visit',
  'search',
  'author',
  'feed',
  'go',
  'out',
  'calendar',
  'general',
  'browse',
]);

const GENERIC_IDENTITY_TOKENS = new Set([
  ...GENERIC_CHANNEL_STEMS,
  'app',
  'apps',
  'www',
  'api',
  'docs',
  'doc',
  'blog',
  'web',
  'portal',
  'dashboard',
  'swap',
  'bridge',
  'stake',
  'staking',
  'faucet',
  'rewards',
  'reward',
  'points',
  'point',
  'trade',
  'trading',
  'perp',
  'perps',
  'dex',
  'nft',
  'nfts',
  'dao',
  'pool',
  'farm',
  'vault',
  'vaults',
  'earn',
  'play',
  'game',
  'games',
  'beta',
  'dev',
  'test',
  'launch',
  'launchpad',
  'waitlist',
  'whitelist',
  'allowlist',
  'checker',
  'check',
  'verify',
  'auth',
  'login',
  'pay',
  'scan',
  'explorer',
  'stats',
  'help',
  'support',
  'status',
  'media',
  'link',
  'links',
  'pro',
  'hub',
  'lab',
  'labs',
  'studio',
  'network',
  'core',
  'open',
  'live',
  'node',
  'nodes',
  'platform',
  'cloud',
  'site',
  'page',
  'pages',
  'event',
  'events',
  'campaign',
  'campaigns',
  'social',
  'tokens',
  'finance',
  'protocol',
  'market',
  'markets',
  'home',
  'index',
  'overview',
  'account',
  'profile',
  'the',
  'this',
  'that',
  'new',
  'update',
  'official',
  'project',
  'web3project',
  'allocation',
  'season',
  'epoch',
  'pulse',
  'legal',
  'rules',
  'join',
  'invite',
  'ref',
  'pre',
  'genesis',
  'mainnet',
  'snapshot',
  'distribution',
  'winner',
  'winnerlist',
  'eligibility',
  'eligible',
  'intent',
  'follow',
  'photo',
  'en',
  'us',
  'html',
  'meet',
  'get',
  'use',
  'try',
  'buy',
  'run',
  'all',
  'for',
  'and',
  'with',
  'from',
  'here',
  'now',
  'today',
  'share',
  'details',
  'more',
  'collect',
  'collection',
  'mission',
  'agents',
  'agent',
  'fanpass',
  'handoff',
  'mine',
  'reserve',
  'sign',
  'signup',
  'prebook',
]);

const SLUG_EVENT_CUT_RE =
  /-(?:season|claim|claims|tge|snapshot|ends|starts|opens|is-open|distribution|airdrop|airdrops|listing|launch|mainnet|testnet|genesis|decentralized-exchange|points|rewards|update|checker)(?:-|$)/i;
const HANDLE_PREFIX_RE = /^(?:meet|the|get|use|try|join|play|official|hey|0x)(?=[a-z0-9]{4,})/;
const HANDLE_SUFFIX_RE =
  /(?:official|ofc|hq|xyz|app|io|fi|ai|gg|labs|lab|network|protocol|finance|trading|exchange|chain|crypto|nft|nfts|coin|token|pay|club|team|dao|dev|dex|world|global|sol|eth|btc|rh|onchain)$/;

export interface AggregatorListingInfo {
  reg: string;
  slug: string;
  groupKey: string;
}

/**
 * Extracts the project listing slug for shared airdrop directory URLs
 * (`airdrops.io/<slug>`, `airdropalert.com/airdrops/<slug>`, calendar events,
 * `dropstab.com/coins/<slug>`, `cryptorank.io/drophunting/<slug>`, etc.).
 */
export function extractAggregatorListing(u: URL, reg: string): AggregatorListingInfo | null {
  const segs = u.pathname.split('/').filter(Boolean);
  let rawSlug: string | null = null;

  if (reg === 'airdrops.io') {
    if (segs.length >= 1) rawSlug = segs[0];
  } else if (reg === 'airdropalert.com') {
    const cal = u.searchParams.get('aa_calendar_event')?.trim();
    if (cal) {
      rawSlug = cal;
    } else if (segs.length >= 2 && segs[0].toLowerCase() === 'airdrops') {
      rawSlug = segs[1];
    }
  } else if (reg === 'dropstab.com') {
    if (segs.length >= 2 && /^(?:coins|activities)$/i.test(segs[0])) {
      rawSlug = segs[1];
    }
  } else if (reg === 'cryptorank.io') {
    if (segs.length >= 2 && /^(?:drophunting|price)$/i.test(segs[0])) {
      rawSlug = segs[1];
    }
  } else if (reg === 'airdroptracker.io') {
    if (segs.length >= 2 && segs[0].toLowerCase() === 'airdrops') {
      rawSlug = segs[1];
    }
  }

  if (!rawSlug) return null;
  const slug = rawSlug.toLowerCase().replace(/[^a-z0-9_-]+/g, '').replace(/^[-_]+|[-_]+$/g, '');
  if (slug.length < 2 || AGGREGATOR_NON_PROJECT_SEGS.has(slug)) return null;

  const trimmed = slug.replace(SLUG_EVENT_CUT_RE, '\0').split('\0')[0] || slug;
  const groupKey = trimmed.replace(/[^a-z0-9]+/g, '') || slug.replace(/[^a-z0-9]+/g, '');
  if (groupKey.length < 2) return null;
  return { reg, slug, groupKey };
}

function addIdentityToken(out: Set<string>, raw: string): void {
  const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (norm.length >= 3 && !GENERIC_IDENTITY_TOKENS.has(norm)) {
    out.add(norm);
  }
}

function addPhraseIdentityTokens(out: Set<string>, phrase: string): void {
  const words = phrase.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const meaningful = words.filter(w => w.length >= 3 && !GENERIC_IDENTITY_TOKENS.has(w));
  for (const w of meaningful) out.add(w);
  if (meaningful.length >= 2 && meaningful.length <= 4) {
    addIdentityToken(out, meaningful.join(''));
  }
  const full = words.join('');
  if (full.length >= 4 && meaningful.length > 0) {
    addIdentityToken(out, full);
  }
}

function addHandleIdentityTokens(out: Set<string>, handle: string): void {
  const lower = handle.toLowerCase().replace(/^@/, '');
  if (!lower || lower === 'i' || lower === 'intent' || lower === 'search') return;
  for (const part of lower.split(/[_-]+/)) {
    addIdentityToken(out, part);
  }
  const compact = lower.replace(/[^a-z0-9]+/g, '');
  addIdentityToken(out, compact);
  const noPrefix = compact.replace(HANDLE_PREFIX_RE, '');
  if (noPrefix !== compact) addIdentityToken(out, noPrefix);
  let stem = compact;
  for (let i = 0; i < 2; i++) {
    const next = stem.replace(HANDLE_SUFFIX_RE, '');
    if (next === stem || next.length < 3) break;
    addIdentityToken(out, next);
    stem = next;
  }
}

export interface ProjectIdentityMatcher {
  tokens: Set<string>;
  tickerToken?: string;
}

export function buildProjectIdentity(opts: {
  projectDomain?: string;
  projectName?: string;
  ticker?: string;
  identityHints?: readonly string[];
  allowTicker?: boolean;
}): ProjectIdentityMatcher {
  const tokens = new Set<string>();
  if (opts.projectDomain) {
    const label = opts.projectDomain.toLowerCase().split('.')[0] ?? '';
    for (const part of label.split(/[-_]+/)) addIdentityToken(tokens, part);
    addIdentityToken(tokens, label);
    const noPrefix = label.replace(/[^a-z0-9]+/g, '').replace(HANDLE_PREFIX_RE, '');
    if (noPrefix.length >= 4) addIdentityToken(tokens, noPrefix);
  }
  if (opts.projectName) {
    addPhraseIdentityTokens(tokens, opts.projectName);
  }
  for (const hint of opts.identityHints ?? []) {
    addPhraseIdentityTokens(tokens, hint);
    if (!/\s/.test(hint)) addHandleIdentityTokens(tokens, hint);
  }
  const rawTicker = opts.ticker?.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const tickerToken =
    opts.allowTicker !== false && rawTicker && rawTicker.length >= 3 && !GENERIC_IDENTITY_TOKENS.has(rawTicker)
      ? rawTicker
      : undefined;
  return { tokens, tickerToken };
}

export function addProjectUrlIdentityTokens(
  tokens: Set<string>,
  parts: { host: string; reg: string; pathname: string },
  projDom?: string,
): void {
  if (projDom && parts.reg === projDom) {
    if (parts.host.length > projDom.length + 1 && parts.host.endsWith(`.${projDom}`)) {
      const sub = parts.host.slice(0, parts.host.length - projDom.length - 1);
      for (const lbl of sub.split('.')) {
        for (const piece of lbl.split(/[-_]+/)) addIdentityToken(tokens, piece);
      }
    }
    const segs = parts.pathname.split('/').filter(Boolean);
    for (const seg of segs.slice(0, 3)) {
      if (/^\d+$/.test(seg) || /^0x[0-9a-f]{6,}$/i.test(seg) || /\.[a-z0-9]{2,5}$/i.test(seg)) continue;
      for (const piece of seg.split(/[-_]+/)) addIdentityToken(tokens, piece);
      addIdentityToken(tokens, seg);
    }
  }
}

export function matchesAggregatorSlug(slug: string, identity: ProjectIdentityMatcher): boolean {
  const parts = slug.toLowerCase().split(/[-_]+/).filter(Boolean);
  const norm = parts.join('');
  if (!norm) return false;
  const first = parts[0] ?? '';

  for (const tok of identity.tokens) {
    if (norm === tok) return true;
    if (parts.includes(tok)) return true;
    if (tok.length >= 4 && !GENERIC_BRAND_STEMS.has(tok) && norm.startsWith(tok)) return true;
    if (norm.length >= 4 && !GENERIC_BRAND_STEMS.has(norm) && tok.startsWith(norm)) return true;
    if (
      first.length >= 4 &&
      tok.length >= 4 &&
      !GENERIC_BRAND_STEMS.has(first) &&
      !GENERIC_BRAND_STEMS.has(tok) &&
      (tok.startsWith(first) || first.startsWith(tok))
    ) {
      return true;
    }
  }

  const tick = identity.tickerToken;
  if (tick) {
    if (norm === tick || parts.includes(tick) || norm.startsWith(tick)) return true;
  }
  return false;
}

const GENERIC_BRAND_STEMS = new Set([
  ...GENERIC_IDENTITY_TOKENS,
  'meta',
  'base',
  'hash',
  'data',
  'safe',
  'fast',
  'smart',
  'super',
  'hyper',
  'ultra',
  'mega',
  'cyber',
  'global',
  'world',
  'prime',
  'zero',
  'first',
  'next',
  'star',
  'moon',
  'blue',
  'gold',
  'dark',
  'quantum',
  'black',
  'white',
  'real',
  'true',
  'high',
  'best',
  'good',
  'just',
  'only',
  'multi',
  'omni',
  'inter',
  'cross',
  'block',
  'layer',
  'pixel',
]);

const WORKFLOW_SUBDOMAIN_RE =
  /^(?:faucet|faucets|bridge|bridges|docs|doc|wiki|guide|guides|explorer|scan|rpc|status|swap|lend|borrow|stake|staking|pool|pools|vault|vaults)(?:[-.]|$)/i;
const WORKFLOW_PATH_RE =
  /^\/(?:(?:en|en-us|v\d+)\/)?(?:faucet|faucets|bridge|bridges|docs|documentation|wiki|guide|guides|explorer|rpc|swap|lend|borrow|stake|staking|restake|pool|pools|vault|vaults|migrate)(?:\/|$)/i;
const COMPETING_CAMPAIGN_URL_RE =
  /(?:^|\.)(?:airdrop|airdrops|claim|waitlist|whitelist|allowlist|mint|checker)\.|\/(?:airdrop|airdrops|claim|waitlist|whitelist|allowlist|mint|checker|points|event|events|thanksgiving|sunset)(?:\/|$)|#(?:waitlist|whitelist|allowlist|mint|claim)\b/i;

/**
 * True when two registrable domains belong to the same project family
 * (identical registrable domain, or one SLD prefixes the other with a
 * non-generic `>= 4`-char brand stem such as `tracsystems.io` & `trac.network`).
 */
export function domainsShareBrand(aReg: string, bReg: string): boolean {
  const a = aReg.toLowerCase();
  const b = bReg.toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const aLabel = (a.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');
  const bLabel = (b.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');
  if (aLabel.length < 4 || bLabel.length < 4) return false;
  if (aLabel === bLabel) return !GENERIC_BRAND_STEMS.has(aLabel);
  const shorter = aLabel.length <= bLabel.length ? aLabel : bLabel;
  const longer = aLabel.length <= bLabel.length ? bLabel : aLabel;
  if (shorter.length < 4 || GENERIC_BRAND_STEMS.has(shorter)) return false;
  return longer.startsWith(shorter);
}

/**
 * True when a cross-domain URL represents a supporting infrastructure/workflow
 * resource (faucet, bridge, docs, explorer, DeFi action) rather than a
 * standalone competing project campaign destination.
 */
export function isWorkflowCrossDomainUrl(u: URL, host: string): boolean {
  const hostPathHash = `${host}${u.pathname}${u.hash}`;
  if (COMPETING_CAMPAIGN_URL_RE.test(hostPathHash)) return false;
  const reg = registrableFromHost(host) ?? '';
  const sub = host.length > reg.length + 1 && host.endsWith(`.${reg}`)
    ? host.slice(0, host.length - reg.length - 1)
    : '';
  if (sub && WORKFLOW_SUBDOMAIN_RE.test(sub)) return true;
  return WORKFLOW_PATH_RE.test(u.pathname);
}

function parseUrlForInspection(raw: string): CleanedUrlParts | null {
  return cleanUrlParts(raw);
}

export function countDistinctNonPlatformBrands(
  urls: readonly string[],
  opts: { excludeWorkflow?: boolean } = {},
): number {
  const reps: string[] = [];
  for (const raw of urls) {
    const parts = parseUrlForInspection(raw);
    if (!parts || !parts.reg) continue;
    if (isPlatformDomain(parts.reg) || URL_SHORTENERS[parts.reg] || isRedirectWrapperDomain(parts.host)) continue;
    if (opts.excludeWorkflow && isWorkflowCrossDomainUrl(parts.url, parts.host)) continue;
    if (!reps.some(r => domainsShareBrand(r, parts.reg))) {
      reps.push(parts.reg);
    }
  }
  return reps.length;
}

export function countDistinctAggregatorGroups(urls: readonly string[]): number {
  const groups = new Set<string>();
  for (const raw of urls) {
    const parts = parseUrlForInspection(raw);
    if (!parts || !parts.reg) continue;
    const agg = extractAggregatorListing(parts.url, parts.reg);
    if (agg) groups.add(agg.groupKey);
  }
  return groups.size;
}

export function countDistinctXHandles(urls: readonly string[]): number {
  const handles = new Set<string>();
  for (const raw of urls) {
    const parts = parseUrlForInspection(raw);
    if (!parts) continue;
    if (parts.reg !== 'x.com' && parts.reg !== 'twitter.com') continue;
    const first = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
    if (!first || first === 'i' || first === 'intent' || first === 'search' || first === 'hashtag') continue;
    handles.add(first);
  }
  return handles.size;
}

export function extractXHandle(rawUrl: string): string | null {
  const parts = parseUrlForInspection(rawUrl);
  if (!parts || (parts.reg !== 'x.com' && parts.reg !== 'twitter.com')) return null;
  const first = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  if (!first || first === 'i' || first === 'intent' || first === 'search' || first === 'hashtag') return null;
  return first;
}

export function matchesUrlToProjectIdentity(
  rawUrl: string,
  identity: ProjectIdentityMatcher,
  projDom?: string,
): boolean {
  const parts = parseUrlForInspection(rawUrl);
  if (!parts || !parts.reg) return false;
  if (isRedirectWrapperDomain(parts.host)) return false;

  if (projDom && domainsShareBrand(parts.reg, projDom)) return true;

  const agg = extractAggregatorListing(parts.url, parts.reg);
  if (agg) return matchesAggregatorSlug(agg.slug, identity);

  if (parts.reg === 'x.com' || parts.reg === 'twitter.com') {
    const handle = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
    if (!handle || handle === 'i' || handle === 'intent' || handle === 'search') return false;
    const handleTokens = new Set<string>();
    addHandleIdentityTokens(handleTokens, handle);
    for (const ht of handleTokens) {
      if (matchesAggregatorSlug(ht, identity)) return true;
    }
    return false;
  }

  if (isPlatformDomain(parts.reg)) {
    if (parts.reg === 't.me' || parts.reg === 'telegram.me') {
      const handle = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
      if (!handle || !handle.endsWith('bot')) return false;
      const handleTokens = new Set<string>();
      addHandleIdentityTokens(handleTokens, handle.replace(/_?bot$/, ''));
      for (const ht of handleTokens) {
        if (matchesAggregatorSlug(ht, identity)) return true;
      }
      return false;
    }
    const segs = parts.pathname.split('/').filter(Boolean).slice(0, 3);
    for (const seg of segs) {
      if (seg.length < 3 || /^\d+$/.test(seg)) continue;
      if (GENERIC_IDENTITY_TOKENS.has(seg.toLowerCase())) continue;
      if (matchesAggregatorSlug(seg, identity)) return true;
    }
    if (parts.host.length > parts.reg.length + 1 && parts.host.endsWith(`.${parts.reg}`)) {
      const sub = parts.host.slice(0, parts.host.length - parts.reg.length - 1);
      if (sub && !GENERIC_IDENTITY_TOKENS.has(sub.toLowerCase()) && matchesAggregatorSlug(sub, identity)) {
        return true;
      }
    }
    return false;
  }

  return false;
}

export interface SelectFeedLinksOptions {
  projectDomain?: string;
  projectName?: string;
  ticker?: string;
  /** Optional trusted hints (e.g. non-digest summary terms or corroborated X handles) for aggregator slug matching. */
  identityHints?: readonly string[];
  sourceHandles?: ReadonlySet<string>;
  allKnownDomains?: ReadonlySet<string>;
  /** Distinct clean-source counts per registrable domain for corroboration ranking and filtering. */
  domainSourceCounts?: ReadonlyMap<string, number>;
  maxLinks?: number;
}

const MAX_CANONICAL_CANDIDATES = 40;

interface RankedCandidate {
  parts: CleanedUrlParts;
  rank: number;
  refKind: ReferralPathKind | null;
  hostKey: string;
  limitForHost: number;
  aggregator: AggregatorListingInfo | null;
}

function computeLinkRank(
  parts: CleanedUrlParts,
  projDom: string | undefined,
  allKnownDomains?: ReadonlySet<string>,
  aggregatorMatch = false,
  domainSourceCounts?: ReadonlyMap<string, number>,
): number {
  const { href: url, host, reg, pathname } = parts;
  const known = Boolean(reg && allKnownDomains?.has(reg));
  let rank = 0;
  if (projDom && reg === projDom) rank += 100;
  else if (projDom && reg && domainsShareBrand(reg, projDom)) rank += 90;
  else if (reg && !isPlatformDomain(reg) && !URL_SHORTENERS[reg]) {
    const projCorroborated = Boolean(projDom && (domainSourceCounts?.get(projDom) ?? 0) >= 2);
    const domCorroborated = (domainSourceCounts?.get(reg) ?? 0) >= 2;
    const isWorkflow = isWorkflowCrossDomainUrl(parts.url, host);
    rank += projCorroborated && !domCorroborated && !isWorkflow ? 40 : 80;
  } else if (reg && isQuestDomain(reg)) rank += 50;
  else if (reg === 'x.com' || reg === 'twitter.com') rank += 25;
  else if (reg && URL_SHORTENERS[reg]) rank += 5;
  else rank += 15;

  if (aggregatorMatch) rank += 5;
  if (known) rank += 10;
  if (url.startsWith('https://')) rank += 4;
  if (ACTIONABLE_PATH_RANK_RE.test(pathname.toLowerCase())) {
    rank += 6;
  }
  return rank;
}

function effectiveRank(c: Pick<RankedCandidate, 'rank' | 'refKind'>): number {
  return c.rank - (c.refKind ? 1 : 0);
}

function findWorstCandidate(
  deduped: Map<string, RankedCandidate>,
  hostBucketCounts: Map<string, number>,
): { key: string; entry: RankedCandidate; isOver: boolean } | null {
  let worstKey = '';
  let worstEntry: RankedCandidate | null = null;
  let worstOver = false;

  for (const [key, entry] of deduped) {
    const isOver = (hostBucketCounts.get(entry.hostKey) ?? 0) > entry.limitForHost;
    if (!worstEntry) {
      worstKey = key;
      worstEntry = entry;
      worstOver = isOver;
      continue;
    }
    if (isOver !== worstOver) {
      if (isOver) {
        worstKey = key;
        worstEntry = entry;
        worstOver = true;
      }
      continue;
    }
    const diff = effectiveRank(entry) - effectiveRank(worstEntry);
    if (diff < 0 || (diff === 0 && entry.parts.href.localeCompare(worstEntry.parts.href) > 0)) {
      worstKey = key;
      worstEntry = entry;
      worstOver = isOver;
    }
  }
  return worstEntry ? { key: worstKey, entry: worstEntry, isOver: worstOver } : null;
}

/**
 * Cleans, filters, deduplicates (including `http`/`https`, `www.`, and `/r/<code>`
 * referral twins), and orders links so user-facing link pills prioritize direct
 * project links > quest platforms > official announcements.
 */
export function selectFeedLinks(rawUrls: string[], opts: SelectFeedLinksOptions = {}): string[] {
  const maxLinks = opts.maxLinks ?? 6;
  const projDom = opts.projectDomain?.toLowerCase();
  const lowerHandles = opts.sourceHandles
    ? new Set([...opts.sourceHandles].map(h => h.toLowerCase()))
    : undefined;

  const deduped = new Map<string, RankedCandidate>();
  const hostBucketCounts = new Map<string, number>();

  const projLabel = projDom
    ? (projDom.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '')
    : opts.projectName?.toLowerCase().replace(/[^a-z0-9]/g, '') || undefined;

  const baseIdentity = buildProjectIdentity({
    projectDomain: projDom,
    projectName: opts.projectName,
    ticker: opts.ticker,
    identityHints: opts.identityHints,
    allowTicker: !projDom,
  });

  const allAggregatorGroups = new Set<string>();
  const xStatusHandles = new Set<string>();
  const competingBrandReps: string[] = [];

  for (const raw of rawUrls) {
    const parts = cleanUrlParts(raw);
    if (!parts) continue;
    if (isNoisyLinkParsed(parts.url, parts.host, parts.reg, lowerHandles, projLabel)) continue;

    addProjectUrlIdentityTokens(baseIdentity.tokens, parts, projDom);
    if (parts.reg === 'x.com' || parts.reg === 'twitter.com') {
      const h = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
      if (h && h !== 'i' && h !== 'intent' && h !== 'search' && xStatusHandles.size < 4) {
        xStatusHandles.add(h);
      }
    }
    if (
      parts.reg &&
      !isPlatformDomain(parts.reg) &&
      !URL_SHORTENERS[parts.reg] &&
      !isWorkflowCrossDomainUrl(parts.url, parts.host) &&
      competingBrandReps.length < 4 &&
      !competingBrandReps.some(rep => domainsShareBrand(rep, parts.reg))
    ) {
      competingBrandReps.push(parts.reg);
    }

    const aggregator = extractAggregatorListing(parts.url, parts.reg);
    if (aggregator) allAggregatorGroups.add(aggregator.groupKey);
    const aggMatch = Boolean(aggregator && matchesAggregatorSlug(aggregator.slug, baseIdentity));

    const hostKey = parts.reg || parts.href;
    const limitForHost = isSocialDomain(hostKey) ? 1 : 2;
    const refKind = referralPathKind(parts.pathname);
    const rank = computeLinkRank(parts, projDom, opts.allKnownDomains, aggMatch, opts.domainSourceCounts);
    const candidate: RankedCandidate = { parts, rank, refKind, hostKey, limitForHost, aggregator };

    const prev = deduped.get(parts.key);
    if (!prev) {
      if (deduped.size >= MAX_CANONICAL_CANDIDATES) {
        const worst = findWorstCandidate(deduped, hostBucketCounts);
        if (!worst) continue;
        const incomingCountAfterEvict =
          (hostBucketCounts.get(hostKey) ?? 0) - (worst.entry.hostKey === hostKey ? 1 : 0);
        const incomingWillOver = incomingCountAfterEvict >= limitForHost;
        if (!worst.isOver && incomingWillOver) continue;
        if (worst.isOver === incomingWillOver) {
          const rankDiff = effectiveRank(candidate) - effectiveRank(worst.entry);
          if (rankDiff < 0 || (rankDiff === 0 && candidate.parts.href.localeCompare(worst.entry.parts.href) >= 0)) {
            continue;
          }
        }
        deduped.delete(worst.key);
        hostBucketCounts.set(worst.entry.hostKey, Math.max(0, (hostBucketCounts.get(worst.entry.hostKey) ?? 1) - 1));
      }
      deduped.set(parts.key, candidate);
      hostBucketCounts.set(hostKey, (hostBucketCounts.get(hostKey) ?? 0) + 1);
      continue;
    }

    const prevHttps = prev.parts.href.startsWith('https://');
    const nextHttps = parts.href.startsWith('https://');
    if (nextHttps && !prevHttps) {
      deduped.set(parts.key, candidate);
    } else if (nextHttps === prevHttps && prev.parts.href.includes('://www.') && !parts.href.includes('://www.')) {
      deduped.set(parts.key, candidate);
    }
  }

  const cleanPathsByHost = new Map<string, Set<string>>();
  for (const entry of deduped.values()) {
    if (entry.refKind === null) {
      let paths = cleanPathsByHost.get(entry.parts.host);
      if (!paths) {
        paths = new Set<string>();
        cleanPathsByHost.set(entry.parts.host, paths);
      }
      paths.add(normalizePathname(entry.parts.pathname));
    }
  }

  const multiAggregatorSlugs = allAggregatorGroups.size >= 2;
  const finalIdentity = buildProjectIdentity({
    projectDomain: projDom,
    projectName: opts.projectName,
    ticker: opts.ticker,
    identityHints: opts.identityHints,
    // For domain-identified clusters, only trust ticker on single-slug inputs so
    // a stale ticker captured from a foreign digest bullet (e.g. $BUZZ on Hazels)
    // cannot authorize a foreign aggregator sibling.
    allowTicker: !projDom || !multiAggregatorSlugs,
  });
  for (const tok of baseIdentity.tokens) finalIdentity.tokens.add(tok);
  // Only borrow an X handle as an identity hint when the candidate set is single-handle
  // (never from multi-project roundups containing multiple distinct X authors).
  if (xStatusHandles.size === 1) {
    for (const h of xStatusHandles) addHandleIdentityTokens(finalIdentity.tokens, h);
  }
  const hasConcreteIdentity = finalIdentity.tokens.size > 0 || Boolean(finalIdentity.tickerToken);
  const enforceAggregatorMatch = hasConcreteIdentity && (multiAggregatorSlugs || Boolean(projDom));
  const dropUncorroboratedCompetingBrands = Boolean(projDom) && competingBrandReps.length >= 3;

  // Collapse path-based referral links (`/r/<code>`, `/join/<code>`, `/invite/<code>`)
  // ONLY when a retained non-referral URL provides the clean equivalent action on the same host.
  const ranked: {
    url: string;
    rank: number;
    reg: string;
    host: string;
    refKind: ReferralPathKind | null;
  }[] = [];

  for (const entry of deduped.values()) {
    const { parts, refKind, aggregator } = entry;
    let rank = entry.rank;
    if (refKind && cleanPathsByHost.get(parts.host)?.has(cleanEquivalentPath(refKind))) {
      continue;
    }
    if (
      dropUncorroboratedCompetingBrands &&
      projDom &&
      parts.reg &&
      !isPlatformDomain(parts.reg) &&
      !URL_SHORTENERS[parts.reg] &&
      !domainsShareBrand(parts.reg, projDom) &&
      !isWorkflowCrossDomainUrl(parts.url, parts.host) &&
      (opts.domainSourceCounts?.get(parts.reg) ?? 0) < 2
    ) {
      continue;
    }
    if (aggregator) {
      const matched = matchesAggregatorSlug(aggregator.slug, finalIdentity);
      if (enforceAggregatorMatch && !matched) {
        continue;
      }
      rank = computeLinkRank(parts, projDom, opts.allKnownDomains, matched, opts.domainSourceCounts);
    }
    ranked.push({ url: parts.href, rank, reg: parts.reg, host: parts.host, refKind });
  }

  ranked.sort((a, b) => b.rank - a.rank || a.url.localeCompare(b.url));

  // Cap per-host repetition so one domain never monopolizes all visible pills,
  // and keep at most one referral link per (host, refKind) action.
  const hostCounts = new Map<string, number>();
  const seenRefActions = new Set<string>();
  const out: string[] = [];
  for (const item of ranked) {
    const hostKey = item.reg || item.url;
    const isSocial = isSocialDomain(hostKey);
    const limitForHost = isSocial ? 1 : 2;
    const count = hostCounts.get(hostKey) ?? 0;
    if (count >= limitForHost) continue;
    if (item.refKind) {
      const refActionKey = `${item.host}:${item.refKind}`;
      if (seenRefActions.has(refActionKey)) continue;
      seenRefActions.add(refActionKey);
    }
    hostCounts.set(hostKey, count + 1);
    out.push(item.url);
    if (out.length >= maxLinks) break;
  }

  return out;
}

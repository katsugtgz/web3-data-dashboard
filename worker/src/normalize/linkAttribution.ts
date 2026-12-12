import { DIGEST_RE } from '../../../shared/dropNoise';
import { URL_SHORTENERS } from '../safety/shorteners';
import {
  canonicalLinkKey,
  cleanUrlParts,
  extractUrls,
  getRegistrableDomain,
  isNoisyLinkParsed,
  isPlatformDomain,
  isQuestDomain,
  isRedirectWrapperUrl,
  isSocialDomain,
  type CleanedUrlParts,
} from './domains';
import { isStopName } from './stopNames';

const RESERVED_X_PATHS = new Set(['i', 'intent', 'search', 'hashtag']);

const ACTIONABLE_PATH_RANK_RE =
  /\/(?:claim|mint|waitlist|whitelist|faucet|quest|quests|apply|campaign|checker|rewards|early-access)/;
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

const SLUG_EVENT_CUT_RE =
  /-(?:season|claim|claims|tge|snapshot|ends|starts|opens|is-open|distribution|airdrop|airdrops|listing|launch|mainnet|testnet|genesis|decentralized-exchange|points|rewards|update|checker)(?:-|$)/i;
const HANDLE_PREFIX_RE = /^(?:meet|the|get|use|try|join|play|official|hey|0x)(?=[a-z0-9]{4,})/;
const HANDLE_SUFFIX_RE =
  /(?:official|ofc|hq|xyz|app|io|fi|ai|gg|labs|lab|network|protocol|finance|trading|exchange|chain|crypto|nft|nfts|coin|token|pay|club|team|dao|dev|dex|world|global|sol|eth|btc|rh|onchain)$/;

const WORKFLOW_SUBDOMAIN_RE =
  /^(?:faucet|faucets|bridge|bridges|docs|doc|wiki|guide|guides|explorer|scan|rpc|status|swap|lend|borrow|stake|staking|pool|pools|vault|vaults)(?:[-.]|$)/i;
const WORKFLOW_PATH_RE =
  /^\/(?:(?:en|en-us|v\d+)\/)?(?:faucet|faucets|bridge|bridges|docs|documentation|wiki|guide|guides|explorer|rpc|swap|lend|borrow|stake|staking|restake|pool|pools|vault|vaults|migrate)(?:\/|$)/i;
const COMPETING_CAMPAIGN_URL_RE =
  /(?:^|\.)(?:airdrop|airdrops|claim|waitlist|whitelist|allowlist|mint|checker)\.|\/(?:airdrop|airdrops|claim|waitlist|whitelist|allowlist|mint|checker|points|event|events)(?:\/|$)|#(?:waitlist|whitelist|allowlist|mint|claim)\b/i;

const PLURAL_ROUNDUP_HEADER_RE = new RegExp(
  [
    String.raw`(?<!\b(?:complete|finish|clear|do|pass|solve|submit|earn|claim|mint|collect|hold|own|unlock|run)\s+)\b(?:[2-9]|[1-9]\d)\+?\s+(?:(?:new|top|best|confirmed|early|free|live|hot|active|upcoming|fresh|latest|featured|major|big|potential)\s+){0,3}(?:airdrops?|waitlists?|whitelists?|testnets?|drops?|plays?|quests?|campaigns?|opportunities|projects?|mints?|perps?|claims?|checkers?|retrodrops?|updates?)\b`,
    String.raw`\b(?:all|latest|today['\u2019]?s|daily|weekly|monthly)\s+(?:[a-z0-9-]+\s+){0,2}(?:updates?|airdrops?|waitlists?|whitelists?|testnets?|mints?|drops?|recaps?|roundups?|digests?|rollups?)\b(?:\s+in\s+one\s+post)?`,
    String.raw`\b(?:waitlist|whitelist|airdrop|testnet|mint|free\s*mint)s?\s+(?:nft\s+)?(?:today|this\s+week|list|roundup|recap|digest|thread)\b`,
  ].join('|'),
  'i',
);

const IMPERATIVE_STEP_VERB_RE =
  /^(?:claim|bridge|swap|read|check|connect|download|submit|sign|follow|mint|complete|verify|deposit|stake|restake|register|go|open|install|create|run|use|fill|enter|hold|transfer|backup|back|get|earn|trade|lend|borrow|visit|click|join|log|login|select|paste|copy|add|invite|share|post|like|retweet|repost|comment|quote|watch|wait|done|note|tip|start|setup|set|buy|sell|send|approve|confirm|switch|withdraw|play|spin|burn|vote|delegate|provide|collect|unlock|bind|link|refer|apply|activate|enable|update|track|aim|don['’]?t|check\/claim)\b/i;

const ROUNDUP_SECTION_START_RE =
  /^\s*(?:(?:\d{1,2}[.)])|(?:[\u2022\u25AA\u25CF\u25B8\u25BA])|(?:[\p{Emoji_Presentation}\p{Extended_Pictographic}]\uFE0F?))\s+(.+?)\s*$/u;
const NON_PROJECT_LINE_LEAD_RE =
  /^(?:https?:\/\/|wl\s*:|source\s*:|sorce\s*:|supply\s*:|mint\s+price|what\s+to\s+do|also\s+coming|check\s+eligibility|check\s+the\s+list|don['’]?t\s+miss|done\b|love\s+it|worth\s+the\s+grind|mixed\s+feelings|long\s+wait|creator\s+pool)/i;

export interface ProjectLinkIdentity {
  projectDomain?: string;
  projectName?: string;
  ticker?: string;
  /** Optional trusted hints (e.g. non-digest summary terms or corroborated X handles) for aggregator slug matching. */
  identityHints?: readonly string[];
  allowTicker?: boolean;
}

export interface SelectFeedLinksOptions extends Omit<ProjectLinkIdentity, 'allowTicker'> {
  sourceHandles?: ReadonlySet<string>;
  allKnownDomains?: ReadonlySet<string>;
  /** Distinct clean-source counts per registrable domain for corroboration ranking and filtering. */
  domainSourceCounts?: ReadonlyMap<string, number>;
  /**
   * Optional set of URLs that originated exclusively from roundup posts.
   * When provided, competing-brand exclusion applies only to roundup-sourced
   * candidates rather than inferring a roundup from merged cluster URL count.
   */
  roundupUrls?: ReadonlySet<string>;
  maxLinks?: number;
}

export interface ResolvedFeedLink {
  url: string;
  known: boolean;
}

export interface ScopeRoundupUrlsOptions {
  identity: ProjectLinkIdentity;
  /** Already-attributed project URLs used to enrich domain path/subdomain identity tokens. */
  contextUrls?: readonly string[];
  /** Distinct clean-source counts per registrable domain for multi-source partner corroboration. */
  domainSourceCounts?: ReadonlyMap<string, number>;
  /** Matched roundup bullet/section text when scoping a single parsed post. */
  section?: string;
}

interface AggregatorListingInfo {
  reg: string;
  slug: string;
  groupKey: string;
}

interface ProjectIdentityMatcher {
  tokens: Set<string>;
  tickerToken?: string;
  hasDomain: boolean;
}

interface RankedCandidate {
  parts: CleanedUrlParts;
  rank: number;
  refKind: ReferralPathKind | null;
  hostKey: string;
  limitForHost: number;
}

const MAX_CANONICAL_CANDIDATES = 40;

function extractXHandleFromParts(parts: Pick<CleanedUrlParts, 'reg' | 'pathname'>): string | null {
  if (parts.reg !== 'x.com' && parts.reg !== 'twitter.com') return null;
  const first = parts.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  if (!first || RESERVED_X_PATHS.has(first)) return null;
  return first;
}

/**
 * Extracts the lowercase X/Twitter handle from a URL, excluding reserved
 * non-account paths (`i`, `intent`, `search`, `hashtag`).
 */
export function extractXHandle(rawUrl: string): string | null {
  const parts = cleanUrlParts(rawUrl);
  return parts ? extractXHandleFromParts(parts) : null;
}

/**
 * Extracts the project listing slug for shared airdrop directory URLs
 * (`airdrops.io/<slug>`, `airdropalert.com/airdrops/<slug>`, calendar events,
 * `dropstab.com/coins/<slug>`, `cryptorank.io/drophunting/<slug>`, etc.).
 */
function extractAggregatorListing(u: URL, reg: string): AggregatorListingInfo | null {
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
  const full = words.join('');
  const suppressGenericStandalone =
    meaningful.length >= 2 || (words.length >= 2 && full.length >= 4 && !GENERIC_BRAND_STEMS.has(full));
  for (const w of meaningful) {
    if (suppressGenericStandalone && GENERIC_BRAND_STEMS.has(w)) continue;
    out.add(w);
  }
  if (meaningful.length >= 2 && meaningful.length <= 4) {
    addIdentityToken(out, meaningful.join(''));
  }
  if (full.length >= 4 && meaningful.length > 0) {
    addIdentityToken(out, full);
  }
}

function addHandleIdentityTokens(out: Set<string>, handle: string): void {
  const lower = handle.toLowerCase().replace(/^@/, '');
  if (!lower || RESERVED_X_PATHS.has(lower)) return;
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

function buildProjectIdentity(opts: ProjectLinkIdentity): ProjectIdentityMatcher {
  const tokens = new Set<string>();
  const hasDomain = Boolean(opts.projectDomain);
  if (opts.projectDomain) {
    const label = opts.projectDomain.toLowerCase().split('.')[0] ?? '';
    const labelParts = label.split(/[-_]+/).filter(Boolean);
    for (const part of labelParts) {
      if (labelParts.length >= 2 && GENERIC_BRAND_STEMS.has(part)) continue;
      addIdentityToken(tokens, part);
    }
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
  return { tokens, tickerToken, hasDomain };
}

function addProjectUrlIdentityTokens(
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

function hasFourCharBrandToken(tokens: ReadonlySet<string>): boolean {
  for (const tok of tokens) {
    if (tok.length >= 4 && !GENERIC_BRAND_STEMS.has(tok)) return true;
  }
  return false;
}

function matchesAggregatorSlug(slug: string, identity: ProjectIdentityMatcher): boolean {
  const parts = slug.toLowerCase().split(/[-_]+/).filter(Boolean);
  const partSet = new Set(parts);
  const norm = parts.join('');
  if (!norm) return false;
  const first = parts[0] ?? '';

  for (const tok of identity.tokens) {
    if (norm === tok) return true;
    if (!GENERIC_BRAND_STEMS.has(tok) && partSet.has(tok)) return true;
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
    if (norm === tick) return true;
    if (!GENERIC_BRAND_STEMS.has(tick) && partSet.has(tick)) return true;
    const allowFourPlusPrefix = tick.length >= 4 && !GENERIC_BRAND_STEMS.has(tick);
    const allowThreePrefix =
      tick.length === 3 &&
      !GENERIC_BRAND_STEMS.has(tick) &&
      !identity.hasDomain &&
      !hasFourCharBrandToken(identity.tokens);
    if ((allowFourPlusPrefix || allowThreePrefix) && norm.startsWith(tick)) return true;
  }
  return false;
}

const VERIFIED_DOMAIN_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['tracsystems.io', 'trac.network'],
];

const VERIFIED_DOMAIN_ALIAS_OWNER: ReadonlyMap<string, string> = new Map(
  VERIFIED_DOMAIN_ALIAS_GROUPS.flatMap(group => {
    const canonical = group[0].toLowerCase();
    return group.map(d => [d.toLowerCase(), canonical] as const);
  }),
);

function domainBrandLabel(reg: string): string {
  return (reg.toLowerCase().split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');
}

/**
 * True when two registrable domains are proven to belong to the same project:
 * exact registrable-domain equality or a verified domain alias family.
 */
function domainsShareOwnership(aReg: string, bReg: string): boolean {
  const a = aReg.toLowerCase();
  const b = bReg.toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const aOwner = VERIFIED_DOMAIN_ALIAS_OWNER.get(a);
  return Boolean(aOwner && aOwner === VERIFIED_DOMAIN_ALIAS_OWNER.get(b));
}

/**
 * Soft brand-prefix / same-SLD affinity used as a ranking hint and brand
 * grouping helper (never for roundup ownership or `known` badge authorization).
 */
function domainsHaveBrandAffinity(aReg: string, bReg: string): boolean {
  if (domainsShareOwnership(aReg, bReg)) return true;
  const aLabel = domainBrandLabel(aReg);
  const bLabel = domainBrandLabel(bReg);
  if (aLabel.length < 4 || bLabel.length < 4) return false;
  if (aLabel === bLabel) return !GENERIC_BRAND_STEMS.has(aLabel);
  const shorter = aLabel.length <= bLabel.length ? aLabel : bLabel;
  const longer = aLabel.length <= bLabel.length ? bLabel : aLabel;
  if (shorter.length < 4 || GENERIC_BRAND_STEMS.has(shorter)) return false;
  return longer.startsWith(shorter);
}

/**
 * Order-independent brand representative selection: deduplicates, sorts
 * deterministically (shortest brand label first, then code-unit order), and
 * collapses domains matching `domainsHaveBrandAffinity` into one representative.
 */
function selectBrandRepresentatives(regs: Iterable<string>): string[] {
  const sorted = [...new Set(Array.from(regs, r => r.toLowerCase()).filter(Boolean))].sort((a, b) => {
    const lenDiff = domainBrandLabel(a).length - domainBrandLabel(b).length;
    if (lenDiff !== 0) return lenDiff;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const reps: string[] = [];
  for (const reg of sorted) {
    if (!reps.some(r => domainsHaveBrandAffinity(r, reg))) {
      reps.push(reg);
    }
  }
  return reps;
}

/**
 * True when a cross-domain URL represents a supporting infrastructure/workflow
 * resource (faucet, bridge, docs, explorer, DeFi action) rather than a
 * standalone competing project campaign destination.
 */
function isWorkflowCrossDomainUrl(u: URL, host: string, reg: string): boolean {
  const hostPathHash = `${host}${u.pathname}${u.hash}`;
  if (COMPETING_CAMPAIGN_URL_RE.test(hostPathHash)) return false;
  const sub = host.length > reg.length + 1 && host.endsWith(`.${reg}`)
    ? host.slice(0, host.length - reg.length - 1)
    : '';
  if (sub && WORKFLOW_SUBDOMAIN_RE.test(sub)) return true;
  return WORKFLOW_PATH_RE.test(u.pathname);
}

function countDistinctNonPlatformBrands(
  urls: readonly string[],
  opts: { excludeWorkflow?: boolean } = {},
): number {
  const regs = new Set<string>();
  for (const raw of urls) {
    const parts = cleanUrlParts(raw);
    if (!parts || !parts.reg) continue;
    if (isPlatformDomain(parts.reg) || URL_SHORTENERS[parts.reg] || isRedirectWrapperUrl(parts.url)) continue;
    if (opts.excludeWorkflow && isWorkflowCrossDomainUrl(parts.url, parts.host, parts.reg)) continue;
    regs.add(parts.reg);
  }
  return selectBrandRepresentatives(regs).length;
}

function countDistinctAggregatorGroups(urls: readonly string[]): number {
  const groups = new Set<string>();
  for (const raw of urls) {
    const parts = cleanUrlParts(raw);
    if (!parts || !parts.reg) continue;
    const agg = extractAggregatorListing(parts.url, parts.reg);
    if (agg) groups.add(agg.groupKey);
  }
  return groups.size;
}

function countDistinctXHandles(urls: readonly string[]): number {
  const handles = new Set<string>();
  for (const raw of urls) {
    const parts = cleanUrlParts(raw);
    if (!parts) continue;
    const handle = extractXHandleFromParts(parts);
    if (handle) handles.add(handle);
  }
  return handles.size;
}

function matchesUrlToProjectIdentity(
  rawUrl: string,
  identity: ProjectIdentityMatcher,
  projDom?: string,
): boolean {
  const parts = cleanUrlParts(rawUrl);
  if (!parts || !parts.reg) return false;
  if (isRedirectWrapperUrl(parts.url)) return false;

  if (projDom && domainsShareOwnership(parts.reg, projDom)) return true;

  const agg = extractAggregatorListing(parts.url, parts.reg);
  if (agg) return matchesAggregatorSlug(agg.slug, identity);

  if (parts.reg === 'x.com' || parts.reg === 'twitter.com') {
    const handle = extractXHandleFromParts(parts);
    if (!handle) return false;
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

function isRoundupProjectEntryLine(line: string): boolean {
  const m = line.match(ROUNDUP_SECTION_START_RE);
  if (!m?.[1]) return false;
  const body = m[1].trim();
  if (!body || body.length > 140) return false;
  if (NON_PROJECT_LINE_LEAD_RE.test(body)) return false;
  const firstWord = body.replace(/^[@$#]+/, '').split(/[\s:,|(\-–—]+/)[0] ?? '';
  if (!firstWord || firstWord.length < 2) return false;
  if (IMPERATIVE_STEP_VERB_RE.test(firstWord)) return false;
  return /^[A-Za-z0-9@]/.test(body);
}

/** Splits a multi-project roundup post into bullet/emoji/numbered project sections. */
export function splitRoundupSections(text: string): string[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const sections: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (isRoundupProjectEntryLine(line)) {
      if (current.length > 0) sections.push(current.join('\n').trim());
      current = [line];
    } else if (/^\s*[-_=]{4,}\s*$/.test(line)) {
      if (current.length > 0) {
        sections.push(current.join('\n').trim());
        current = [];
      }
    } else if (current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) sections.push(current.join('\n').trim());
  return sections.filter(Boolean);
}

function extractSectionLeadHints(section: string): string[] {
  const firstLine = section.split('\n')[0] ?? '';
  const m = firstLine.match(ROUNDUP_SECTION_START_RE);
  const body = (m?.[1] ?? firstLine).trim();
  const hints: string[] = [];
  const head = body.split(/\s*[:(\-–—|]\s*/)[0]?.trim();
  if (head && head.length >= 3 && head.length <= 40) hints.push(head);
  for (const hm of body.matchAll(/@([A-Za-z0-9_]{3,32})/g)) {
    if (hm[1]) hints.push(hm[1]);
  }
  return hints;
}

/** True when a URL list alone indicates a multi-project digest or roundup post. */
export function isUrlLevelRoundup(urls: readonly string[]): boolean {
  return (
    countDistinctAggregatorGroups(urls) >= 2 ||
    countDistinctNonPlatformBrands(urls, { excludeWorkflow: true }) >= 3
  );
}

/** True when combined post text and URLs represent a multi-project roundup post. */
export function isMultiProjectRoundup(text: string, urls: readonly string[]): boolean {
  if (countDistinctAggregatorGroups(urls) >= 2) return true;
  const competingBrands = countDistinctNonPlatformBrands(urls, { excludeWorkflow: true });
  const xHandles = countDistinctXHandles(urls);
  const hasRoundupHeader = DIGEST_RE.test(text) || PLURAL_ROUNDUP_HEADER_RE.test(text);
  if (hasRoundupHeader && (competingBrands >= 2 || xHandles >= 2)) return true;
  if (competingBrands >= 3 && xHandles >= 3) return true;
  if (competingBrands >= 3 && splitRoundupSections(text).length >= 3) return true;
  return false;
}

/**
 * Derives trusted identity hints for a cluster from 1–2 clean X handles and
 * (for domainless clusters only) non-digest summary proper nouns.
 */
export function buildClusterIdentityHints(opts: {
  projectDomain?: string;
  cleanXHandles?: ReadonlySet<string>;
  summary?: string;
}): string[] {
  const hints: string[] = [];
  if (opts.cleanXHandles && opts.cleanXHandles.size > 0 && opts.cleanXHandles.size <= 2) {
    for (const h of opts.cleanXHandles) hints.push(h);
  }
  if (!opts.projectDomain && opts.summary) {
    // Skip multi-project digest headers so sibling names in a stale digest summary
    // never authorize foreign aggregator slugs.
    if (!DIGEST_RE.test(opts.summary) && !PLURAL_ROUNDUP_HEADER_RE.test(opts.summary)) {
      const tokens = opts.summary.match(/\b[A-Z][A-Za-z0-9]{2,24}\b/g) ?? [];
      let added = 0;
      for (const tok of tokens) {
        if (isStopName(tok)) continue;
        hints.push(tok);
        added++;
        if (added >= 8) break;
      }
    }
  }
  return hints;
}

/** Filters URLs from a multi-project roundup down to those belonging to the target project. */
export function scopeRoundupUrls(urls: readonly string[], opts: ScopeRoundupUrlsOptions): string[] {
  const projDom = opts.identity.projectDomain?.toLowerCase();
  const sectionHints = opts.section ? extractSectionLeadHints(opts.section) : [];
  const combinedHints =
    sectionHints.length > 0
      ? [...(opts.identity.identityHints ?? []), ...sectionHints]
      : opts.identity.identityHints;
  const identity = buildProjectIdentity({
    projectDomain: projDom,
    projectName: opts.identity.projectName,
    ticker: opts.identity.ticker,
    identityHints: combinedHints,
    allowTicker: opts.identity.allowTicker ?? !projDom,
  });

  if (projDom) {
    const tokenSources = opts.contextUrls ? [...opts.contextUrls, ...urls] : urls;
    for (const raw of tokenSources) {
      const parts = cleanUrlParts(raw);
      if (parts && parts.reg === projDom) {
        addProjectUrlIdentityTokens(identity.tokens, parts, projDom);
      }
    }
  }

  const sectionUrlKeys = opts.section
    ? new Set(extractUrls(opts.section).map(u => canonicalLinkKey(u)))
    : null;
  const scoped: string[] = [];
  for (const raw of urls) {
    const reg = getRegistrableDomain(raw) ?? '';
    if (!reg || isRedirectWrapperUrl(raw) || URL_SHORTENERS[reg]) continue;
    if (projDom && domainsShareOwnership(reg, projDom)) {
      scoped.push(raw);
      continue;
    }
    if (!isPlatformDomain(reg) && !URL_SHORTENERS[reg] && (opts.domainSourceCounts?.get(reg) ?? 0) >= 2) {
      scoped.push(raw);
      continue;
    }
    if (sectionUrlKeys) {
      const parts = cleanUrlParts(raw);
      if (parts && sectionUrlKeys.has(canonicalLinkKey(parts.href))) {
        const agg = extractAggregatorListing(parts.url, parts.reg);
        if (agg) {
          if (matchesUrlToProjectIdentity(raw, identity, projDom)) scoped.push(raw);
        } else if (isPlatformDomain(parts.reg) || isWorkflowCrossDomainUrl(parts.url, parts.host, parts.reg)) {
          scoped.push(raw);
        }
        continue;
      }
    }
    if (matchesUrlToProjectIdentity(raw, identity, projDom)) {
      scoped.push(raw);
    }
  }

  return scoped;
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
  else if (projDom && reg && domainsHaveBrandAffinity(reg, projDom)) rank += 90;
  else if (reg && !isPlatformDomain(reg) && !URL_SHORTENERS[reg]) {
    const projCorroborated = Boolean(projDom && (domainSourceCounts?.get(projDom) ?? 0) >= 2);
    const domCorroborated = (domainSourceCounts?.get(reg) ?? 0) >= 2;
    const isWorkflow = isWorkflowCrossDomainUrl(parts.url, host, reg);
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
export function selectFeedLinks(rawUrls: readonly string[], opts: SelectFeedLinksOptions = {}): string[] {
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

  // Pre-collect domain URL tokens, unique X handles, aggregator group count, and
  // competing non-platform brands BEFORE the 40-candidate eviction loop so late
  // project/X URLs inform `finalIdentity` and foreign links cannot evict matches.
  const projUrlTokens = new Set<string>();
  const allAggregatorGroups = new Set<string>();
  const xStatusHandles = new Set<string>();
  const competingBrandRegs = new Set<string>();

  for (const raw of rawUrls) {
    const parts = cleanUrlParts(raw);
    if (!parts) continue;
    if (isNoisyLinkParsed(parts.url, parts.host, parts.reg, lowerHandles, projLabel)) continue;

    addProjectUrlIdentityTokens(projUrlTokens, parts, projDom);
    if (xStatusHandles.size < 2) {
      const xHandle = extractXHandleFromParts(parts);
      if (xHandle) xStatusHandles.add(xHandle);
    }
    if (
      parts.reg &&
      !isPlatformDomain(parts.reg) &&
      !URL_SHORTENERS[parts.reg] &&
      !isWorkflowCrossDomainUrl(parts.url, parts.host, parts.reg)
    ) {
      competingBrandRegs.add(parts.reg);
    }
    if (allAggregatorGroups.size < 2) {
      const aggregator = extractAggregatorListing(parts.url, parts.reg);
      if (aggregator) allAggregatorGroups.add(aggregator.groupKey);
    }
  }

  const competingBrandReps = selectBrandRepresentatives(competingBrandRegs);
  const multiAggregatorSlugs = allAggregatorGroups.size >= 2;
  const finalIdentity = buildProjectIdentity({
    projectDomain: projDom,
    projectName: opts.projectName,
    ticker: opts.ticker,
    identityHints: opts.identityHints,
    // For domain-identified clusters, only trust ticker on single-slug inputs so
    // a stale ticker captured from a foreign digest bullet cannot authorize a
    // foreign aggregator sibling.
    allowTicker: !projDom || !multiAggregatorSlugs,
  });
  for (const tok of projUrlTokens) finalIdentity.tokens.add(tok);
  // Only borrow an X handle as an identity hint when the candidate set is single-handle
  // (never from multi-project roundups containing multiple distinct X authors).
  if (xStatusHandles.size === 1) {
    for (const h of xStatusHandles) addHandleIdentityTokens(finalIdentity.tokens, h);
  }
  const hasConcreteIdentity = finalIdentity.tokens.size > 0 || Boolean(finalIdentity.tickerToken);
  const enforceAggregatorMatch = hasConcreteIdentity && (multiAggregatorSlugs || Boolean(projDom));
  const roundupKeySet =
    opts.roundupUrls !== undefined
      ? new Set(Array.from(opts.roundupUrls, u => cleanUrlParts(u)?.key ?? canonicalLinkKey(u)))
      : null;
  const dropUncorroboratedCompetingBrands = Boolean(projDom) && competingBrandReps.length >= 3;

  for (const raw of rawUrls) {
    const parts = cleanUrlParts(raw);
    if (!parts) continue;
    if (isNoisyLinkParsed(parts.url, parts.host, parts.reg, lowerHandles, projLabel)) continue;
    const isRoundupCompetingDrop =
      roundupKeySet !== null ? Boolean(projDom) && roundupKeySet.has(parts.key) : dropUncorroboratedCompetingBrands;
    if (
      isRoundupCompetingDrop &&
      projDom &&
      parts.reg &&
      !isPlatformDomain(parts.reg) &&
      !URL_SHORTENERS[parts.reg] &&
      !domainsShareOwnership(parts.reg, projDom) &&
      !isWorkflowCrossDomainUrl(parts.url, parts.host, parts.reg) &&
      (opts.domainSourceCounts?.get(parts.reg) ?? 0) < 2
    ) {
      continue;
    }

    const aggregator = extractAggregatorListing(parts.url, parts.reg);
    const aggMatch = Boolean(aggregator && matchesAggregatorSlug(aggregator.slug, finalIdentity));
    if (aggregator && enforceAggregatorMatch && !aggMatch) continue;

    const hostKey = parts.reg || parts.href;
    const limitForHost = isSocialDomain(hostKey) ? 1 : 2;
    const refKind = referralPathKind(parts.pathname);
    const rank = computeLinkRank(parts, projDom, opts.allKnownDomains, aggMatch, opts.domainSourceCounts);
    const candidate: RankedCandidate = { parts, rank, refKind, hostKey, limitForHost };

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
    const { parts, refKind, rank } = entry;
    if (refKind && cleanPathsByHost.get(parts.host)?.has(cleanEquivalentPath(refKind))) {
      continue;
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

/**
 * Older payloads flattened links before recording their provenance. Only infer
 * an inherited roundup when there is a direct project URL and multiple brands.
 */
export function filterLegacyProjectLinks<T extends ResolvedFeedLink>(
  links: T[],
  project: ProjectLinkIdentity,
  sourceHandles: ReadonlySet<string>,
): T[] {
  const domain = project.projectDomain?.trim().toLowerCase();
  if (!domain || links.length < 3 || isPlatformDomain(domain)) return links;
  const urls = links.map(link => link.url);
  const hasOwnLink = urls.some(raw => domainsShareOwnership(getRegistrableDomain(raw) ?? '', domain));
  if (!hasOwnLink || countDistinctNonPlatformBrands(urls, { excludeWorkflow: true }) < 3) return links;
  const selected = new Set(selectFeedLinks(urls, { ...project, projectDomain: domain, sourceHandles, maxLinks: links.length })
    .map(canonicalLinkKey));
  const scoped = links.filter(link => selected.has(canonicalLinkKey(link.url)));
  return scoped.length === links.length ? links : scoped;
}

/**
 * Selects feed links and projects each with its public `known` badge using
 * identical `https:`, verified-ownership, platform, workflow, and >=2-source
 * corroboration rules across both Worker `queryFeed` and static snapshots.
 */
export function resolveFeedLinks(
  rawUrls: readonly string[],
  opts: SelectFeedLinksOptions = {},
): ResolvedFeedLink[] {
  const selectedUrls = selectFeedLinks(rawUrls, opts);
  const allKnownDomains = opts.allKnownDomains;
  const domainSourceCounts = opts.domainSourceCounts;
  const rawProjDom = opts.projectDomain?.toLowerCase();
  const cleanDomain = rawProjDom && !isPlatformDomain(rawProjDom) ? rawProjDom : undefined;

  return selectedUrls.map(url => {
    const isHttps = /^https:\/\//i.test(url);
    const dom = isHttps ? getRegistrableDomain(url) : undefined;
    const inRegistry = Boolean(isHttps && dom && allKnownDomains?.has(dom));
    if (!inRegistry || !dom || !cleanDomain || isPlatformDomain(dom) || domainsShareOwnership(dom, cleanDomain)) {
      return { url, known: inRegistry };
    }
    const corroborated = (domainSourceCounts?.get(dom) ?? 0) >= 2;
    let isWorkflow = false;
    try {
      const parsedUrl = new URL(url);
      isWorkflow = isWorkflowCrossDomainUrl(
        parsedUrl,
        parsedUrl.hostname.toLowerCase().replace(/^www\./, ''),
        dom,
      );
    } catch {
      isWorkflow = false;
    }
    return { url, known: corroborated || isWorkflow };
  });
}

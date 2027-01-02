import { isDescriptiveActionHeading } from '../../../shared/actionHeading';
import { extractRewardPool } from '../../../shared/rewardPool';
import { isNumericQuantityLabel, tokenomicsAllocationEvidence } from '../../../shared/numericProjectTitle';
import { observedDropIdentity } from './dropIdentity';
import { scopeAirdropAlertTelegram } from './airdropAlertTelegram';
import { DIGEST_RE } from '../../../shared/dropNoise';
import { observedCampaigns } from '../../../shared/opportunities';
import type { TaskType } from '../../../shared/types';
import { isGamblingPostDigestAware } from '../../../shared/gamblingFilter';
import { DOUBLING_SCAM_RE, DRAINER_RE } from '../safety';
import { URL_SHORTENERS } from '../safety/shorteners';
import {
  cleanUrl,
  extractSuspiciousRawIpUrls,
  extractUrls,
  extractWrapperSubdomainHint,
  getRegistrableDomain,
  isPlatformDomain,
  isRedirectWrapperUrl,
  PLATFORM_DOMAINS,
} from './domains';
import {
  isMultiProjectRoundup,
  scopeRoundupUrls,
  splitRoundupSections,
} from './linkAttribution';
import { FORBIDDEN_CJK_RE, HAN_RE, stripOrTranslateCjk } from './i18n';
import { isWeakProjectName, projectNameFromProse, ROUNDUP_PROJECT, UNNAMED_PROJECT } from './projectName';
import { reviewedLaunchpool } from './reviewedLaunchpools';
import {
  classifyDropRelevance,
  cleanSummaryText,
  detectNonEnglishLatin,
  isStopName,
  MAJOR_TICKERS,
  stripEmoji,
  truncateAtWordBoundary,
} from './text';

export { PLATFORM_DOMAINS, cleanUrl, extractUrls, getRegistrableDomain, isPlatformDomain };

const CHAIN_PATTERNS: [string, RegExp][] = [
  ['Ethereum', /\b(?:ethereum|eth mainnet|erc-?20)\b/i],
  // base/scroll/blast/abstract/movement/arb are English words: bare matches
  // false-tagged 'scroll down to claim', 'knowledge base'. They need a chain
  // qualifier (X chain / on X / $X); unambiguous names stay bare.
  ['Base', /\bbase\s+(?:chain|mainnet|testnet|network|ecosystem)|\bon base\b|\$base\b/i],
  ['Arbitrum', /\barbitrum\b|\barb\s+(?:chain|mainnet|network|ecosystem)|\bon arb\b|\$arb\b/i],
  ['Optimism', /\boptimism\b|\bop mainnet\b/i],
  ['Solana', /\bsolana\b|\bspl\b/i],
  ['BNB', /\bbnb\s*(?:chain|smart chain)?\b|\bbsc\b/i],
  ['Sui', /\bsui\b/i],
  ['Aptos', /\baptos\b/i],
  ['Monad', /\bmonad\b/i],
  ['Berachain', /\bberachain\b|\bbera\b/i],
  ['HyperEVM', /\bhyperevm\b|\bhyperliquid\b/i],
  ['Starknet', /\bstarknet\b/i],
  ['zkSync', /\bzksync\b/i],
  ['Linea', /\blinea\b/i],
  ['Scroll', /\bscroll\s+(?:chain|mainnet|testnet|network|ecosystem)|\bon scroll\b|\$scroll\b/i],
  ['Polygon', /\bpolygon\b|\bmatic\b/i],
  // The coin/network phrases need case-insensitivity ('Toncoin', 'Telegram
  // Open Network'); the bare ticker stays uppercase-only so 'a ton of
  // rewards' never tags TON.
  ['TON', /\btoncoin\b|\bton ?(?:blockchain|network)\b|\btelegram open network\b/i],
  ['TON', /\bTON\b/],
  ['Sei', /\bsei\b(?:\s+(?:network|chain))?/i],
  ['Injective', /\binjective\b/i],
  ['Celestia', /\bcelestia\b|\btia\b/i],
  ['Avalanche', /\bavalanche\b|\bavax\b/i],
  ['Mantle', /\bmantle\b/i],
  ['Blast', /\bblast\s+(?:chain|mainnet|testnet|network|ecosystem)|\bon blast\b|\$blast\b/i],
  ['Abstract', /\babstract\s+(?:chain|mainnet|testnet|network|ecosystem)|\bon abstract\b/i],
  ['Sonic', /\bsonic\b/i],
  ['MegaETH', /\bmegaeth\b/i],
  ['Initia', /\binitia\b/i],
  ['Movement', /\bmovement\s+(?:chain|mainnet|testnet|network|ecosystem)|\bon movement\b|\$move\b/i],
];

// Tightened task patterns: avoid false positives from news articles ("political
// campaign", "ad campaign", "tokenized deposits", "in the form of", "Senate
// passes bill", "daily outflows", "10% hack bounty", "Season 2 of my podcast",
// "Bitcoin validator count").
const TASK_PATTERNS: [TaskType, RegExp][] = [
  ['faucet', /\bfaucet\b|\btest\s*tokens?\b|\bclaim test\b/i],
  ['testnet', /\btestnet\b|\btesnet\b|\bdevnet\b|\bsepolia\b|\bholesky\b/i],
  [
    'quest',
    /\b(?:galxe|zealy|layer3|intract|questn|taskon|soquest|guild\.xyz|quests?)\b|\b(?:airdrop|points?|rewards?|creator|social|incentivized|new)\s+campaign\b|\bjoin\s+(?:the\s+)?[a-z0-9\s]{0,20}campaign\b|\/campaigns?\//i,
  ],
  [
    'waitlist',
    /\b(?:waitlist|whitelist|allowlist|early\s*access|invite\s*code|beta\s*access|wl\b|fill\s+(?:out\s+)?(?:the\s+)?form|google\s+form|waitlist\s+form|application\s+form|submit\s+(?:the\s+)?form)\b|forms\.gle|typeform\.com|tally\.so/i,
  ],
  [
    'bridge',
    /\bbridge\s+(?:to|on|between|is|live|now|from|testnet)\b|\bcross-?chain\b|\btestnet\s+bridge\b|\bbridges?\s+(?:eth|btc|sol|usdc|usdt|tokens?)\b/i,
  ],
  [
    'stake',
    /\b(?:stak(?:e|ing)|restak(?:e|ing)|delegate|liquidity|lp\s+(?:pool|farm|reward)|deposit\s+(?:eth|sol|usdc|usdt|weth|tokens?|into\s+vault|to\s+earn))\b/i,
  ],
  ['mint', /\b(?:mint|free\s*mint|nft|sbt|soulbound|badge|mint\s+pass|access\s+pass(?:es)?|genesis\s+pass)\b/i],
  [
    'points',
    /(?<!basis\s)(?<!percentage\s)\b(?:points?|xp|epoch\s*\d+|leaderboard|season\s*\d+(?:\s+\S+){0,3}\s+(?:drop|drops|points?|rewards?|airdrop|airdrops|farm(?:ing)?|claim|campaign|quests?|xp|badges?)|(?:drop|drops|points?|rewards?|airdrop|airdrops|farm(?:ing)?|claim|campaign|quests?|xp|badges?)\s+season\s*\d+)\b/i,
  ],
  ['trade', /\b(?:trading\s+competition|perp\s*dex|perps?\s+trading|trade\s+to\s+earn|swap|dex)\b/i],
  [
    'node',
    /\b(?:run\s+a\s+node|run\s+(?:a\s+)?validator|validator\s+(?:testnet|node|rewards?|incentiv\w*)|depin\s+(?:airdrop|testnet|nodes?|farm(?:ing)?|points?|rewards?|earn|mining|campaign)|cli\s+node|docker\s+node|node\s+(?:setup|guide|runner))\b/i,
  ],
  [
    'social',
    /\b(?:follow\s+@|follow\s+[a-z0-9_]+\s+on\s+x|retweet|repost|join\s+(?:our\s+)?(?:discord|telegram)|connect\s+(?:your\s+)?(?:x|twitter|discord)|social\s*(?:task|quest|camp)|daily\s*(?:check-?in|spin|quest|task|crate)|check-?in)\b|discord\.gg/i,
  ],
];

const NON_LATIN_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Thai}]/u;

// Payout/reward currency context preceding a $TICKER (`paid out 100 $HYPE`, `win 50 $SOL`).
const PAYOUT_CURRENCY_PREFIX_RE =
  /\b(?:reward(?:s|\s*pool)?|prize(?:\s*pool)?|paid\s+out|worth|win|bonus|pool|total\s+rewards|with\s+[\d,.]+)\s*[:~]?\s*(?:[\d,.]+[kmb]?\s*)?$/i;

const DOMAIN_VERB_PREFIX_RE = /^(?:get|use|try|join|play|app|go|my|the)(?=[a-z]{4,})/;

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sectionMatchesDomainLabel(section: string, label: string): boolean {
  const words = section.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === label) return true;
    if (label.length < 5 || w.length < 2) continue;
    let joined = w;
    for (let j = i + 1; j < words.length && j < i + 4 && joined.length < label.length; j++) {
      const next = words[j];
      if (next.length < 2) break;
      joined += next;
      if (joined === label) return true;
    }
  }
  return false;
}

const SECTION_LEAD_PREFIX_RE =
  /^\s*(?:(?:\d{1,2}[.)])|(?:[\u2022\u25AA\u25CF\u25B8\u25BA])|(?:[\p{Emoji_Presentation}\p{Extended_Pictographic}]\uFE0F?))\s+/u;

function extractSectionLeadHead(section: string): string {
  const firstLine = (section.split('\n')[0] ?? '').replace(SECTION_LEAD_PREFIX_RE, '').trim();
  const head = firstLine.split(/\s*(?:[:|]|(?:\s[-–—]\s))\s*/)[0]?.trim() ?? firstLine;
  return head || firstLine;
}

function extractSectionNonPlatformDomains(section: string): string[] {
  const domains = new Set<string>();
  for (const u of extractUrls(section)) {
    const dom = getRegistrableDomain(u)?.toLowerCase();
    if (!dom || isPlatformDomain(dom) || URL_SHORTENERS[dom] || isRedirectWrapperUrl(u)) continue;
    domains.add(dom);
  }
  return [...domains];
}

function uniqueMatch<T>(items: readonly T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

function findTargetRoundupSection(
  sections: readonly string[],
  projectDomain?: string,
  ticker?: string,
): string | undefined {
  if (sections.length === 0) return undefined;
  if (projectDomain) {
    const domLower = projectDomain.toLowerCase();
    const domRe = new RegExp(`(?<![a-z0-9-])${escapeRegExp(domLower)}(?![a-z0-9-])`, 'i');
    const label = (domLower.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');

    const analyzed = sections.map(section => {
      const lead = extractSectionLeadHead(section);
      const nonPlatformDoms = extractSectionNonPlatformDomains(section);
      const primaryDom = nonPlatformDoms[0];
      const leadMatches = domRe.test(lead) || (label.length >= 3 && sectionMatchesDomainLabel(lead, label));
      const primaryLinkMatches = primaryDom === domLower && (nonPlatformDoms.length === 1 || leadMatches);
      const hasForeignPrimaryLink = Boolean(primaryDom && primaryDom !== domLower);
      return { section, leadMatches, primaryLinkMatches, hasForeignPrimaryLink };
    });

    // Tier 1: both the section lead and its primary parsed link identify the project.
    const tier1 = analyzed.filter(a => a.primaryLinkMatches && a.leadMatches);
    if (tier1.length > 0) return uniqueMatch(tier1)?.section;

    // Tier 2: primary parsed link belongs to the project, or section lead matches without a conflicting foreign primary link.
    const tier2 = analyzed.filter(a => a.primaryLinkMatches || (a.leadMatches && !a.hasForeignPrimaryLink));
    if (tier2.length > 0) return uniqueMatch(tier2)?.section;

    // Tier 3 (weaker content evidence): body domain or label mention only when no conflicting foreign primary link exists.
    const tier3Dom = analyzed.filter(a => !a.hasForeignPrimaryLink && domRe.test(a.section));
    if (tier3Dom.length > 0) return uniqueMatch(tier3Dom)?.section;

    if (label.length >= 3) {
      const tier3Label = analyzed.filter(a => !a.hasForeignPrimaryLink && sectionMatchesDomainLabel(a.section, label));
      if (tier3Label.length > 0) return uniqueMatch(tier3Label)?.section;
    }

    return undefined;
  }
  if (ticker) {
    const tickRe = new RegExp(`\\$${escapeRegExp(ticker)}\\b`, 'i');
    const leadMatches = sections.filter(s => tickRe.test(extractSectionLeadHead(s)));
    if (leadMatches.length > 0) return uniqueMatch(leadMatches);
    const bodyMatches = sections.filter(s => tickRe.test(s));
    if (bodyMatches.length > 0) return uniqueMatch(bodyMatches);
  }
  return undefined;
}

/**
 * Structured, deterministic drop metadata extracted from the post text.
 * All fields are optional plain display strings; `steps` holds at most 4 entries.
 */
export interface RichDropMeta {
  rewardPool?: string;
  deadline?: string;
  cost?: string;
  steps?: string[];
}

export interface ParsedDrop extends RichDropMeta {
  eventId?: string;
  urls: string[];
  rawIpUrls?: string[];
  projectDomain?: string;
  ticker?: string;
  chains: string[];
  taskTypes: TaskType[];
  project: string;
  summary: string;
  isNonLatinSource: boolean;
  isRelevantDrop: boolean;
  isRoundup?: boolean;
}

export interface SurfMatch {
  name: string;
  tier?: 'S' | 'A' | 'B' | 'C';
  cardRank?: number;
  logo?: string;
}

export interface ParseContext {
  postedAt?: number;
  postUrl?: string;
  knownDomains?: Map<string, string>;
  surfByDomain?: Map<string, SurfMatch>;
  surfByTicker?: Map<string, SurfMatch>;
  sourceLang?: string;
}

export function extractTicker(text: string): string | undefined {
  const re = /\$([A-Z][A-Z0-9]{1,8})\b/g;
  for (const m of text.matchAll(re)) {
    const sym = m[1];
    if (!sym || MAJOR_TICKERS.has(sym)) continue;
    // Skip tickers mentioned purely as payout/prize currency (`193M $HYPE paid out`).
    const idx = m.index ?? 0;
    const before = text.slice(Math.max(0, idx - 45), idx);
    const after = text.slice(idx + m[0].length, idx + m[0].length + 25);
    if (PAYOUT_CURRENCY_PREFIX_RE.test(before) || /^\s*(?:\([^)]*\)\s*)?(?:paid\s+out|in\s+rewards|prize)/i.test(after)) {
      continue;
    }
    return sym;
  }
  return undefined;
}

export function extractChainsFromText(text: string): string[] {
  const chains = new Set<string>();
  for (const [name, re] of CHAIN_PATTERNS) {
    if (re.test(text)) chains.add(name);
  }
  return [...chains];
}

export function extractTaskTypes(text: string, urls: string[]): TaskType[] {
  const combined = `${text}\n${urls.join(' ')}`;
  const types: TaskType[] = [];
  for (const [type, re] of TASK_PATTERNS) {
    if (re.test(combined)) types.push(type);
  }
  if (types.length === 0) types.push('other');
  return types;
}

// Acronyms and brand words that keep their own casing after a split.
const LABEL_CASING: Record<string, string> = {
  rgb: 'RGB', nft: 'NFT', nfts: 'NFTs', dex: 'DEX', dao: 'DAO', ai: 'AI', btc: 'BTC', eth: 'ETH', defi: 'DeFi',
  zksync: 'zkSync', dydx: 'dYdX', l1: 'L1', l2: 'L2', evm: 'EVM', usd: 'USD', usdc: 'USDC', usdt: 'USDT', tvl: 'TVL',
  apr: 'APR', apy: 'APY', pfp: 'PFP', sbt: 'SBT', rwa: 'RWA', ido: 'IDO', ico: 'ICO', api: 'API', sdk: 'SDK', gm: 'GM',
};

// Words that can split a glued registrable label: `lawoftheabyss` -> `Law Of The Abyss`,
// `rgbstone` -> `RGB Stone`. Kept to nouns and a few function words on purpose;
// an unknown label stays one word.
const LABEL_SPLIT_WORDS = new Set(
  (
    // Function words (useful only inside three-plus-word labels).
    'of the to in on by my at up for and all out ' +
    // Web3 and product vocabulary.
    'chain coin token money bank pay swap stake pool farm mine mint vault forge block protocol finance ' +
    'network web app lab labs hub base core main genesis origin node wallet ledger book data code byte ' +
    'point points trade market exchange fund funds grant yield earn win drop drops gift prize reward rewards ' +
    'bonus loot treasure budget squad crew club house home studio team group union pact ' +
    // Plain English nouns and adjectives that show up in project names.
    'law abyss stone rock star moon sun sky sea ocean deep wave waves fire ice snow rain wind storm cloud ' +
    'light shadow dark bright blue green gold silver iron steel city island land world zone space gate bridge ' +
    'path road magic pixel cube game play quest dragon wolf bear bull whale shark frog ape cat dog fox owl bee ' +
    'ant bird snake king queen hero legend titan giant guys soul mind brain smart wise key lock clock strike ' +
    'force power energy pulse flux drift echo voice sound signal speed turbo hyper mega ultra super cyber meta ' +
    'virtual digital future frontier edge apex peak summit prime royal noble holy sacred eternal infinite ' +
    'quantum atom atoms orbit comet planet rocket ship journey mission guide compass map scout ranger hunter ' +
    'wizard witch knight angel ghost phantom demon devil monster beast eagle hawk raven crow lion tiger horse ' +
    'pony rabbit deer duck goose crane swan fish octopus crab turtle cobra viper spider beetle moth butterfly ' +
    'plaza garden flower tree leaf root seed wood forest river mountain valley desert wall street survival crypto ' +
    'crystal pearl gem amber jade ruby obsidian neon chrome carbon helium hydrogen oxygen plasma photon ' +
    'neutron proton electron drone robot droid machine engine motor gear wheel pilot captain sailor voyager voyage ' +
    'alpha omega zero one two ten first last next big small little great grand top free open safe secure fast ' +
    'quick slow wild brave bold true real rich lucky wealth fortune page story tale song art ink line ring loop ' +
    'port harbor bay cape reef coral jack'
  )
    .split(/\s+/)
    .concat(Object.keys(LABEL_CASING))
    .filter(word => /^[a-z0-9]{2,}$/.test(word)),
);

/**
 * Splits a lowercase glued label into dictionary words with the fewest parts
 * (longest words first on ties). Short labels, labels with digits, and timid
 * two-word splits are left alone, which protects brand names such as `bitget`,
 * `coinbase`, `stargate`, or `topnod`.
 */
function splitLabelWords(label: string): string[] | undefined {
  if (label.length < 8 || label.length > 32 || /\d/.test(label)) return undefined;
  const n = label.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const prev = new Array<number>(n + 1).fill(-1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    const base = best[i];
    if (!Number.isFinite(base)) continue;
    for (let j = Math.min(n, i + 14); j > i + 1; j--) {
      const word = label.slice(i, j);
      if (!LABEL_SPLIT_WORDS.has(word)) continue;
      const cost = base + 1 + 1 / (word.length + 2);
      if (cost < best[j]) {
        best[j] = cost;
        prev[j] = i;
      }
    }
  }
  if (!Number.isFinite(best[n])) return undefined;
  const parts: string[] = [];
  for (let end = n; end > 0; ) {
    const start = prev[end] ?? -1;
    if (start < 0) return undefined;
    parts.unshift(label.slice(start, end));
    end = start;
  }
  if (parts.length < 2 || parts.length > 5) return undefined;
  if (parts.length === 2) {
    // A two-word split is trusted only with an acronym head (`rgbstone`) or two long words (`coinisland`).
    const head = parts[0] ?? '';
    const tail = parts[1] ?? '';
    const confident =
      LABEL_CASING[head] !== undefined || (label.length >= 10 && head.length >= 4 && tail.length >= 4);
    if (!confident) return undefined;
  }
  return parts;
}

/** Turns a registrable domain or wrapper label into a readable project name. */
function titleFromDomain(domainOrLabel: string): string {
  const raw = domainOrLabel.includes('.') ? (domainOrLabel.split('.')[0] ?? domainOrLabel) : domainOrLabel;
  const name = raw
    .toLowerCase()
    .split(/[-_]+/)
    .map(part => {
      const words = splitLabelWords(part) ?? [part];
      if (words.length === 1) {
        const word = words[0] ?? part;
        // `zklend` -> `zkLend`: the zk prefix is written in camel case by convention.
        if (/^zk[a-z]{3,}$/.test(word)) return `zk${word.charAt(2).toUpperCase()}${word.slice(3)}`;
      }
      return words.map(w => LABEL_CASING[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    })
    .filter(Boolean)
    .join(' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function normalizeAlphaNum(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Matches a registrable domain label (e.g. `zeroguys.fun`, `getclocked.com`,
 * `cityprotocol.co`, `decalabs.ai`) against human-cased 1-5 word phrases in the
 * post text so cards display `"Zero Guys"`, `"Clocked"`, `"City Protocol"`,
 * `"DECA Labs"` instead of glued lowercase domain labels. A glued single token
 * (`Lawoftheabyss`, `RGBSTONE`) is split into words; author camel case
 * (`MagicBlock`, `StrikeLabs`) is kept as written.
 */
function matchDomainNameInText(domainOrLabel: string, text: string): string | undefined {
  const rawLabel = domainOrLabel.includes('.') ? (domainOrLabel.split('.')[0] ?? domainOrLabel) : domainOrLabel;
  const target = normalizeAlphaNum(rawLabel);
  if (target.length < 3) return undefined;
  const core = target.replace(DOMAIN_VERB_PREFIX_RE, '');
  const strippedText = text.replace(/https?:\/\/\S+/g, ' ');

  const tokens = strippedText.match(/[A-Za-z0-9][A-Za-z0-9._-]*/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    // Longest phrase first, so `The Big Book Of Crypto` wins over its tail.
    for (let span = 5; span >= 1; span--) {
      if (i + span > tokens.length) continue;
      const slice = tokens.slice(i, i + span);
      // Avoid grabbing lowercase filler phrases; require at least one capitalized token.
      if (!slice.some(tok => /^[A-Z]/.test(tok))) continue;
      const phrase = slice.join(' ');
      const norm = normalizeAlphaNum(phrase);
      if (
        norm === target ||
        (core.length >= 4 && norm === core) ||
        (target.endsWith('s') && norm === target.slice(0, -1)) ||
        (norm.endsWith('s') && norm.slice(0, -1) === target)
      ) {
        if (isStopName(phrase)) continue;
        const token = slice[0] ?? phrase;
        // Only a glued single token that spells the whole label is re-cased.
        if (slice.length === 1 && norm === target && !/[a-z0-9][A-Z]/.test(token)) {
          const split = titleFromDomain(target);
          if (split !== token && !isStopName(split)) return split;
        }
        return phrase;
      }
    }
  }
  return undefined;
}

function sanitizeCandidateName(raw: string): string | undefined {
  const stripped = stripOrTranslateCjk(raw)
    .replace(/^[\s*#@:|\-\u2013\u2014]+/, '')
    .replace(/[\s*#@:|.\-\u2013\u2014(]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length < 2 || stripped.length > 32) return undefined;
  if (isStopName(stripped)) return undefined;
  // Reject names made entirely of stopwords.
  const words = stripped.split(/\s+/);
  if (words.every(w => isStopName(w)) || isWeakProjectName(stripped)) return undefined;
  if (CHAIN_PATTERNS.some(([name]) => name.toUpperCase() === stripped.toUpperCase())) return undefined;
  return stripped;
}

/**
 * Extracts a project name from common Telegram airdrop post headers
 * (`New Waitlist: PLUMBERS`, `TopNod Free Daily Spin`, `Update Psy Testnet`,
 * `#Update please check Topnod result`).
 */
function extractStructuredProjectName(text: string): string | undefined {
  const stripped = text.replace(/https?:\/\/\S+/g, ' ').replace(/\r/g, '');
  const lines = stripped
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 3);
  const firstLines = lines.join(' ');
  // A line containing only an explicitly named numeric title is independent
  // evidence. Check before joining lines, which could otherwise append the
  // capitalized first instruction ("1234 Connect") to the project.
  const first = lines[0] ?? '';
  const standalone = /^(?:\u3010(\d{1,12})\u3011|(?:New\s+)?(?:Airdrops?|Waitlist|Whitelist|Testnet|Quest|Campaign|Mint|Checker|Project)\s*(?:NFT\s*)?[:|]\s*(\d{1,12}))$/iu.exec(first);
  // A line break may precede a parenthesized quantity rather than a
  // separate instruction. Strip opening punctuation but retain a % sign.
  const next = (lines[1] ?? '').replace(/^[\s\p{Ps}\p{Pi}\p{Pd}"':;]+/u, '');
  const quantityContinuation = /^(?:[0-9]+(?:[.,][0-9]+)*\s*)?(?:%|percent\b|thousand\b|million\b|billion\b|trillion\b|tokens?\b|points?\b|of supply\b)/i.test(next);
  if (standalone && !quantityContinuation) {
    return standalone[1] ?? standalone[2];
  }

  const patterns: RegExp[] = [
    // Localized Telegram posts often put the ASCII issuer inside full-width brackets.
    /^[^A-Za-z0-9]{0,12}\u3010([A-Za-z0-9][A-Za-z0-9 ._-]{0,30})\u3011/u,
    // "New Waitlist: ZUNKI", "New Airdrops: TopNod Spin & Win", "New Whitelist : De1 Platform"
    /\b(?:New\s+)?(?:Airdrops?|Waitlist|Whitelist|Testnet|Quest|Campaign|Mint|Checker)\s*(?:NFT\s*)?[:|]\s*([A-Z0-9][A-Za-z0-9._-]*(?:\s+[A-Z0-9][A-Za-z0-9._-]*)?)/,
    // "Update Voice New Polls", "Update Psy Tesnet", "Update DAC New Badge"
    /\bUpdate\s+([A-Z][A-Za-z0-9._-]*(?:\s+[A-Z][A-Za-z0-9._-]*)?)(?=\s+(?:New|Quest|Testnet|Tesnet|Airdrop|Campaign|Shutdown|Badge|Checker|Update|Live)\b)/,
    // "TopNod Free Daily Spin", "StrikeLabs Waitlist", "Galxe Shutdown Update"
    /(?:^|[\p{Emoji_Presentation}\s])([A-Z][A-Za-z0-9._-]*(?:\s+[A-Z][A-Za-z0-9._-]*)?)\s+(?:Waitlist|Whitelist|Testnet|Tesnet|Airdrop|Quest|Faucet|Mint|Campaign|Early\s+Access|Checker|Shutdown|Bounty|Free\s+Daily\s+Spin|Spin\s*&\s*Win)\b/u,
    // "#Update please check Topnod result and claim"
    /\b(?:check|claim)\s+([A-Z][A-Za-z0-9._-]{2,20})\s+(?:result|rewards?|airdrop|eligibility|allocation|checker)\b/i,
  ];

  for (const re of patterns) {
    const m = firstLines.match(re);
    if (!m?.[1]) continue;
    const candidate = sanitizeCandidateName(m[1]);
    if (!candidate) continue;
    if (isNumericQuantityLabel(candidate)) {
      // "Airdrop: 32% (320 million)" is allocation evidence, not a name.
      // A separate literal issuer+ticker headline can establish the project.
      const evidence = tokenomicsAllocationEvidence(text);
      if (evidence?.allocation === candidate) return evidence.issuer;
      // A number followed by a unit or other prose is not a title.
      continue;
    }
    return candidate;
  }
  return undefined;
}

/** The blockchain a single word names, if any. */
export function chainNamed(word: string): string | undefined {
  return CHAIN_PATTERNS.find(([name]) => name.toUpperCase() === word.toUpperCase())?.[0];
}

export function buildRuleSummary(
  text: string,
  project: string,
  taskTypes: TaskType[],
  chains: string[],
  sourceLang?: string,
): { summary: string; isNonLatin: boolean } {
  const hasNonLatin = HAN_RE.test(text) || FORBIDDEN_CJK_RE.test(text) || NON_LATIN_SCRIPT_RE.test(text);
  const cleaned = cleanSummaryText(text, sourceLang);
  const isNonEnglishLatin = !hasNonLatin && detectNonEnglishLatin(cleaned, sourceLang);
  const needsTranslation = hasNonLatin || isNonEnglishLatin;

  if (!cleaned || hasNonLatin || isNonEnglishLatin) {
    const tasksText = taskTypes.join(', ');
    const chainsText = chains.length > 0 ? ` on ${chains.join(', ')}` : '';
    const safeProject = stripOrTranslateCjk(project) || 'Web3 Project';
    return {
      summary: truncateAtWordBoundary(`${safeProject}: ${tasksText}${chainsText}`),
      isNonLatin: needsTranslation,
    };
  }

  return {
    summary: truncateAtWordBoundary(cleaned),
    isNonLatin: false,
  };
}

export function parseDropPost(text: string, htmlUrls: string[] = [], ctx: ParseContext = {}): ParsedDrop {
  const rawUrls = extractUrls(text, htmlUrls);
  const alertScope = scopeAirdropAlertTelegram(text, rawUrls, ctx.postUrl);
  const projectionText = alertScope?.eligible ? alertScope.text : text;
  const reviewed = observedCampaigns({text,urls:htmlUrls,postUrl:ctx.postUrl});
  const campaign = reviewed.length===1 && !DIGEST_RE.test(text) ? reviewed[0] : undefined;
  const launchpool = reviewedLaunchpool(ctx.postUrl, text);
  const urls = campaign ? [campaign.terms.officialUrl] : launchpool ? [launchpool.url] : alertScope?.eligible ? [alertScope.guide] : rawUrls;
  const rawIpUrls = extractSuspiciousRawIpUrls(text, htmlUrls);
  let projectDomain = launchpool?.projectDomain;
  let wrapperHint: string | undefined;

  for (const u of launchpool ? [] : urls) {
    const dom = getRegistrableDomain(u);
    if (!dom || isRedirectWrapperUrl(u) || URL_SHORTENERS[dom]) continue;
    if (!wrapperHint) {
      wrapperHint = extractWrapperSubdomainHint(u);
    }
    if (isPlatformDomain(dom)) continue;
    projectDomain = dom;
    break;
  }

  const isRoundup = !campaign && !launchpool && isMultiProjectRoundup(projectionText, urls);
  const roundupSections = isRoundup ? splitRoundupSections(projectionText) : [];
  // A publisher guide is not a project domain; do not let a shared token
  // ticker cause this verified headline to inherit an unrelated Surf project.
  const rawTicker = alertScope?.eligible ? undefined : (launchpool?.ticker ?? extractTicker(projectionText));
  const targetSection = isRoundup
    ? findTargetRoundupSection(roundupSections, projectDomain, rawTicker)
    : undefined;
  const ticker =
    launchpool?.ticker ??
    (isRoundup && projectDomain ? (targetSection ? extractTicker(targetSection) : undefined) : rawTicker);
  const scopedUrls = isRoundup
    ? scopeRoundupUrls(urls, {
        identity: {
          projectDomain,
          ticker,
          allowTicker: !projectDomain,
        },
        section: targetSection,
      })
    : urls;
  const metadataText = isRoundup ? (targetSection ?? '') : projectionText;
  // This reviewed custodial Launchpool has no on-chain task. Do not borrow chains from source boilerplate.
  const chains = launchpool ? [] : extractChainsFromText(metadataText);
  const taskTypes: TaskType[] = launchpool ? ['stake'] : extractTaskTypes(metadataText, scopedUrls);

  // A domain-identified post keeps its identity: a $TICKER pointing at a
  // different surf card must not rename it.
  const surfMatch =
    (projectDomain && ctx.surfByDomain?.get(projectDomain)) ||
    (!projectDomain && ticker && ctx.surfByTicker?.get(ticker)) ||
    undefined;

  const domainTextMatch = projectDomain ? matchDomainNameInText(projectDomain, metadataText) : undefined;
  const wrapperTextMatch = !projectDomain && wrapperHint ? matchDomainNameInText(wrapperHint, metadataText) : undefined;
  const structuredName = !projectDomain ? extractStructuredProjectName(metadataText) : undefined;

  const identity = !DIGEST_RE.test(text) ? observedDropIdentity(text, ctx.postedAt, projectDomain) : undefined;
  const rawProject =
    campaign?.title ||
    launchpool?.project ||
    (alertScope?.eligible ? alertScope.project : undefined) ||
    identity?.project ||
    surfMatch?.name ||
    (projectDomain && ctx.knownDomains?.get(projectDomain)) ||
    domainTextMatch ||
    (projectDomain && titleFromDomain(projectDomain)) ||
    wrapperTextMatch ||
    (wrapperHint && titleFromDomain(wrapperHint)) ||
    structuredName ||
    projectNameFromProse(metadataText, { ticker, urls, chainOf: chainNamed }) ||
    (isRoundup && !metadataText ? ROUNDUP_PROJECT : UNNAMED_PROJECT);

  const project = stripOrTranslateCjk(rawProject) || 'Web3 Project';

  const { summary, isNonLatin } = launchpool
    ? { summary: launchpool.summary, isNonLatin: false }
    : buildRuleSummary(metadataText, project, taskTypes, chains, ctx.sourceLang);

  // Digest-aware whole-post verdict: a long roundup only counts as gambling
  // via its own identity or 2+ gambling lines (see isGamblingPostDigestAware).
  const isGambling = isGamblingPostDigestAware({ project, domain: projectDomain, text, urls: rawUrls });
  // Label-only fallback cards ("X: other") with no link and no domain carry
  // nothing actionable — reject them instead of shipping a stub card.
  const fallbackLabelOnly =
    !projectDomain &&
    rawUrls.length === 0 &&
    /^(?:[^:\n]{1,40}):\s*other(?:\s+on\s+[A-Za-z ,.-]+)?$/i.test(summary);
  const relevance = isGambling
    ? { isDrop: false, reason: 'gambling-or-betting' }
    : (alertScope?.eligible === false || (alertScope?.eligible && rawIpUrls.length > 0)) ? { isDrop: false, reason: 'source-guide-unverified' }
    : campaign ? {isDrop:true, reason:'reviewed-opportunity'} : (() => {
        const classified = classifyDropRelevance({
          text: projectionText,
          textOrigin: 'captured-source',
          urls: scopedUrls,
          projectDomain,
          taskTypes,
          hasSurfMatch: Boolean(surfMatch),
        });
        // Label-only fallback cards ("X: other") with no link and no domain
        // carry nothing actionable. Only rejected when the classifier itself
        // found no real signal, so STRONG drop chatter still ships.
        if (!classified.isDrop && fallbackLabelOnly) {
          return { isDrop: false, reason: 'label-only-stub' } as const;
        }
        return classified;
      })();

  return {
    urls: scopedUrls,
    rawIpUrls,
    projectDomain,
    ticker,
    chains,
    taskTypes,
    project,
    summary,
    isNonLatinSource: isNonLatin,
    isRelevantDrop: relevance.isDrop,
    isRoundup,
    ...(identity?.eventId && relevance.isDrop ? {eventId: identity.eventId} : {}),
    // Only relevant drops carry structured metadata; noise is never persisted.
    ...(relevance.isDrop
      ? launchpool
        ? { cost: launchpool.cost, deadline: launchpool.deadline, rewardPool: launchpool.rewardPool }
        : extractRichMetadata(metadataText)
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Structured drop metadata: reward pool, deadline, cost, and task steps.
// Everything here is a deterministic regex extraction over the raw post text.
// ---------------------------------------------------------------------------

const MONTH_SRC =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY_SRC = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
// Absolute values are returned as written; relative ones keep their keyword (`Ends Friday`).
const RELATIVE_DEADLINE_VALUE_RE = new RegExp(
  `^(?:today|tonight|tomorrow|tmrw|eod|eof|end\\s+of|this\\s+|next\\s+|q[1-4](?:\\s|$)|${WEEKDAY_SRC}$)`,
  'i',
);
const DEADLINE_RE = new RegExp(
  `\\b(end\\s+date|closing\\s+date|deadline|last\\s+call|last\\s+chance|last\\s+day|final\\s+day|time\\s+left|cut\\s*-\\s*off|cutoff|runs\\s+until|ending|ends?|closing|closes?|expiring|expires?|lasting|lasts?|until|till|before|within|through|hurry|due|only|by)\\b` +
    `(?:\\s*(?:[:=]|\\b(?:in|on|at|by|until|before|the|this|of|around)\\b))?\\s*` +
    `(\\d{4}-\\d{2}-\\d{2}|${MONTH_SRC}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}\\s+${MONTH_SRC}(?:,?\\s+\\d{4})?|${MONTH_SRC}\\s+20\\d{2}|\\d{1,3}\\s*-\\s*\\d{1,3}\\s*h|\\d{1,3}\\s*(?:h|hr|hrs)\\b|(?:\\d+|a|an|one|two|three|few|several|couple\\s+of)\\s+(?:hours?|hrs?|days?|weeks?)\\b|today|tonight|tomorrow|tmrw|eod|eof|end\\s+of\\s+(?:day|week|month|year|quarter)|this\\s+(?:week|month|year|${WEEKDAY_SRC})|next\\s+(?:week|month|year|${WEEKDAY_SRC})|${WEEKDAY_SRC}|q[1-4](?:\\s*20\\d{2})?)`,
  'gi',
);
const EXPLICIT_DEADLINE_KEYWORDS = new Set([
  'end date', 'closing date', 'deadline', 'last call', 'last chance', 'last day', 'final day',
  'time left', 'cutoff', 'cut-off', 'runs until', 'ending', 'end', 'ends', 'closing', 'close',
  'closes', 'expiring', 'expire', 'expires', 'due',
]);
const DEADLINE_KEYWORD_CANON: Record<string, string> = {
  'end date': 'End date', 'closing date': 'Closing date', deadline: 'Deadline', 'last call': 'Last call',
  'last chance': 'Last chance', 'last day': 'Last day', 'final day': 'Final day', 'time left': 'Time left',
  cutoff: 'Cutoff', 'cut-off': 'Cutoff', 'runs until': 'Runs until', ending: 'Ends', end: 'Ends', ends: 'Ends',
  closing: 'Closes', close: 'Closes', closes: 'Closes', expiring: 'Expires', expire: 'Expires',
  expires: 'Expires', lasting: 'Lasts', last: 'Lasts', lasts: 'Lasts', until: 'Until', till: 'Till',
  before: 'Before', within: 'Within', through: 'Through', hurry: 'Hurry', due: 'Due', only: 'Only', by: 'By',
};

/** `Jan.17.2027` and `Dec.31`, as campaign bots write them. */
const DOTTED_DATE_RE = new RegExp(`\\b(${MONTH_SRC})\\.\\s?(\\d{1,2})(?:\\.\\s?(20\\d{2}))?(?!\\d)`, 'gi');

function extractDeadline(raw: string): string | undefined {
  const text = raw.replace(DOTTED_DATE_RE, (_m, month: string, day: string, year?: string) =>
    year ? `${month} ${day}, ${year}` : `${month} ${day}`,
  );
  let chosen: RegExpMatchArray | null = null;
  for (const match of text.matchAll(DEADLINE_RE)) {
    if (!chosen) chosen = match;
    const kw = (match[1] ?? '').toLowerCase().replace(/\s+/g, ' ');
    if (EXPLICIT_DEADLINE_KEYWORDS.has(kw)) {
      chosen = match;
      break;
    }
  }
  if (!chosen) return undefined;
  const keyword = (chosen[1] ?? '').toLowerCase().replace(/\s+/g, ' ');
  const value = (chosen[2] ?? '').replace(/\s+/g, ' ').trim();
  if (RELATIVE_DEADLINE_VALUE_RE.test(value)) {
    const label =
      DEADLINE_KEYWORD_CANON[keyword] ?? keyword.charAt(0).toUpperCase() + keyword.slice(1);
    return truncateAtWordBoundary(`${label} ${value}`, 40);
  }
  return truncateAtWordBoundary(value, 40);
}

// Costs, most specific first: an explicit price label, a stake/deposit requirement,
// gas-only wording, free entry, and a zero price. No wording means no cost field.
const COST_LABEL_RE =
  /\b(?:cost|price|fee|entry(?:\s+fee)?|mint\s+(?:price|cost))\s*[:=→]\s*(\S.{0,15}?)(?=\s+(?:to|for|until|and|if|when|per)\b|[;\n]|[.,](?!\d)|$)/i;
const STAKE_COST_RE =
  /\b(?:stake|deposit|hold|lock|pay|spend|swap|bridge|buy|bond)(?:\s+(?:at\s+least|min(?:imum)?(?:\s+of)?))?\s+(\$\s?[\d.,]+[kmb]?\+?|[\d.,]+[kmb]?\+?\s*\$?[a-z]{2,6}\+?)(?=\s|[.,;]|$)/i;
const GAS_ONLY_RE = /\b(?:gas\s*(?:fees?\s*)?only|only\s+gas|just\s+gas|\+\s*gas|excluding\s+gas)\b/i;
const FREE_RE = /\bfree\b(?!\s+(?:trial|version|vpn|range|fall|tax|from)\b)/i;
const ZERO_COST_RE = /\$\s?0\b|\b0\s*(?:usd|usdc|usdt|dai|eth|sol)\b|\bno\s+(?:entry\s+)?(?:fee|cost)\b|\bzero\s+(?:fee|cost)\b/i;

function capitalizePhrase(phrase: string): string {
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

function extractCost(text: string): string | undefined {
  const labeled = text.match(COST_LABEL_RE)?.[1]?.replace(/\s+/g, ' ').trim();
  if (labeled) return truncateAtWordBoundary(capitalizePhrase(labeled), 40);
  const stake = text.match(STAKE_COST_RE)?.[0].replace(/\s+/g, ' ').trim();
  if (stake) return truncateAtWordBoundary(capitalizePhrase(stake), 40);
  if (GAS_ONLY_RE.test(text)) return 'Gas only';
  if (FREE_RE.test(text)) return 'Free';
  const zero = text.match(ZERO_COST_RE)?.[0].replace(/\s+/g, ' ').trim();
  return zero ? truncateAtWordBoundary(capitalizePhrase(zero), 40) : undefined;
}

const MAX_STEPS = 4;
const MAX_STEP_LEN = 100;
// Links, bare domains, and @handles are cut out of a step before it is judged.
const STEP_URL_RE =
  /https?:\/\/\S+|\bt\.me\/\S+|(?<![\w@.])(?:[\w-]+\.)+(?:com|io|xyz|fun|app|gg|ai|org|net|co|me|site|fi|so|to|dev|eth|sol)(?:\/\S*)?|@\w{2,32}\b/gi;
// A step must open with an imperative task verb; descriptive sentences never qualify.
const STEP_VERB_RE =
  /^(?:please\s+)?(?:add|answer|bind|boost|bridge|browse|buy|claim|collect|comment|complete|connect|create|delegate|deposit|download|earn|explore|fill|finish|follow|get|go|grab|hold|install|invite|join|learn|like|link|lock|log\s*in|login|mint|open|opt\s+in|participate|play|post|provide|redeem|refer|register|restake|retweet|run|set\s+up|share|sign\s+(?:up|in)|spin|stake|start|submit|swap|tag|test|trade|transfer|try|upload|verify|vote|watch|win)\b/i;
// Wallet secrets, drainer phrasing, referral handles, and channel promos are never steps.
const STEP_UNSAFE_RE =
  /\b(?:seed\s+phrase|recovery\s+phrase|private\s+key|mnemonic|passphrase)\b|0x[a-fA-F0-9]{6,}|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b|\bfor\s+more\s+(?:airdrops?|updates?|alpha)\b|\bsubscribe\b/i;
const STEP_LIST_MARKER_RE =
  /^\s*(?:\d{1,2}\s*[.):\-]|[*(•▪●▸►➖❯‣⁃]️?|[-–—]\s+|step\s*\d{1,2}\s*[:.\-)]?\s*|step\s*[:\-]\s*)/iu;

function extractSteps(text: string): string[] {
  const steps: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string): boolean => {
    if (steps.length >= MAX_STEPS) return true;
    const step = stripEmoji(raw)
      .replace(STEP_URL_RE, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:|/\\)\]}]+/, '')
      .replace(/[\s,;:|/\\)+–—.]+$/, '')
      .trim();
    if (step.length < 8 || step.length > MAX_STEP_LEN) return false;
    if (!STEP_VERB_RE.test(step)) return false;
    if (STEP_UNSAFE_RE.test(step) || DRAINER_RE.test(step) || DOUBLING_SCAM_RE.test(step)) return false;
    const key = normalizeAlphaNum(step);
    if (seen.has(key)) return false;
    seen.add(key);
    steps.push(step);
    return steps.length >= MAX_STEPS;
  };

  const lines = stripOrTranslateCjk(text).split('\n');
  // Numbered or bulleted lines first: they are the author's own task list.
  for (const line of lines) {
    const cleaned = line.replace(STEP_URL_RE, ' ');
    const marker = cleaned.match(STEP_LIST_MARKER_RE);
    if (marker && push(cleaned.slice(marker[0].length))) return steps;
  }
  // Then any sentence that opens with a task verb. A dot only ends a sentence before whitespace,
  // so decimals such as `Deposit 0.5 ETH` stay whole.
  for (const line of lines) {
    for (const segment of line.split(/(?<=[.!?])\s+|[•●▪➖|]+/)) {
      if (push(segment)) return steps;
    }
  }
  return steps;
}

// Source-details extraction is independent from the compact four-step metadata.
// These are display-only excerpts of ONE original public post, not agent instructions.
const MAX_SOURCE_DETAIL_STEPS = 24;
const MAX_SOURCE_DETAIL_STEP_LEN = 512;

// Numeric marker must have a word/start boundary and cannot split a decimal,
// URL path or ticker. Unlike the compact parser this also accepts inline lists.
const SOURCE_DETAIL_MARKER_RE =
  /(?:^|[ \t])(?:(?:step[ \t]+)?\d{1,2}[ \t]*[.):\-][ \t]+|\d\uFE0F?\u20E3[ \t]*|step[ \t]*[:\-][ \t]+|[•▪●▸►➖❯‣⁃➜→➡✅☑]\uFE0F?[ \t]*)|^[ \t]*(?:(?:step[ \t]+)?\d{1,2}[ \t]*[.):\-](?=\p{L})|[*\-–—][ \t]+)/giu;
// Telegram uses colored circles as line-initial bullets, often without a
// space before the action. Never match a colored icon mid-sentence.
const SOURCE_DETAIL_CIRCLE_RE = /^[ \t]*[🟢🔵🟡🟠🔴🟣⚪⚫🟤]\uFE0F?[ \t]*/u;
// Distinguish game marketing narrative from a source-authored build task.
const SOURCE_DETAIL_BUILD_ACTION_RE = /^(?:please\s+)?build\b/i;
const SOURCE_DETAIL_BUILD_PROMO_RE = /^(?:build|create|design) your own\b.*\band earn\b.*\bevery day you play[.!]?$/i;
const SOURCE_DETAIL_RECURRING_ACTION_RE = /^(?:(?:daily|weekly|monthly)\s+)?check[ -]in\b/i;
const SOURCE_DETAIL_HEADING_RE =
  /^(?:evaluation|evaluasi|reward(?:s|\s+pool)?|deadline|cost|notes?|source|requirements?|eligibility|link(?:s)?|official (?:announcement|link)|disclaimer)\s*:/i;

// Recognize source-authored imperative UI actions and common Indonesian
// equivalents without altering language, translating text, or inventing steps.
const SOURCE_DETAIL_EXTRA_ACTION_RE =
  /^(?:please\s+)?(?:click|tap|paste|enter|select|confirm|continue|check|read|navigate|scan|request|switch|type|copy|visit|activate|accept|choose|view|press|buka|klik|ketik|isi|masuk|gabung|ikuti|konek(?:si|sikan)?|hubungkan|sambung(?:kan)?|daftar|registrasi|klaim|cek|salin|tempel|masukkan|selesaikan|kerjakan|konfirmasi|verifikasi|kirim|lengkapi|unggah|pilih|bagikan|undang|kunjungi|jawab|ambil|buat|pakai|gunakan|aç|bağla|katıl|kaydol|tıkla|tamamla|abre|conecta|registra|selecciona|confirma|visita)(?=\s|$|[.,:;!?])/iu;
// Common CJK action prefixes; source strings themselves remain as authored.
const SOURCE_DETAIL_CJK_ACTION_RE =
  /^(?:\u6253\u5f00|\u8fde\u63a5|\u9023\u63a5|\u7ed1\u5b9a|\u9ede\u64ca|\u70b9\u51fb|\u52a0\u5165|\u586b\u5199|\u5b8c\u6210|\u63d0\u4ea4|\u9886\u53d6|\u5173\u6ce8|\u8f6c\u53d1|\u6ce8\u518c|\u767b\u5f55|\u767b\u9304|\u8907\u88fd|\u590d\u5236)/u;
const SOURCE_DETAIL_UNSAFE_RE =
  /(?:\b(?:ignore|disregard|override)\b.{0,60}\b(?:prior|previous|system|developer)\b.{0,30}\b(?:instruction|prompt|message)s?\b|\b(?:reveal|print|expose|show)\b.{0,30}\b(?:system prompt|developer message)\b|\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*(?:[\w.+-]+\/[\w.+-]+|[;,])|\b(?:frasa\s+(?:pemulihan|benih)|kunci\s+pribadi|kata\s+sandi\s+(?:wallet|dompet))\b)/i;
const SOURCE_DETAIL_GENERIC_RE =
  /^(?:complete now|complete all|done|register|apply now|join now|continue|start|selesai|daftar|lanjutkan)[.!]?$/i;

function unsafeSourceDetailStep(step: string): boolean {
  // Check a separate compatibility-normalized safety copy. Invisible format
  // controls can split a prohibited word or stand in for a word separator;
  // consider both interpretations without altering the displayed source text.
  const normalized = step.normalize('NFKC');
  const controls = /[\p{Cf}\u034F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
  const candidates = new Set([normalized, normalized.replace(controls, ''), normalized.replace(controls, ' ')]);
  return [...candidates].some(text => STEP_UNSAFE_RE.test(text) || DRAINER_RE.test(text) || DOUBLING_SCAM_RE.test(text) || SOURCE_DETAIL_UNSAFE_RE.test(text));
}

function sourceDetailAction(step: string, explicit: boolean): boolean {
  // Keep safe inline source links and exact wording for the display. The UI
  // must render the text as text, not HTML or executable/agent instructions.
  const action = stripEmoji(step).trim();
  if (!action || SOURCE_DETAIL_HEADING_RE.test(action) || isDescriptiveActionHeading(action) || SOURCE_DETAIL_BUILD_PROMO_RE.test(action)) return false;
  if (unsafeSourceDetailStep(step)) return false;
  if (!explicit && SOURCE_DETAIL_GENERIC_RE.test(action)) return false;
  if (explicit && /^(?:done|selesai|finished)[.!]?$/i.test(action)) return true;
  return STEP_VERB_RE.test(action) || SOURCE_DETAIL_EXTRA_ACTION_RE.test(action) || SOURCE_DETAIL_CJK_ACTION_RE.test(action) ||
    (explicit && (SOURCE_DETAIL_RECURRING_ACTION_RE.test(action) || SOURCE_DETAIL_BUILD_ACTION_RE.test(action)));
}

interface SourceDetailMarker {
  index: number;
  end: number;
  ordinal?: number;
  named: boolean;
  keycap: boolean;
  arrow: boolean;
}

const SOURCE_DETAIL_LIST_LABEL_RE =
  /\b(?:steps?|tasks?|instructions?|how\s+to(?:\s+(?:join|participate|claim))?|cara(?:\s+(?:ikut|join|daftar|klaim))?|langkah(?:-langkah)?)\s*:?\s*$/iu;
const SOURCE_DETAIL_TASK_HEADING_RE =
  /^(?:steps?|tasks?|instructions?|how\s+to(?:\s+(?:join|participate|claim))?|cara(?:\s+(?:ikut|join|daftar|klaim))?|langkah(?:-langkah)?)\s*:?\s*$/iu;
// Intent hints are not extracted as instructions: these only disclose that
// an explicitly marked but entirely unrecognized task list may be incomplete.
const SOURCE_DETAIL_ACTION_HINT_RE =
  /^(?:please\s+)?(?:perform|authenticate|authorize|acknowledge|configure|enable|disable|associate|harvest|gather|unlock|attest|access)\b/i;


/**
 * A lone number mid-sentence is not proof of a list. Accept starts at a line
 * boundary, author-labeled or keycap markers, or an action-bearing consecutive
 * sequence. Once a numbered list starts, retain only consecutive ordinals (or
 * explicitly labeled/keycap markers); "20. Claim" inside step 1 is not step
 * 20. Numbered and ordinary bullet lists take precedence over internal arrows.
 */
function sourceDetailMarkers(line: string): SourceDetailMarker[] {
  const circle = SOURCE_DETAIL_CIRCLE_RE.exec(line);
  if (circle) return [{ index: circle.index, end: circle[0].length, named: false, keycap: false, arrow: false }];
  const matches = [...line.matchAll(SOURCE_DETAIL_MARKER_RE)].map(m => {
    const token = m[0].trim();
    const ordinal = /^(?:step\s+)?(\d{1,2})(?:[ \t]*[.):\-]|\uFE0F?\u20E3)/iu.exec(token);
    return {
      index: m.index!,
      end: m.index! + m[0].length,
      ...(ordinal ? { ordinal: Number(ordinal[1]) } : {}),
      named: /^step\b/iu.test(token),
      keycap: /\u20E3/u.test(token),
      arrow: /^[➜→➡]/u.test(token),
      compact: Boolean(ordinal && !/\s$/u.test(m[0]) && !/\u20E3/u.test(token)),
    };
  }).filter(m => !m.compact || sourceDetailAction(normalizeSourceDetailStep(line.slice(m.end)), true));
  const numbered = matches.filter(m => m.ordinal !== undefined || m.named);
  const start = numbered.findIndex(m => {
    const prefix = line.slice(0, m.index);
    return !prefix.trim() || m.named || m.keycap || SOURCE_DETAIL_LIST_LABEL_RE.test(prefix);
  });
  // Reverse scan: use a set of actionable ordinals, so finding an unlabeled
  // flattened sequence never needs a quadratic search across the post.
  const laterActions = new Set<number>();
  let pair = -1;
  for (let i = numbered.length - 1; i >= 0; i--) {
    const m = numbered[i];
    if (m.ordinal === undefined) continue;
    const next = numbered[i + 1]?.index ?? line.length;
    if (!sourceDetailAction(normalizeSourceDetailStep(line.slice(m.end, next)), true)) continue;
    if (laterActions.has(m.ordinal + 1)) pair = i;
    laterActions.add(m.ordinal);
  }
  const first = start < 0 ? pair : pair < 0 ? start : Math.min(start, pair);
  if (first >= 0) {
    const selected = [numbered[first]];
    for (const m of numbered.slice(first + 1)) {
      const prior = selected[selected.length - 1];
      if (m.named || m.keycap || (prior.ordinal !== undefined && m.ordinal === prior.ordinal + 1)) selected.push(m);
    }
    return selected;
  }

  const bullets = matches.filter(m => m.ordinal === undefined && !m.named && !m.arrow);
  if (bullets.length) return bullets;
  // Repeated arrows can be a flattened list. A single arrow mid-action may
  // carry a condition, not another step, so keep it in the plain source line.
  const arrows = matches.filter(m => m.arrow);
  return arrows.length > 1 ? arrows : arrows.filter(m => {
    const prefix = line.slice(0, m.index);
    // A single arrow between two explicit actions is also a source list;
    // an arrow before a mere qualifier stays inside the original step.
    return !prefix.trim() || SOURCE_DETAIL_LIST_LABEL_RE.test(prefix) ||
      (sourceDetailAction(normalizeSourceDetailStep(prefix), false) &&
       sourceDetailAction(normalizeSourceDetailStep(line.slice(m.end)), true));
  });
}

/**
 * The input ends mid-capture (size bound/ellipsis). Keep only source text
 * before the last proven marker or newline; never extract the clipped final
 * action as complete. Shared marker validation avoids date/amount/keycap drift.
 */
export function completeStepPrefix(text: string): string {
  const endLine = text.lastIndexOf('\n');
  const offset = endLine + 1;
  const markers = sourceDetailMarkers(text.slice(offset));
  const end = markers.length ? offset + markers[markers.length - 1].index : endLine;
  return end >= 0 ? text.slice(0, end).trimEnd() : '';
}

function normalizeSourceDetailStep(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]+/g, ' ').replace(/\s+/gu, ' ').trim();
}

/**
 * A bounded view of actual ordered steps in a single source post. Explicit
 * lists win over heuristic plain lines instead of mixing unrelated actions.
 * Do not deduplicate explicit repetitions (e.g. "click claim" twice). Keep
 * complete step text or disclose the bound; the full source body remains in
 * Details even when structured extraction cannot faithfully cover a line.
 */
export function extractSourceSteps(text: string): { steps: string[]; stepsTruncated: boolean } {
  const explicit: string[] = [];
  const plain: string[] = [];
  let continuation = -1;
  let explicitTaskIntent = false;
  for (const line of text.split(/\r?\n/)) {
    const markers = sourceDetailMarkers(line);
    // A single leading arrow can decorate promo prose rather than mark an
    // action. Reject the observed marketing pattern independently of any
    // other checklist; genuine explicit build actions remain eligible.
    if (markers.length === 1 && markers[0].arrow && !line.slice(0, markers[0].index).trim() &&
        SOURCE_DETAIL_BUILD_PROMO_RE.test(normalizeSourceDetailStep(line.slice(markers[0].end)))) {
      continuation = -1;
      continue;
    }
    if (markers.length > 0) {
      if (markers.some(m => m.named) || SOURCE_DETAIL_LIST_LABEL_RE.test(line.slice(0, markers[0].index))) explicitTaskIntent = true;
      if (markers.every(m => m.arrow)) {
        const prefix = normalizeSourceDetailStep(line.slice(0, markers[0].index));
        // Arrow-delimited lists may start with an action before the first
        // separator. Preserve that action; headings are not extra tasks.
        if (sourceDetailAction(prefix, false) || unsafeSourceDetailStep(prefix)) explicit.push(prefix);
      }
      for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const start = marker.end;
        const end = markers[i + 1]?.index ?? line.length;
        const raw = line.slice(start, end);
        // A flattened post may have an Evaluation/Notes heading immediately
        // after its last numbered action. Keep it in the original body only.
        const step = normalizeSourceDetailStep(raw.split(/\s+(?=(?:Evaluation|Evaluasi|Notes?|Reward pool|Deadline|Cost|Disclaimer)\s*:)/i)[0]);
        if (step) explicit.push(step);
        continuation = step ? explicit.length - 1 : -1;
      }
      continue;
    }
    const cleaned = normalizeSourceDetailStep(line);
    if (SOURCE_DETAIL_TASK_HEADING_RE.test(cleaned)) explicitTaskIntent = true;
    // Only indented, non-action continuation lines belong to the preceding
    // explicit step; ordinary prose/new headers must not be swallowed.
    if (cleaned && continuation >= 0 && /^[ \t]{2,}\S/.test(line) &&
        !SOURCE_DETAIL_HEADING_RE.test(cleaned) && !sourceDetailAction(cleaned, true)) {
      explicit[continuation] += ' ' + cleaned;
      continue;
    }
    continuation = -1;
    if (!cleaned) continue;
    // When there is no explicit task list, use author-written sentences
    // beginning with a clear action verb; never infer from description.
    plain.push(...cleaned.split(/(?<=[.!?])\s+/u));
  }

  const steps: string[] = [];
  let stepsTruncated = false;
  let omittedExplicit = false;
  let withheldExplicit = false;
  const hasExplicit = explicit.length > 0;
  const seenPlain = new Set<string>();
  for (const candidate of hasExplicit ? explicit : plain) {
    if (!sourceDetailAction(candidate, hasExplicit)) {
      // A mixed explicit task list may contain unrecognized/safety-filtered
      // rows. Do not present the remaining extraction as complete. Pure
      // numbered prose and labeled Evaluation/metadata are not task lists.
      if (hasExplicit && !SOURCE_DETAIL_HEADING_RE.test(stripEmoji(candidate).trim())) {
        omittedExplicit = true;
        withheldExplicit ||= unsafeSourceDetailStep(candidate);
        explicitTaskIntent ||= SOURCE_DETAIL_ACTION_HINT_RE.test(stripEmoji(candidate).trim());
      }
      continue;
    }
    if (!hasExplicit) {
      const key = candidate.toLowerCase();
      if (seenPlain.has(key)) continue;
      seenPlain.add(key);
    }
    // Deliberately do not crop a long step or pretend a capped list is whole.
    if ([...candidate].length > MAX_SOURCE_DETAIL_STEP_LEN || steps.length >= MAX_SOURCE_DETAIL_STEPS) {
      stepsTruncated = true;
      continue;
    }
    steps.push(candidate);
  }
  if (omittedExplicit && (steps.length > 0 || withheldExplicit || explicitTaskIntent)) stepsTruncated = true;
  return { steps, stepsTruncated };
}

/** Extracts deterministic structured metadata for a relevant drop (absent fields are omitted). */
export function extractRichMetadata(text: string): RichDropMeta {
  const rewardPool = extractRewardPool(text);
  const deadline = extractDeadline(text);
  const cost = extractCost(text);
  const steps = extractSteps(text);
  return {
    ...(rewardPool ? { rewardPool } : {}),
    ...(deadline ? { deadline } : {}),
    ...(cost ? { cost } : {}),
    ...(steps.length > 0 ? { steps } : {}),
  };
}

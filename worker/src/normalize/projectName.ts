import { isStopName } from './stopNames';
import { MAJOR_TICKERS } from './text';

/** Label for a drop whose post names no project. */
export const UNNAMED_PROJECT = 'Web3 Project';
/** Label for a post that lists many projects, where any single name would be wrong. */
export const ROUNDUP_PROJECT = 'Airdrop Roundup';

/**
 * Ordinary words that open sentences and headings in airdrop posts. They are
 * rejected only when a name is guessed from prose. Tickers and names backed by
 * a domain never pass through this list, so a token such as $FORM keeps its name.
 * Keep dictionary words that are real projects (Extended, Eclipse, Grass, River) out.
 */
const PROSE_WORDS = new Set(
  (
    // Articles, pronouns, prepositions, conjunctions, adverbs, question words
    'a an and are as at be been both but by can cannot did do does don each either else ever every everyone everything ' +
    'few for had has have he her his i if in is it its let like many me my neither never no nobody nor not nothing of off ' +
    'often on once or other others our out own per quite rather really same she should since so someone something such than ' +
    'them then there therefore they though through thus to together too until up upon us very was we were which while whoever ' +
    'whole within without would yes yet you yours another anyone anything because between during else however instead least less ' +
    'maybe meanwhile near nearly now otherwise perhaps previously quick quickly simply sometimes soon under unless unlike unlikely via whether ' +
    // Verbs that open a task or an announcement
    'add added adding alpha answer applied ask avoid bear become begin being believe bind bought bring build buy call calling cash ' +
    'change choose claimed claiming click clock close closed closes closing collect come coming compare consider continue cooking cover ' +
    'cut deposit dive drop drops dying early earned earning end ended ending ends enjoy enter expect explore fell fill find finding ' +
    'finish finished found give given go going got grab guess had happen hello help hey hold holding hope imagine important improve ' +
    'invest keep know launch launched launches launching learn leave left led listed listen log login lose lost made making mean meet ' +
    'mentioned mint minted minting missed missing move need note notice paid pay pick please post posted prepare press proceed provide put ' +
    'quote ran receive received redeem reach record refer remember repost result results retweet return returned run running said say ' +
    'says select send sending sent set setup show sign signed snapshot spend spin staking started step steps store swap tag take taking ' +
    'tap tell thank thanks think top trade trading trial try trying turn unlock updated updating use used using visit vote want warning ' +
    'welcome win winners winning won work working write wrote built joined join runs save stay staying needs usually several practical plain ' +
    // Nouns and adjectives that describe an offer rather than name one
    'account activity address again age allocation amount ambassador announcement answer app article attention available beta big biggest ' +
    'blockchain bot bounty bridge builder bullish bearish calendar card chain chance chapter chat checkpoint christmas collection comment ' +
    'community competition complete confirmed contest contract cost creator current cycle data date dates day days deadline deal demand detail ' +
    'developer developers discord distribution dont downfall dyor easy ecosystem edition eligible email especially estimated event events ' +
    'exchange exclusive experience explained extra fact farm farmer farmers farming faucet faq featured feature fee fees final finally follower ' +
    'followers form foundation founded founder fresh friend friends full fund funding future game games general glossary great guaranteed half ' +
    'happy hidden high highlights history holder holders holiday hot hour hours huge human idea info information initial internet introduction ' +
    'invitation investors issue items key kitchen lack large later layer leaderboard level limited liquidity list location long look low main ' +
    'major market markets max media meeting member members message method million minimum minute minutes mission missions mode money month ' +
    'months more morning multiple name need network night note number offer old onchain opportunity option options order overview page part ' +
    'participants participate participation partner partners partnership people period perps person phase place plan platform player players ' +
    'percent percentage plus point popular portfolio possible post potential premium price private pro problem product products profile program progress project ' +
    'projects promo promotion proof protocol public purchase quality quantum quest question questions quests quiz radar rank ranking rate raw ready ' +
    'reason recap reddit referral registration release remaining requirement requirements research review rewarded right risk roadmap role roles ' +
    'round route rule rules safe sale schedule score screenshot season second section security senior series server service session short sign ' +
    'similar simple single site small smart social special sponsor staked stage status still stock stocks story strong success summary supply ' +
    'support supported system team technology telegram temporary term terms test testers testing text third thread ticket tier time times tip tokenomics ' +
    'tips title tool tools topic total touch traders transaction transactions trending twitter type ultimate unclaimed upcoming upgrade user ' +
    'users utility validator verification version vesting video virtual volume voucher vouchers wait wallet wallets watchlist wave way ' +
    'website week weeks weird winner winter wl world worldwide worth year years xmas calculator checklist content costs deadlines falling funded group incentives snapshots ticking groups labs jan feb mar apr jun jul aug sep sept oct nov dec ' +
    // Industry acronyms
    'api ama ath atl cto ceo cta evm fdv fomo fud gtd gwei id ip kol kols l1 l2 ido ico ieo nda ngl og ogs ok os p2e pow pos pnl qa roi rpc rt ' +
    'rwa rwas sdk tba tbd tge tvl ui us usa utc gmt wib est pst cet tam ux vc vip wen xp zk ' +
    // Indonesian chat words
    'abis adalah agar akan apa atau baru besok bikin buka cari cara daftar daripada dapat dulu ga garap gas gini gua hanya harus hari hehe ikut ' +
    'jam jangan jika kayak ke kemarin kerjain kerja klaim klik lagi lalu lewat liat lumayan lu lupa mau masih masuk mulai nanti nunggu nya nyari ' +
    'orang pada pake paling pas perlu pilih raih rame saja sampai sampe satu sebelum sekarang selesai selesaikan semoga semua sih sini sudah tadi tanpa ' +
    'tapi tempat terus tetap tinggal tuh tunggu waktu yaitu yg'
  )
    .toUpperCase()
    .split(' '),
);

const isProse = (word: string): boolean => isStopName(word) || PROSE_WORDS.has(word.toUpperCase());

/** True when a stored name is a placeholder or only ordinary words, so it names no project. */
export function isWeakProjectName(name: string, ticker?: string | null): boolean {
  const clean = name.trim();
  if (!clean || clean === UNNAMED_PROJECT) return true;
  if (ticker && clean.replace(/^\$/, '').toUpperCase() === ticker.toUpperCase()) return false;
  const words = clean.split(/[\s'’]+/).filter(Boolean);
  return words.every(isProse);
}

/** The best honest label for a post that names no project: who published it. */
export function sourceLabel(handle: string | undefined): string {
  return handle && /^\w{1,32}$/.test(handle) ? `Post from @${handle}` : UNNAMED_PROJECT;
}

/** True for a post that lists many projects. */
export function isRoundupPost(text: string): boolean {
  return ROUNDUP_RE.test(text);
}

/** Labels that name a post, not a project. Unrelated posts share them, so they never group posts together. */
export function isSharedLabel(name: string): boolean {
  return name === UNNAMED_PROJECT || name === ROUNDUP_PROJECT || EXCHANGE_PRODUCT_RE.test(name) || isWeakProjectName(name);
}

const ROUNDUP_RE =
  /^\W*(?:recap\s+airdrops?\b|list\s+airdrops?\b|airdrops?\s+(?:today|recap|radar)\b|new\s+airdrops\s+(?:this\s+week|listed)\b|fresh\s+drops\b|\d+\s+(?:confirmed\s+|crypto\s+|biggest\s+)?airdrops?\b|top\s+defi\s+news\b|the\s+latest\s+developments\b|airdrops\s+with\s+tge\b|what\s+to\s+farm\b|\d+\s+crypto\s+plays\b|crypto\s+watchlist\b)/iu;
// "AXIS ROBOTICS AIRDROP ALERT", "Extended Airdrop Update"
const ALERT_RE = /^[^A-Za-z0-9]{0,12}([A-Za-z0-9][A-Za-z0-9.&' -]{1,30}?)\s+AIRDROP\s+(?:ALERT|UPDATE)\b/iu;
// "third wave of Unibase (UB) airdrop rewards"
const NAME_WITH_TICKER_RE = /((?:[A-Z][A-Za-z0-9.]*\s+){0,2}[A-Z][A-Za-z0-9.]*)\s+\(\$?([A-Z][A-Z0-9]{1,9})\)/g;
const EXCHANGE_PRODUCT_RE = /\b(?:Binance (?:Alpha|Wallet)|(?:OKX|Bitget|Coinbase|Bybit) Wallet)\b/;
const EXCHANGE_RE = /\b(?:Binance|Coinbase|Bybit|OKX|KuCoin|Bitget|MEXC|Kraken|BingX|BitMart|LBank)\b/i;
const MENTION_RE = /(?<![\w.@/])@([A-Za-z0-9_]{3,15})\b/g;

export interface ProseNameContext {
  ticker?: string | null;
  /** Links of the post; a quest link can carry the project it belongs to. */
  urls?: readonly string[];
  /** X accounts the post links to, such as the project's own profile. */
  linkedHandles?: Iterable<string>;
  /** Accounts that published the post. They report on projects, so they never name one. */
  sourceHandles?: ReadonlySet<string>;
  /** Tells a blockchain's name apart; a chain is used only when nothing better is named. */
  chainOf: (word: string) => string | undefined;
}

function trimProse(phrase: string): string | undefined {
  const words = phrase.trim().split(/\s+/);
  while (words.length > 0 && isProse(words[0]!)) words.shift();
  return words.length > 0 ? words.join(' ') : undefined;
}

function nameFromTickerPair(text: string): string | undefined {
  const names = new Set<string>();
  for (const match of text.matchAll(NAME_WITH_TICKER_RE)) {
    if (MAJOR_TICKERS.has(match[2]!) || isProse(match[2]!)) continue;
    const name = trimProse(match[1]!.replace(/\s+/g, ' ').replace(/\.$/, ''));
    if (name && !isWeakProjectName(name)) names.add(name);
  }
  // Several pairs make a list of projects, not a post about one.
  return names.size === 1 ? [...names][0] : undefined;
}

function questProject(urls: readonly string[]): string | undefined {
  for (const raw of urls) {
    try {
      const url = new URL(raw);
      const slug = url.hostname === 'app.galxe.com' ? url.searchParams.get('project') : null;
      if (slug && /^[a-z0-9-]{3,30}$/i.test(slug)) {
        return slug.split('-').filter(Boolean).map(word => word[0]!.toUpperCase() + word.slice(1)).join(' ');
      }
    } catch {
      // Not an absolute URL.
    }
  }
  return undefined;
}

/** Names sit in the opening words. Further in, a capitalized word needs a matching $ticker or @account. */
const OPENING_WORDS = 10;

function firstNameToken(text: string, ctx: ProseNameContext): string | undefined {
  const tagged = [...text.matchAll(/[$@]([A-Za-z0-9_]{3,})/g)].map(match => match[1]!.toLowerCase());
  for (const match of text.matchAll(/(?<![A-Za-z0-9_])(?:@[A-Z]\w{2,14}|\$?[A-Z][A-Za-z0-9]{2,20})(?!\w)/g)) {
    const sigil = /^[@$]/.exec(match[0])?.[0];
    const token = sigil ? match[0].slice(1) : match[0];
    if (sigil === '$') {
      if (!MAJOR_TICKERS.has(token.toUpperCase())) return token;
      continue;
    }
    if (sigil === '@') {
      if (!ctx.sourceHandles?.has(token.toLowerCase()) && !ctx.chainOf(token)) return token;
      continue;
    }
    const after = text.slice(match.index + token.length);
    // "Don't", "I'll", "You're"
    if (/^['’](?:t|ll|re|ve|m|d)\b/i.test(after)) continue;
    if (isProse(token) || ctx.chainOf(token)) continue;
    // "Sending dollars", "Surprisingly few": a capitalized gerund or adverb that opens a sentence.
    if (/^[A-Z][a-z]{3,}(?:ing|[a-z]{2}ly)$/.test(token) && /^\s+[a-z]/.test(after)) continue;
    const isOpening = text.slice(0, match.index).split(/\s+/).filter(word => /[A-Za-z0-9]/.test(word)).length < OPENING_WORDS;
    if (isOpening || tagged.some(tag => tag.startsWith(token.toLowerCase()))) return token;
  }
  return undefined;
}

/**
 * Names the project of a post that has no project domain. Prefers explicit
 * patterns, then the first capitalized word that is not ordinary prose, then
 * links, tickers and accounts. Returns undefined when the post names nothing.
 */
export function projectNameFromProse(raw: string, ctx: ProseNameContext): string | undefined {
  const text = raw.replace(/https?:\/\/\S+/g, ' ');
  if (isRoundupPost(text)) return ROUNDUP_PROJECT;

  // A price bulletin lists coins; none of them is running an offer.
  if (/^\W*market overview\b/i.test(text)) return undefined;

  const alert = ALERT_RE.exec(text)?.[1]?.trim();
  if (alert && (!isWeakProjectName(alert) || EXCHANGE_RE.test(alert))) return alert;

  const named = nameFromTickerPair(text) ?? EXCHANGE_PRODUCT_RE.exec(text)?.[0] ?? firstNameToken(text, ctx);
  if (named) return named;

  const quest = questProject(ctx.urls ?? []);
  if (quest) return quest;
  if (ctx.ticker) return `$${ctx.ticker}`;

  const isSource = (handle: string): boolean => ctx.sourceHandles?.has(handle.toLowerCase()) ?? false;
  const mentions = new Set([...text.matchAll(MENTION_RE)].map(match => match[1]!).filter(handle => !isSource(handle)));
  if (mentions.size > 0 && mentions.size <= 2) return `@${[...mentions][0]}`;
  const linked = [...(ctx.linkedHandles ?? [])].filter(handle => !isSource(handle));
  if (linked.length === 1) return `@${linked[0]}`;

  const opening = text.trim().split(/\s+/).slice(0, OPENING_WORDS).join(' ');
  const exchange = EXCHANGE_RE.exec(opening)?.[0];
  if (exchange) return exchange;
  for (const word of opening.match(/[A-Z][A-Za-z]+/g) ?? []) {
    const chain = ctx.chainOf(word);
    if (chain) return chain;
  }
  return undefined;
}

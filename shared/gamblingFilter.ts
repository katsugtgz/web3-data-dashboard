import { normalizeLegacyParticipation } from './participation';
import type { AirdropFeed, Card, CardTask, FeedItem, FeedResponse, Tge } from './types';

/**
 * Single source of truth for hard-filtering gambling, casino, sportsbook,
 * lottery, and prediction-market betting airdrops across ingestion, live API
 * serving, static snapshot generation, GitHub Pages build gates, CI, and UI.
 */

export const GAMBLING_TLDS: ReadonlySet<string> = new Set([
  'bet',
  'casino',
  'poker',
  'bingo',
  'lotto',
]);

export const GAMBLING_SUBDOMAIN_LABELS: ReadonlySet<string> = new Set([
  'bet',
  'bets',
  'betting',
  'casino',
  'casinos',
  'poker',
  'slots',
  'sportsbook',
  'gamble',
  'gambling',
  'gamblefi',
  'lottery',
  'lotto',
  'predictions',
  'predict',
]);

/**
 * Canonical registrable domains for crypto casinos, sportsbooks, GambleFi
 * protocols, lotteries, and event/prediction betting platforms.
 * Matched against exact hostname and subdomains (`foo.yeet.com` -> `yeet.com`).
 */
export const GAMBLING_DOMAINS: ReadonlySet<string> = new Set([
  // Crypto casinos, sportsbooks & GambleFi
  'yeet.com',
  'stake.com',
  'stake.us',
  'rollbit.com',
  'shuffle.com',
  'bc.game',
  'bcgame.top',
  'bc.fun',
  'duelbits.com',
  'roobet.com',
  'cloudbet.com',
  'betfury.io',
  'betfury.com',
  'bitcasino.io',
  'sportsbet.io',
  'mbitcasino.io',
  '7bitcasino.com',
  'wild.io',
  'metawin.com',
  'gamdom.com',
  'csgoempire.com',
  'rainbet.com',
  'razed.com',
  'chips.gg',
  'betmode.io',
  'betfin.network',
  'tg.casino',
  'megadice.com',
  'luckyblock.com',
  'wsmcasino.com',
  'coinpoker.com',
  'pokernow.club',
  'betpanda.io',
  'cryptorino.io',
  'jackbit.com',
  'flush.com',
  'vave.com',
  'winz.io',
  'weiss.bet',
  'bets.io',
  'fairspin.io',
  'solcasino.io',
  'degen.bet',
  'whalecasino.com',
  'monkeytilt.com',
  'thrill.com',
  'spartans.com',
  'bovada.lv',
  'bet365.com',
  'draftkings.com',
  'fanduel.com',
  'betmgm.com',
  '1xbet.com',
  'pinnacle.com',
  'betsson.com',
  'betano.com',
  'unibet.com',
  'betfair.com',
  'smarkets.com',
  'matchbook.com',
  'azuro.org',
  'azuro.io',
  'sx.bet',
  'overtime.io',
  'overtimemarkets.xyz',
  'bookmaker.xyz',
  'dexwin.bet',
  'divvy.bet',
  'purebet.io',
  'betdex.com',
  'winr.games',
  'just.bet',
  'zkasino.io',
  'degencoinflip.com',
  'solanashuffle.com',
  'doubleup.fun',
  'flip.gg',
  'loot.bet',
  'gambit.trade',
  'gamblefi.io',
  'pooltogether.com',
  // Prediction markets & event betting platforms
  'polymarket.com',
  'polymarket.us',
  'kalshi.com',
  'kalshi.co',
  'delphi.fyi',
  '42.space',
  'melee.markets',
  'kairos.trade',
  'xo.market',
  'myriad.markets',
  'outcome.market',
  'outcome.xyz',
  'blinq.fi',
  'catalyst.markets',
  'upshot.cards',
  'touch.market',
  // Crypto-dice, sweepstakes and established crypto casinos that slipped the
  // label/compound regexes (audited 2026-11-30 against live feed channels).
  'trustdice.win',
  'duckdice.io',
  'primedice.com',
  'luckydice.io',
  'nanogames.io',
  'crypto.games',
  'bitstarz.com',
  'coinbay.io',
  '7signs.com',
  'chanced.com',
  'mcluck.com',
  'pulsz.com',
  'funrize.com',
  'sweeptastic.net',
  'world.xyz',
  'predict.fun',
  'forecastprotocol.xyz',
  'hit.one',
  'tf.xyz',
  'limitless.exchange',
  'opinion.trade',
  'opinionlabs.xyz',
  'probable.markets',
  'manifold.markets',
  'metaculus.com',
  'augur.net',
  'zeitgeist.pm',
  'hedgehog.markets',
  'polkamarkets.com',
  'plotx.io',
  'futuur.com',
  'insightprediction.com',
  'truemarkets.org',
  'predictit.org',
  'worm.wtf',
]);

/**
 * Unambiguous normalized alphanumeric keys for gambling/casino/betting/prediction
 * projects, catching entries whose URL is a generic Google Form / Tally / Discord.
 */
export const GAMBLING_PROJECT_KEYS: ReadonlySet<string> = new Set([
  'yeet',
  'yeetcasino',
  'rollbit',
  'duelbits',
  'roobet',
  'cloudbet',
  'betfury',
  'bitcasino',
  'sportsbet',
  'mbitcasino',
  '7bitcasino',
  'metawin',
  'onrake',
  'gamdom',
  'csgoempire',
  'rainbet',
  'razed',
  'betmode',
  'betfin',
  'tgcasino',
  'megadice',
  // Brand keys whose domains are already listed but whose bare project names
  // passed isGamblingProjectName (audited 2026-11-30). 'stake' intentionally
  // omitted: staking is core web3 vocabulary with exact-key collisions.
  'shuffle',
  'thrill',
  'trustdice',
  'duckdice',
  'primedice',
  'bitstarz',
  'chanced',
  'luckyblock',
  'wsmcasino',
  'coinpoker',
  'pokernow',
  'betpanda',
  'cryptorino',
  'jackbit',
  'fairspin',
  'solcasino',
  'whalecasino',
  'monkeytilt',
  'zkasino',
  'azuro',
  'sxbet',
  'overtimemarkets',
  'purebet',
  'betdex',
  'justbet',
  'degencoinflip',
  'solanashuffle',
  'pooltogether',
  'draftkings',
  'fanduel',
  'bet365',
  'betmgm',
  '1xbet',
  'bovada',
  'pinnacle',
  'betsson',
  'betano',
  'unibet',
  'betfair',
  'smarkets',
  'matchbook',
  'polymarket',
  'gensyndelphi',
  'kalshi',
  'melee',
  'meleemarkets',
  'xomarket',
  'myriad',
  'myriadmarkets',
  'outcomemarket',
  'catalystmarkets',
  'touchmarket',
  'predictfun',
  'forecastprotocol',
  'alkimiya',
  '42prevalkimiya',
  'blinq',
  'turboflow',
  'worldxyz',
  'limitlessexchange',
  'opiniontrade',
  'probablemarkets',
  'manifoldmarkets',
  'polkamarkets',
  'truemarkets',
  'predictit',
  'wormwtf',
]);

const GAMBLING_CATEGORIES: ReadonlySet<string> = new Set([
  'gambling',
  'casino',
  'casinos',
  'betting',
  'gaming / betting',
  'sportsbook',
  'sportsbooks',
  'lottery',
  'lotto',
  'gamblefi',
  'igaming',
  'i-gaming',
  'prediction',
  'predictions',
  'prediction market',
  'prediction markets',
  'betting stake',
]);

// Non-betting English words ending in `bet` that must never trigger compound `*bet` matching.
const SAFE_BET_SUFFIX_WORDS: ReadonlySet<string> = new Set([
  'alphabet',
  'alphabets',
  'tibet',
  'sherbet',
  'sorbet',
  'gibbet',
  'corbet',
  'barbet',
  'elizabeth',
  'macbeth',
]);

// Built from code points so neither source nor Vite dist bundles ever emit literal CJK characters.
const GAMBLING_CJK_RE = new RegExp(
  [
    [0x535a, 0x5f69], // gambling/betting
    [0x8d4c, 0x535a], // gambling
    [0x8d4c, 0x573a], // casino
    [0x83e0, 0x83dc], // gambling slang
    [0x5f69, 0x7968], // lottery
    [0x9884, 0x6d4b, 0x5e02, 0x573a], // prediction market
    [0x62bc, 0x6ce8], // wager
    [0x4e0b, 0x6ce8], // place bet
    [0x7ade, 0x731c], // sports betting/quiz
  ]
    .map(codes => String.fromCharCode(...codes))
    .join('|'),
);
const GAMBLING_CJK_CATEGORY_RE = new RegExp(
  `^(?:${[
    [0x9884, 0x6d4b],
    [0x9884, 0x6d4b, 0x5e02, 0x573a],
    [0x535a, 0x5f69],
    [0x8d4c, 0x535a],
    [0x8d4c, 0x573a],
    [0x5f69, 0x7968],
    [0x7ade, 0x731c],
  ]
    .map(codes => String.fromCharCode(...codes))
    .join('|')})$`,
);

const GAMBLING_HOST_COMPOUND_RE =
  /(?:casino|sportsbook|gambl|poker|roulette|blackjack|baccarat|lottery|lotto|plinko|jackpot|parlay|betting|wager|predict|igaming|dice)/i;

const GAMBLING_URL_PATH_RE =
  /(?:^|\/)(?:casino|casinos|sportsbook|betting|bets|bet|poker|slots|roulette|blackjack|baccarat|lottery|lotto|wager|wagering|parlay|parlays|gamble|gambling|gamblefi|prediction|predictions|prediction-market|prediction-markets)(?:\/|$)/i;

const TELEGRAM_HOSTS = new Set(['t.me', 'telegram.me']);

const SOCIAL_OR_QUEST_HOSTS: ReadonlySet<string> = new Set([
  'x.com',
  'twitter.com',
  't.me',
  'telegram.me',
  'galxe.com',
  'app.galxe.com',
  'zealy.io',
  'guild.xyz',
  'discord.gg',
]);

const GAMBLING_NAME_WORD_RE =
  /\b(?:bet|bets|betting|casino|casinos|gambl(?:e|er|ers|ing)|gamblefi|igaming|i-gaming|poker|slots?|roulette|blackjack|baccarat|craps|keno|plinko|sportsbook|sportsbooks|bookmaker|bookmakers|bookie|bookies|wager|wagers|wagering|lottery|lotteries|lotto|jackpot|jackpots|sweepstakes?|parlay|parlays|parimutuel|predict|predictions?)\b/i;

const GAMBLING_CAMEL_BET_RE = /^Bet[A-Z0-9]/;

export const GAMBLING_TEXT_RE =
  /\b(?:casino|casinos|gambl(?:e|er|ers|ing)|gamblefi|igaming|i-gaming|sportsbook|sportsbooks|bookmaker|bookmakers|bookie|bookies|wager|wagers|wagering|slot\s+machines?|(?:online|crypto|web3|casino)\s+slots?|slots\s+and\s+(?:roulette|blackjack|poker)|(?:casino|crypto|live|online|gambl\w*|deposit|bonus|prize)\s+(?:roulette|blackjack|baccarat|craps|keno|plinko)|crash\s+game|dice\s+game|(?:online|crypto|web3)\s+poker|texas\s+hold['\u2019]?em|live\s+dealers?|provably\s+fair|rakeback|(?:first\s+)?deposit\s+bonus|house\s+edge|jackpot|jackpots|sweepstakes?|parlay|parlays|parimutuel|punter|punters|betting|place\s+(?:a\s+)?bets?|(?:sports|crypto|on-?chain|event|binary)\s+bets?|bet[- ]to[- ]earn|bet\s+on\s+(?:sports|crypto|events|outcomes|matches|games|politics)|lottery|lotteries|lotto|powerball|prediction\s+markets?|predictions?\s+market|predict[- ]to[- ]earn|world\s+cup\s+predict(?:\s+arena)?|coinbase\s+predict|kairos\s+predictions|polymarket|kalshi|rollbit|duelbits|roobet|cloudbet|betfury|bitcasino|sportsbet|metawin|gamdom|rainbet|betmode|megadice|luckyblock|coinpoker|zkasino|azuro|predict\.fun|worm\.wtf|yeet\s+casino)\b/i;

// "No deposits. No wagering. Just rewards." \u2014 a negated gambling mention is an
// explicit NOT-gambling statement. Strip those clauses before matching so pure
// giveaways are not eaten by the bare-word rules. Unnegated phrasings
// ('Wager to earn', 'wager $50 on sportsbook') still match.
const GAMBLING_NEGATION_RE =
  /\bno\s+(?:\w+\s+){0,2}(?:wager\w*|deposits?|bets?|buy[- ]?ins?|house\s+edge)\b/gi;

function isMyAgeTimeTower(text: string): boolean {
  return /\btime\s+tower\b/i.test(text) && /\bmy\s+age\b|@(?:appmyage|myageapp)\b|\$AGE\b/i.test(text);
}

// A price forecast/model is not a game. Match the activity, not 'predict' in isolation.
const PRICE_PREDICTION_PLAY_RE =
  /\b(?:price[- ]prediction\s+(?:mini[- ]?)?games?|(?:crypto|token|coin)\s+price[- ]prediction\s+contests?|play(?:ing)?\s+(?:(?:a|the)\s+)?(?:(?:crypto|token|coin)\s+)?price[- ]prediction\s+(?:activit(?:y|ies)|contests?|challenges?)|predict\s+prices?\s+(?:(?:to|and)\s+(?:win|earn)|(?:and|or)\s+lucky\s+spins?)|lucky\s+spins?\s+(?:and|or)\s+predict\s+prices?)\b/i;

function isRewardedPricePredictionGame(text: string): boolean {
  return (
    /\bprediction\s+games?\b/i.test(text) &&
    /\b(?:price\s+lines?|moving\s+prices?)\b/i.test(text) &&
    /\b(?:rewards?|prizes?|leaderboards?)\b/i.test(text)
  );
}

const RANDOM_DRAW_RE =
  /\b(?:gacha(?:\s+(?:draws?|pulls?|spins?|packs?))?|lucky\s+(?:draws?|spins?)|prize\s+draws?|raffle(?:\s+draws?)?|random\s+(?:draws?|raffle|giveaway|lottery))\b/i;

const PAID_DRAW_CONDITION_RE =
  /\b(?:perps?|perpetuals?|trading\s+(?:volume|championship|competition|contest|fees?)|trade\s+volume|paid\s+(?:trading|volume|transactions?|entry|entries|gacha|draw|raffle|spin|tickets?|packs?)|deposit(?:s|ing)?\s+\$?\d|\$\d[\d,]*(?:\.\d+)?[kmb]?\s+(?:daily\s+)?(?:trading\s+)?volume|buy\s+(?:tickets?|entries|packs?|spins?)|real\s+(?:usdc|usdt|money)|minimum\s+(?:trade|deposit|spend|volume))\b/i;

// A spend requirement beside a draw can use branded app points or ordinary
// currency. Parse the complete amount (including decimals); do not mistake
// elapsed time, task counts or a zero price for an entry fee.
const NON_PAYMENT_UNITS_RE =
  /^(?:s|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|steps?|tasks?|actions?|clicks?|questions?|sessions?|attempts?|transactions?|posts?|messages?)$/i;

function hasPaidDrawCondition(text: string): boolean {
  if (PAID_DRAW_CONDITION_RE.test(text)) return true;
  const spends = text.matchAll(/\bspend\s+(\$?)\s*(\d[\d,]*(?:\.\d+)?)(?!\d|[.,]\d)(?:\s+(\$?[a-z][a-z0-9_-]*))?\b/gi);
  for (const [, dollars, amount, unit] of spends) {
    if (Number(amount.replace(/,/g, '')) > 0 && (dollars || !unit || !NON_PAYMENT_UNITS_RE.test(unit))) return true;
  }
  return false;
}

const CASH_GACHA_DRAW_RE = /\$\d[\d,]*(?:\.\d+)?[kmb]?\s+gacha(?:\s+draws?)?\b/i;

// Bind the price to the pack the user drew *on*, not to a prize they might
// win. A voucher can cost zero today but require paid draws in the past.
const PRICED_PACK_DRAW_RE =
  /\b(?:[1-9]\d*|a|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:draws?|pulls?|spins?)\s+(?:on|from|using)\s+(?:(?:a|an|the)\s+)?\$\s*(\d[\d,]*(?:\.\d+)?)\s+(?:[\w-]+\s+){0,3}packs?\b/gi;

function hasPricedPackDraw(text: string): boolean {
  for (const match of text.matchAll(PRICED_PACK_DRAW_RE)) {
    if (!(Number(match[1].replace(/,/g, '')) > 0)) continue;
    // Handle 'three free draws' by grammar above, plus explicit nearby
    // negation/fee waivers; do not let a *later* free voucher negate the fee.
    const before = text.slice(Math.max(0, match.index - 72), match.index);
    const end = match.index + match[0].length;
    const after = text.slice(end, end + 64);
    if (/\b(?:free|complimentary)\s*$/i.test(before)) continue;
    if (/\b(?:no need (?:for|to)|not (?:need|required) to|(?:do not|don['’]t) have to|without|never|did not|didn['’]t)\s+(?:(?:complet(?:e|ing)|mak(?:e|ing)|doing)\s+)?(?:at least\s+)?$/i.test(before)) continue;
    if (/^\s*,?\s*(?:(?:are|were|is)\s+(?:not required|optional|free|complimentary)|for free|at no cost)\b/i.test(after)) continue;
    // A standalone, immediate entry-fee waiver applies to the draws. Do not
    // treat "no payment required to claim the voucher" as a waiver of draws.
    if (/^\s*[,;]?\s*(?:with\s+)?no\s+(?:purchase|payment|(?:entry\s+)?fees?)\s+(?:required|necessary)(?=\s*(?:[.!?,;]|$)|\s*\r?\n)/i.test(after)) continue;
    return true;
  }
  return false;
}

const TRIA_GRAND_PRIX_RE = /\btria\s+grand\s+prix\b/i;

function isPaidRandomDrawText(text: string): boolean {
  if (TRIA_GRAND_PRIX_RE.test(text)) return true;
  if (CASH_GACHA_DRAW_RE.test(text) || hasPricedPackDraw(text)) return true;
  return RANDOM_DRAW_RE.test(text) && hasPaidDrawCondition(text);
}

/**
 * Counts how many separate lines of a text match the gambling vocabulary.
 * Digest posts (16+ drops per message) need line-level attribution so a
 * single listed prediction market does not void the whole roundup.
 */
export function countGamblingTextLines(text?: string | null): number {
  if (!text) return 0;
  let count = 0;
  for (const line of text.split(/\r?\n|(?=\u00b7)/)) {
    if (line && isGamblingText(line)) count += 1;
  }
  return count;
}

/**
 * Whole-post gambling verdict that is digest-aware: a LONG text (>600 chars)
 * is only gambling when its identity or opening identifies a gambling
 * product or when 2+ separate lines carry gambling vocabulary. Short posts
 * keep the strict whole-text verdict.
 */
export function isGamblingPostDigestAware(input: GamblingPostInput): boolean {
  const whole = isGamblingPost(input);
  if (!whole || !input.text || input.text.length <= 600) return whole;
  if (isGamblingPost({ project: input.project, domain: input.domain, text: '', urls: input.urls })) return true;
  // Time Tower announcements can be long. A match in the opening line
  // identifies the subject, while a mention inside a roundup counts as one line.
  const [headline = '', nextLine = ''] = input.text.trimStart().split(/\r?\n\s*/, 2);
  if (isMyAgeTimeTower(headline)) return true;
  // A campaign can put the reward in its headline and the rules in the next line.
  const roundupHeadline = /\b(?:roundups?|round[ -]ups?|digests?|recaps?)\b/i.test(headline);
  const listEntry = /^(?:\d+[.)](?:\s|$)|[-*]\s|[•·▪])/u;
  if (!roundupHeadline && !listEntry.test(headline) && !listEntry.test(nextLine) &&
      isRewardedPricePredictionGame(`${headline}\n${nextLine}`)) return true;
  // Offers may put the giveaway in the headline and prior paid-entry rules
  // in the third paragraph. Do not elevate one item in a multi-project list.
  const opening = input.text.trimStart().split(/\r?\n\s*/, 3);
  if (!roundupHeadline && !opening.some(line => listEntry.test(line)) &&
      opening.some(hasPricedPackDraw)) return true;
  return countGamblingTextLines(input.text) >= 2;
}

function normalizeKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function stripParenthetical(raw: string): string {
  return raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseUrlLenient(raw?: string | null): URL | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    if (/^https?:\/\//i.test(trimmed)) return new URL(trimmed);
    if (/^[a-z0-9](?:[a-z0-9-]*\.)+[a-z]{2,}(?:[/?#].*)?$/i.test(trimmed)) {
      return new URL(`https://${trimmed}`);
    }
    return null;
  } catch {
    return null;
  }
}

function extractHostname(raw?: string | null): string | null {
  if (!raw) return null;
  const parsed = parseUrlLenient(raw);
  if (parsed?.hostname) {
    return parsed.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '') || null;
  }
  const trimmed = raw.trim().toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(trimmed)) return trimmed;
  return null;
}

function isGamblingBetSuffixToken(lowerToken: string): boolean {
  if (lowerToken.length < 5) return false;
  if (SAFE_BET_SUFFIX_WORDS.has(lowerToken)) return false;
  return /^[a-z0-9]{2,}bets?$/.test(lowerToken);
}

/**
 * True when a hostname or URL belongs to a known gambling, casino, sportsbook,
 * lottery, or prediction-market betting domain, TLD, or subdomain.
 */
export function isGamblingDomain(hostOrUrl?: string | null): boolean {
  const host = extractHostname(hostOrUrl);
  if (!host) return false;

  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return false;

  const tld = labels[labels.length - 1];
  if (GAMBLING_TLDS.has(tld)) return true;

  for (let i = 0; i < labels.length - 1; i++) {
    const label = labels[i];
    if (GAMBLING_SUBDOMAIN_LABELS.has(label)) return true;
    if (GAMBLING_HOST_COMPOUND_RE.test(label)) return true;
    if (isGamblingBetSuffixToken(label)) return true;
  }

  for (let i = 0; i <= labels.length - 2; i++) {
    const candidate = labels.slice(i).join('.');
    if (GAMBLING_DOMAINS.has(candidate)) return true;
  }

  return false;
}

/**
 * True when a URL points to a gambling domain OR a gambling/betting/prediction
 * subpath (e.g. `coinbase.com/predictions`, `jup.ag/prediction`, `x.com/Polymarket/...`).
 */
export function isGamblingTaskUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  if (isGamblingDomain(rawUrl)) return true;

  const parsed = parseUrlLenient(rawUrl);
  if (!parsed) return false;

  // Apply the same classification to encoded segments and SPA hash routes.
  // Ordinary document anchors and query values are not route paths.
  const decodeRoute = (route: string) => route.split('/').map(segment => {
    try { return decodeURIComponent(segment); } catch { return segment; }
  }).join('/');
  const pathname = decodeRoute(parsed.pathname);
  const hashPath = parsed.hash.match(/^#!?(\/[^?]*)/)?.[1];
  if (GAMBLING_URL_PATH_RE.test(pathname) || (hashPath && GAMBLING_URL_PATH_RE.test(decodeRoute(hashPath)))) return true;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  // Verified real-USDC, randomized Jupiter pack with a USDC buyback. Do not
  // treat all collectible packs (especially free and testnet packs) as bets.
  if (host === 'jup.ag' && /^\/gacha\/packs\/ejup_poke_25\/?$/i.test(pathname)) return true;
  // Verified paid-volume ($10k/day trading) randomized Gacha championship.
  // Keep ordinary Tria waitlist/app URLs allowed.
  if (host === 'join.tria.so' && /^\/grandprix(?:\/|$)/i.test(pathname)) return true;
  if (host === 'help.tria.so' && /tria-grand-prix/i.test(pathname)) return true;
  if (SOCIAL_OR_QUEST_HOSTS.has(host)) {
    const segments = pathname.split('/').filter(Boolean);
    const slug =
      (host === 'galxe.com' || host === 'app.galxe.com') && segments[0]?.toLowerCase() === 'quest'
        ? segments[1]
        : (host === 'zealy.io' && segments[0]?.toLowerCase() === 'cw') ||
            (TELEGRAM_HOSTS.has(host) && segments[0]?.toLowerCase() === 's')
          ? segments[1]
          : segments[0];
    if (slug) {
      const slugNorm = normalizeKey(slug);
      if (GAMBLING_PROJECT_KEYS.has(slugNorm) || GAMBLING_HOST_COMPOUND_RE.test(slug)) {
        return true;
      }
    }
  }

  return false;
}

export function isGamblingCategory(category?: string | null): boolean {
  if (!category) return false;
  const trimmed = category.trim();
  if (!trimmed) return false;
  if (GAMBLING_CATEGORIES.has(trimmed.toLowerCase())) return true;
  if (GAMBLING_CJK_CATEGORY_RE.test(trimmed)) return true;
  return isGamblingText(trimmed);
}

export function isGamblingText(text?: string | null): boolean {
  if (!text) return false;
  // A negated mention ("no wagering", "no deposits") states the opposite of a
  // gambling promo — strip those clauses before matching.
  const stripped = text.replace(GAMBLING_NEGATION_RE, ' ');
  return (
    GAMBLING_TEXT_RE.test(stripped) ||
    PRICE_PREDICTION_PLAY_RE.test(stripped) ||
    isRewardedPricePredictionGame(stripped) ||
    GAMBLING_CJK_RE.test(stripped) ||
    isMyAgeTimeTower(stripped) ||
    isPaidRandomDrawText(stripped)
  );
}

export function isGamblingProjectName(name?: string | null): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;

  if (GAMBLING_CJK_RE.test(trimmed)) return true;

  const stripped = stripParenthetical(trimmed);
  for (const variant of [trimmed, stripped]) {
    const key = normalizeKey(variant);
    if (key && GAMBLING_PROJECT_KEYS.has(key)) return true;
    if (GAMBLING_NAME_WORD_RE.test(variant)) return true;
  }

  // Catch compound brand names like `SolBet`, `BetFury`, `MegaCasino`, `PredictFun`.
  const tokens = trimmed.split(/[^A-Za-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (GAMBLING_HOST_COMPOUND_RE.test(lower)) return true;
    if (GAMBLING_CAMEL_BET_RE.test(token)) return true;
    if (isGamblingBetSuffixToken(lower)) return true;
  }

  return false;
}

export function isGamblingSourceHandle(raw?: string | null): boolean {
  if (!raw) return false;
  const handle = raw.replace(/^[a-z]+:/i, '').replace(/^@/, '');
  return isGamblingProjectName(handle) || isGamblingProjectName(handle.replaceAll('_', ' '));
}

export function isGamblingTask(task: Pick<CardTask, 'title' | 'type' | 'url'> & Partial<Pick<CardTask, 'cost'>>): boolean {
  if ((task.cost ?? 0) > 0 && normalizeTaskSelection(task.title) === 'gacha' && extractHostname(task.url) === 'jup.ag') return true;
  if (task.type?.trim().toLowerCase() === 'predictions') return true;
  if (isGamblingTaskUrl(task.url)) return true;
  if (isGamblingText(task.title)) return true;
  return false;
}

/**
 * True when an airdrop card represents a gambling, casino, sportsbook, lottery,
 * or prediction-market betting project as a whole.
 */
export function isGamblingCard(card: Card): boolean {
  if (isGamblingProjectName(card.n)) return true;
  if (isGamblingDomain(card.url)) return true;
  if ([card.img, card.ogImage, card.opportunity?.officialUrl, card.opportunity?.evidenceUrl, card.opportunity?.sourcePost]
    .some(isGamblingTaskUrl)) return true;
  if (card.best?.ty?.trim().toLowerCase() === 'predictions') return true;
  if (card.taskTypes && card.taskTypes.length > 0 && card.taskTypes.every(t => t.trim().toLowerCase() === 'predictions')) {
    return true;
  }
  if (isGamblingText(card.description)) return true;

  if (card.tasks && card.tasks.length > 0) {
    if (card.tasks.some(t => isGamblingDomain(t.url))) return true;
    if (card.tasks.every(t => isGamblingTask(t))) return true;
  } else {
    if (isGamblingTaskUrl(card.url)) return true;
    if (isGamblingText(card.best?.n)) return true;
  }

  return false;
}

function normalizeTaskSelection(value?: string | null): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isClosedTaskStatus(status?: string): boolean {
  return /^(?:closed|ended)$/i.test((status ?? '').trim());
}

function formatTaskCost(cost: number): string {
  return !Number.isFinite(cost) || cost < 0 ? 'Unknown' : cost === 0 ? 'Free' : `$${cost}`;
}

function formatTaskMinutes(timeMinutes: number | null): string {
  return typeof timeMinutes === 'number' && Number.isFinite(timeMinutes) && timeMinutes > 0
    ? `${timeMinutes} min`
    : '—';
}

/**
 * Drops gambling/betting/casino cards completely and strips individual betting /
 * prediction tasks from surviving multi-product cards (e.g. Base, Jupiter).
 */
export function sanitizeAirdropCard(card: Card): Card | null {
  if (isGamblingCard(card)) return null;

  const hasPredictionsType = Boolean(card.taskTypes?.some(t => t.trim().toLowerCase() === 'predictions'));
  const origTasks = card.tasks;

  if (origTasks && origTasks.length > 0) {
    const keptTasks = origTasks.filter(t => !isGamblingTask(t));
    if (keptTasks.length === 0) return null;

    const tasksChanged = keptTasks.length !== origTasks.length;
    const bestTitle = normalizeTaskSelection(card.best.n);
    const bestType = normalizeTaskSelection(card.best.ty);
    const matchesBest = (task: CardTask) =>
      normalizeTaskSelection(task.title) === bestTitle && normalizeTaskSelection(task.type) === bestType;
    // Some imported cards select a paid offer by title/type but link to the
    // provider's generic referral URL. A safe offer can have the same title
    // (e.g. a free pack), so use its cost to disambiguate a retained selection.
    const selectedTaskRemoved = tasksChanged &&
      origTasks.some(task => matchesBest(task) && isGamblingTask(task)) &&
      !keptTasks.some(task => matchesBest(task) &&
        (card.costNum == null ? formatTaskCost(task.cost) === card.best.c : task.cost === card.costNum));
    const urlNeedsReplace = isGamblingTaskUrl(card.url) || selectedTaskRemoved;
    const bestNeedsReplace =
      card.best.ty.trim().toLowerCase() === 'predictions' ||
      isGamblingText(card.best.n) ||
      urlNeedsReplace;

    if (!tasksChanged && !hasPredictionsType && !bestNeedsReplace) {
      return card;
    }

    const openCount = keptTasks.filter(t => !isClosedTaskStatus(t.status)).length;
    const typeSet = new Set<string>();
    for (const t of keptTasks) {
      const ty = t.type?.trim();
      if (ty && ty.toLowerCase() !== 'predictions') typeSet.add(ty);
    }

    let nextBest = card.best;
    let nextCostNum = card.costNum;
    let nextParticipation = card.participation;
    let nextUrl = card.url;

    if (bestNeedsReplace) {
      const candidate = keptTasks.find(t => !isClosedTaskStatus(t.status)) ?? keptTasks[0];
      nextBest = {
        n: candidate.title,
        ty: candidate.type || 'other',
        c: formatTaskCost(candidate.cost),
        m: formatTaskMinutes(candidate.timeMinutes),
      };
      nextCostNum = candidate.cost;
      nextParticipation = candidate.participation;
      if (urlNeedsReplace || !nextUrl) {
        nextUrl = candidate.url ?? null;
      }
    }

    const nextTaskTypes =
      typeSet.size > 0
        ? [...typeSet]
        : nextBest.ty && nextBest.ty.toLowerCase() !== 'predictions'
          ? [nextBest.ty]
          : ['other'];

    return {
      ...card,
      tk: `${openCount}/${keptTasks.length}`,
      best: nextBest,
      costNum: nextCostNum != null && nextCostNum >= 0 ? nextCostNum : undefined,
      ...(bestNeedsReplace && { participation: nextParticipation }),
      taskTypes: nextTaskTypes,
      tasks: keptTasks,
      url: nextUrl,
    };
  }

  if (hasPredictionsType) {
    const nextTypes = (card.taskTypes ?? []).filter(t => t.trim().toLowerCase() !== 'predictions');
    if (nextTypes.length === 0) return null;
    return {
      ...card,
      taskTypes: nextTypes,
    };
  }

  return card;
}

export function isGamblingTge(tge: Pick<Tge, 'n' | 't' | 's' | 'url' | 'logo'>): boolean {
  if (isGamblingProjectName(tge.n)) return true;
  if (isGamblingTaskUrl(tge.url) || isGamblingTaskUrl(tge.logo)) return true;
  if (isGamblingText(tge.n) || isGamblingText(tge.s)) return true;
  return false;
}

export interface GamblingPostInput {
  project?: string | null;
  domain?: string | null;
  text?: string | null;
  urls?: readonly (string | null | undefined)[];
}

export function isGamblingPost(input: GamblingPostInput): boolean {
  if (isGamblingProjectName(input.project)) return true;
  if (isGamblingDomain(input.domain)) return true;
  if (input.urls && input.urls.some(u => isGamblingTaskUrl(u))) return true;
  if (isGamblingText(input.text)) return true;
  return false;
}

export function isGamblingFeedItem(
  item: Pick<FeedItem, 'project' | 'domain' | 'summary' | 'links' | 'ogTitle' | 'ogDescription' | 'steps'> &
    Partial<Pick<FeedItem, 'sources' | 'logo' | 'ogImage' | 'cost'>>,
): boolean {
  const combinedText = [item.summary, item.ogTitle, item.ogDescription, ...(item.steps ?? [])]
    .filter(Boolean)
    .join('\n');
  // The normalized cost may hold the entry requirement omitted from the
  // summary and steps. Apply the same condition as raw ingestion.
  if (RANDOM_DRAW_RE.test(combinedText) && item.cost && hasPaidDrawCondition(item.cost)) return true;
  return isGamblingPost({
    project: item.project,
    domain: item.domain,
    text: combinedText,
    urls: [...(item.links ?? []).map(l => l.url), ...(item.sources ?? []).map(s => s.postUrl), item.logo, item.ogImage],
  });
}

/**
 * Hard-filters an entire AirdropFeed: removes gambling/casino/betting cards and
 * TGE entries, strips prediction/betting tasks from surviving multi-product
 * cards, renumbers surviving ranks, and recomputes counts.
 */
export function filterGamblingAirdropFeed(feed: AirdropFeed): AirdropFeed {
  const origCards = Array.isArray(feed.cards) ? feed.cards : [];
  const origTge = Array.isArray(feed.tge) ? feed.tge : [];

  let changed = false;
  const keptCards: Card[] = [];
  for (const card of origCards) {
    const safe = sanitizeAirdropCard(card);
    const clean = safe && normalizeLegacyParticipation(safe);
    if (!clean) {
      changed = true;
      continue;
    }
    if (clean !== card) changed = true;
    keptCards.push(clean);
  }

  const keptTge = origTge.filter(entry => !isGamblingTge(entry));
  if (keptTge.length !== origTge.length) changed = true;

  if (!changed) return feed;

  const rankedCards = keptCards.map((c, idx) => (c.r === idx + 1 ? c : { ...c, r: idx + 1 }));
  return {
    ...feed,
    cards: rankedCards,
    tge: keptTge,
    counts: {
      active: rankedCards.length,
      preToken: rankedCards.filter(c => !c.opportunity && !c.b?.includes('token')).length,
    },
    fetchedAt: feed.fetchedAt,
  };
}

export function filterGamblingFeedItems(items: FeedItem[]): FeedItem[] {
  let changed = false;
  const kept: FeedItem[] = [];
  for (const item of items) {
    if (isGamblingFeedItem(item)) {
      changed = true;
      continue;
    }
    kept.push(item);
  }
  return changed ? kept : items;
}

/**
 * Strict validator for CI, snapshot generation, and GitHub Pages builds.
 * Returns human-readable violation strings; empty array means clean.
 */
export function findGamblingAirdropViolations(feed: AirdropFeed): string[] {
  const violations: string[] = [];
  for (const card of feed.cards ?? []) {
    if (isGamblingCard(card)) {
      violations.push(`airdrops.cards[#${card.r} ${card.n}] matched gambling/betting card filter`);
      continue;
    }
    if (card.best?.ty?.trim().toLowerCase() === 'predictions') {
      violations.push(`airdrops.cards[#${card.r} ${card.n}] has predictions best.ty`);
    }
    if (card.taskTypes?.some(t => t.trim().toLowerCase() === 'predictions')) {
      violations.push(`airdrops.cards[#${card.r} ${card.n}] has predictions in taskTypes`);
    }
    if (isGamblingTaskUrl(card.url)) {
      violations.push(`airdrops.cards[#${card.r} ${card.n}] has gambling/betting url ${card.url}`);
    }
    if (isGamblingText(card.best?.n)) {
      violations.push(`airdrops.cards[#${card.r} ${card.n}] has gambling/betting best.n "${card.best.n}"`);
    }
    for (const task of card.tasks ?? []) {
      if (isGamblingTask(task)) {
        violations.push(`airdrops.cards[#${card.r} ${card.n}] has gambling/betting task "${task.title}" (${task.type})`);
      }
    }
  }

  for (const tge of feed.tge ?? []) {
    if (isGamblingTge(tge)) {
      violations.push(`airdrops.tge[${tge.n}] matched gambling/betting TGE filter`);
    }
  }

  return violations;
}

export function findGamblingFeedViolations(feed: Pick<FeedResponse, 'items'>): string[] {
  const violations: string[] = [];
  for (const item of feed.items ?? []) {
    if (isGamblingFeedItem(item)) {
      violations.push(`feed.items[${item.id} ${item.project}] matched gambling/betting drop filter`);
    }
  }
  return violations;
}

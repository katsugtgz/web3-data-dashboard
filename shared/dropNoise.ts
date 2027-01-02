import type { FeedItem } from './types';
import { isValidDnsHostname } from '../worker/src/lib/url';
import { isWingfoRecapFeedItem, reviewedMixedRecapReason } from './telegramRecap';
import { getRegistrableDomain, isNewsDomain, isPlatformDomain, isRedirectWrapperUrl } from '../worker/src/normalize/domains';

// A personal work order can contain "tasks", "points", schedule dates and a
// blog link. None of those describes an opportunity for feed readers. Match
// the work-order context, not a publisher, project name, or the word "agent".
const PERSONAL_CONTEXT = /\b(?:for me|(?:my|our) (?:past |previous )?(?:chats?|notes?|inbox|files?|schedule|time|writing|reading|assistant|projects?|tasks?)|while i sleep)\b/i;
const WORK_ORDER = /\b(?:routines?|workflows?|prompts?|assistant|every (?:night|morning|day|week|friday)|recurring|on a schedule|nightly|weekly|automate)\b/i;
const EDITORIAL_WORK = /\b(?:meeting agenda|reading list|editorial calendar|writing tasks?|draft (?:an? |the )?(?:newsletter|article|blog post)|summari[sz]e (?:the |my )?(?:meeting|notes|inbox))\b/i;
const ASSISTANT_TEMPLATE = /\b(?:(?:AI|LLM|ChatGPT|Claude|assistant|agent)\s+(?:assistant\s+)?(?:prompt|instructions?|workflow)\b|(?:prompt|instructions?)\s+(?:for|to)\s+(?:an? |your |my )?(?:AI|LLM|ChatGPT|Claude|assistant|agent)\b)/i;
// Keep instructions explaining participation in an actual Web3 activity.
// Loose tags and generic blog URLs are not corroborating evidence.
const PARTICIPATION = /\b(?:join|try|use|run|request|claim|mint|bridge|swap|stake|complete|earn|launch(?:ed|ing)?|(?:is |now )?live)\b[^.!?\n]{0,70}\b(?:testnet|devnet|faucet|test tokens?|airdrop|NFTs?|validator|on[- ]chain quests?|staking rewards?)\b|\b(?:testnet|devnet|airdrop|faucet|validator rewards?)\b[^.!?\n]{0,55}\b(?:live|opens?|available|earn|claim|join|submit|deploy|request)\b/i;
const OFFER_LANGUAGE = /\b(?:free (?:trial|credits?|plan|subscription)|student (?:plan|offer|discount)|education (?:grant|offer)|free for students)\b/i;

// Waitlists, quests and points also apply to productivity apps. A software
// announcement with a concrete public enrollment is not a private work order.
// Match opportunity context and the destination, not the brand's spelling.
const WEB3_TECH = /\b(?:ERC[- ]?\d{2,6}|EIP[- ]?\d{2,6}|smart contracts?|on (?:Base|Ethereum|Solana|Arbitrum|Optimism|BNB Chain|Polygon|Sui|Aptos|Starknet|zkSync|Avalanche|Monad))\b/i;
const WEB3_CONTEXT = /\b(?:web3|on[- ]?chain|blockchain|crypto(?:currency)?|protocol points)\b/i;
const WAITLIST_ACTION = /\b(?:join|apply for|sign up for|register for)\s+(?:(?:the|our|a|an|public|free|beta|early[ -]access)\s+){0,4}(?:waitlist|allowlist|whitelist)\b|\b(?:waitlist|allowlist|whitelist)\s+(?:(?:is|now)\s+){0,2}open\b/i;
const BETA_ACTION = /\b(?:join|apply for|sign up for|register for)\s+(?:(?:the|our|a|an|public|free)\s+){0,3}(?:beta|early access)\b|\b(?:beta|early access)\s+registration\s+(?:(?:is|now)\s+){0,2}open\b/i;
const QUEST_ACTION = /\b(?:join|complete|start)\s+(?:(?:the|our|new|onboarding|daily)\s+){0,2}quests?\b|\bearn\s+(?:(?:protocol|ecosystem|on[- ]chain)\s+)?points\b/i;
// Private requests to work on the author's own notes, past chats, or schedule
// cannot be made public opportunities merely by adding campaign vocabulary.
const PRIVATE_REQUEST = /\b(?:for me|while i sleep|my (?:notes?|inbox|schedule|writing|reading|tasks?)|(?:my|our) (?:past |previous )?chats?)\b/i;

function hasWeb3Campaign(text: string, urls: readonly string[]): boolean {
  const prose = text.replace(/https?:\/\/[^\s<>"']+/gi, '').replace(/#[\w]+/g, '');
  if (PRIVATE_REQUEST.test(prose) || EDITORIAL_WORK.test(prose)) return false;
  const specificWeb3Scope = WEB3_TECH.test(prose);
  if (!specificWeb3Scope && !WEB3_CONTEXT.test(prose)) return false;
  const waitlist = WAITLIST_ACTION.test(prose);
  const beta = BETA_ACTION.test(prose);
  const quest = QUEST_ACTION.test(prose);
  // Preserve explicit linkless public beta enrollment tied to a network or
  // technical standard; a generic "#Web3" tag and "points" cannot do so.
  if (specificWeb3Scope && /\bpublic beta\b/i.test(prose) && (waitlist || beta)) return true;
  return urls.some(raw => {
    const domain = getRegistrableDomain(raw);
    if (!domain || isPlatformDomain(domain) || isNewsDomain(domain)) return false;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
      if (url.username || url.password || isRedirectWrapperUrl(url)) return false;
      return (waitlist && /\/(?:waitlist|allowlist|whitelist)(?:\/|$)/i.test(url.pathname)) ||
        (beta && /\/(?:signup|sign-up|register|beta|early-access|apply)(?:\/|$)/i.test(url.pathname)) ||
        (quest && /\/(?:quests?|points|campaigns?)(?:\/|$)/i.test(url.pathname));
    } catch {
      return false;
    }
  });
}

function isPersonalWorkflow(text: string, urls: readonly string[]): boolean {
  const workOrder = WORK_ORDER.test(text) && (PERSONAL_CONTEXT.test(text) || EDITORIAL_WORK.test(text));
  if (!workOrder && !ASSISTANT_TEMPLATE.test(text)) return false;
  if (PARTICIPATION.test(text) || hasWeb3Campaign(text, urls)) return false;
  // Editorial software offers remain in scope; a mention of a paid tool or
  // its marketing homepage alone is not an offer.
  return !(urls.length > 0 && text.split(/[.!?\n]+/).some(sentence =>
    OFFER_LANGUAGE.test(sentence) && /\b(?:apply|claim|activate|redeem|get|available|offer(?:s|ed)?|includes?|eligible|sign up)\b/i.test(sentence),
  ));
}

// Concrete content families observed in the public feed at the Jan 1 audit.
// An independent Web3 action wins over these narrow consumer/commentary
// patterns: announcements can lead with a greeting or include an AI benefit.
function hasIndependentCampaign(text: string, urls: readonly string[]): boolean {
  const prose = text.replace(/https?:\/\/[^\s<>"']+/gi, '').replace(/#[\w]+/g, '');
  return PARTICIPATION.test(prose) || hasWeb3Campaign(prose, urls) ||
    ((WEB3_TECH.test(prose) || WEB3_CONTEXT.test(prose)) &&
      (WAITLIST_ACTION.test(prose) || BETA_ACTION.test(prose) || QUEST_ACTION.test(prose)));
}

export type NoiseTextOrigin = 'public-summary' | 'captured-source';

function auditedNonWeb3Reason(text: string, urls: readonly string[], sourceComplete: boolean): string | null {
  let reason: string | null = null;
  // Explicit consumer AI subscription/service-credit promotions, not broad
  // brand/AI matching. Preserve generic offers and actual Web3 campaigns.
  const codingCreditPromo = /\b(?:free\s+(?:\$[\d,.]+\s+)?(?:Devin Cloud\s+)?credits?|credits?\s+for\s+free)\b/i.test(text) &&
    /\b(?:coding\s+AI\s+models?|AI\s+coding\s+models?|Devin Cloud credits?)\b/i.test(text) &&
    /\b(?:sign\s+in\s+with\s+Google|no billing required|ChatGPT Plus|repost this on Muse)\b/i.test(text);
  const consumerSubscription = /\b(?:Google AI Pro|Gemini Plus)\b/i.test(text) &&
    /\bfree\b/i.test(text) &&
    /\b(?:eligible (?:Xiaomi|ASUS) devices|months? of Google AI Pro|[\d.]+\s*TB of storage|Google One pages)\b/i.test(text);
  if (codingCreditPromo || consumerSubscription) reason = 'consumer-ai-promo';

  // No domain or publisher blacklist: the observed joke explicitly describes
  // a prayer service as a fake reward/registration, rather than a token offer.
  if (!reason && /\b(?:jumatan|shaf depan jumatan)\b/i.test(text) &&
      /\bpahala\s+for\s+muslim\b/i.test(text) &&
      /\bregister\s*:\s*masjid\b/i.test(text) &&
      /\b(?:wudhu|sholat|khutbah)\b/i.test(text)) reason = 'participation-parody';

  // Local official-site directory masquerading as a project; require the
  // explicit list header and multiple ministry labels. A real government
  // blockchain/testnet campaign remains eligible.
  if (!reason && /^\s*website\s+resmi\s*:/i.test(text) &&
      new Set((text.match(/\b(?:kemenhut|kemendikti|kemenkes|kemendikdasmen|kemenag|bpkp)\b/gi) ?? [])
        .map(x => x.toLowerCase())).size >= 3) reason = 'government-directory';

  // Bare seasonal greetings can mention generic "airdrops"/"whitelist"
  // without an offer. Do not suppress linked recaps, or a clear new
  // enrollment/claim announced without a link.
  // A normalized summary may end at a complete sentence even when clipped.
  // Only evaluate greeting-only from the actual captured post text.
  if (!reason && sourceComplete && !urls.length &&
      /^\s*[\p{Extended_Pictographic}\uFE0F\s]*happy\s+new\s+year\b/iu.test(text) &&
      !WAITLIST_ACTION.test(text) && !BETA_ACTION.test(text) && !QUEST_ACTION.test(text) &&
      !/\b(?:apply(?:\s+for)?|sign\s+up(?:\s+for)?|register(?:\s+for)?|join)\s+(?:(?:the|a|our|this)\s+)?(?:airdrop|campaign|quests?|rewards?\s+program|testnet|waitlist|allowlist|whitelist)\b|\b(?:claim|redeem)\s+(?:(?:your|the|our|these)\s+)?(?:points?|tokens?|test\s+tokens?|rewards?|allocation|airdrop|badge|role)\b/i.test(text) &&
      !/\b(?:register|apply|claim)\s+(?:now|here|your\s+(?:reward|allocation|account)|(?:the|a)\s+(?:reward|airdrop))\b/i.test(text))
    reason = 'greeting-only';
  return reason && !hasIndependentCampaign(text, urls) ? reason : null;
}

// Narrow exclusions for non-rewards, not a project blacklist. A distinct new
// incentive may accompany a migration or release; preserve that evidence.
/** The default is summary-only; callers with an actual captured post must opt in. */
export function nonOpportunityReason(text: string, urls: readonly string[], steps?: readonly string[], origin: NoiseTextOrigin = 'public-summary'): string | null {
  const reviewed = auditedNonWeb3Reason(steps?.length ? [text, ...steps].join('\n') : text, urls, origin === 'captured-source' && !/(?:…|\.{3})\s*$/u.test(text));
  if (reviewed) return reviewed;
  if (isPersonalWorkflow(steps?.length ? [text, ...steps].join('\n') : text, urls)) return 'personal-workflow';
  // Short Indonesian chat invite, not an announcement or a project task.
  if (!urls.length && /^(?:sp|siapa|sapa)\s+(?:(?:yg|yang)\s+)?(?:mau|mo|pengen)\s+(?:garap|ngerjain)\s+(?:airdrop|testnet)(?:\s+(?:lg|lagi|bareng|nih))*[?.!\s]*$/i.test(text.trim()))
    return 'participation-chatter';
  if (/^(?:hehe|haha|wkwk)[.!\s\p{Extended_Pictographic}\uFE0F]*$/iu.test(text.trim())) return 'participation-chatter';
  if (!urls.length && /^siap(?:[- ]siap|2)\s+adu\s+cut[.!?\s\p{Extended_Pictographic}]*$/iu.test(text.trim()))
    return 'participation-chatter';
  if (/\b(?:price[- ]based prediction polls?|price prediction contests?|prediction markets?)\b/i.test(text))
    return 'prediction';
  const extraReward =
    /\b(?:bonus (?:tokens?|airdrop)|additional (?:rewards?|tokens?)|new (?:reward pool|airdrop campaign))\b/i.test(
      text,
    );
  if (
    !extraReward &&
    /\b1\s*[:/]\s*1\b/.test(text) &&
    (/\bmigrat(?:e|ing|ion)\b/i.test(text) || urls.some((u) => /\/migrat(?:e|ion)(?:[/?#]|$)/i.test(u)))
  )
    return 'asset-migration';
  if (
    /\b(?:credits?|codes?|subscription)\b/i.test(text) &&
    urls.length &&
    urls.every(
      (u) =>
        /^https?:\/\/(?:t\.me|telegram\.me)\//i.test(u) || /^https:\/\/chromewebstore\.google\.com\/detail\//i.test(u),
    ) &&
    urls.some((u) => /[?&]start=(?:ref[_-]|r_)/i.test(u))
  )
    return 'unverified-referral';
  if (
    !extraReward &&
    /\bv?\d+\.\d+(?:\.\d+)?\s+(?:is live|release notes)\b/i.test(text) &&
    /\b(?:feed filters|release notes|bug fixes)\b/i.test(text) &&
    !/\b(?:claim now|new quest|join the waitlist|free mint)\b/i.test(text)
  )
    return 'release-notes';
  return null;
}
const reviewedNoise = new Set([
  'https://t.me/airdropfind/130117',
  'https://t.me/knto_alpha/100',
  'https://t.me/uangdrop/46502',
  'https://t.me/airdropalphs/2768',
  'https://t.me/infomindao/42169',
]);
function isDropNoise(item: FeedItem, origin: NoiseTextOrigin): boolean {
  const sources = item.sources ?? [];
  return (
    isWingfoRecapFeedItem(item) ||
    !!reviewedMixedRecapReason(item) ||
    // Only a public label with no action evidence; leave the raw source intact.
    (!item.links?.length && !item.steps?.length && !item.domain?.trim() &&
      (item.taskTypes ?? []).every(t => t === 'other') &&
      /^post from @[a-z0-9_]{1,64}:\s*other\s*$/i.test(item.summary ?? '')) ||
    (sources.length > 0 && sources.every((s) => reviewedNoise.has(s.postUrl))) ||
    !!nonOpportunityReason(
      item.summary ?? '',
      (item.links ?? []).map((l) => l.url),
      item.steps,
      origin,
    )
  );
}

/** Read-time summaries do not establish the lack of omitted source content. */
export function isPublicDropNoise(item: FeedItem): boolean {
  // Old stored rows may predate strict hostname validation. Quarantine an
  // invalid project identity rather than guessing the intended destination.
  return (!!item.domain && !isValidDnsHostname(item.domain)) || isDropNoise(item, 'public-summary');
}

/** Use only for a source's own captured body, not any aggregate summary. */
export function isCapturedSourceNoise(item: FeedItem): boolean {
  return isDropNoise(item, 'captured-source');
}

export const DIGEST_RE =
  /\bToday['\u2019]s Newsletter\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\s+Rollup\b|\bWeekly\s+(?:Recap|Digest|Roundup|Rollup)\b|\bdaily roundup\b/i;

import type { FeedItem } from './types';
import { isWingfoRecapFeedItem } from './telegramRecap';

// Narrow exclusions for non-rewards, not a project blacklist. A distinct new
// incentive may accompany a migration or release; preserve that evidence.
export function nonOpportunityReason(text: string, urls: readonly string[]): string | null {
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
export function isPublicDropNoise(item: FeedItem): boolean {
  const sources = item.sources ?? [];
  return (
    isWingfoRecapFeedItem(item) ||
    (sources.length > 0 && sources.every((s) => reviewedNoise.has(s.postUrl))) ||
    !!nonOpportunityReason(
      item.summary ?? '',
      (item.links ?? []).map((l) => l.url),
    )
  );
}

export const DIGEST_RE =
  /\bToday['\u2019]s Newsletter\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\s+Rollup\b|\bWeekly\s+(?:Recap|Digest|Roundup|Rollup)\b|\bdaily roundup\b/i;

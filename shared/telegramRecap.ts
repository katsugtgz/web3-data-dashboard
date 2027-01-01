import type { FeedItem } from './types';

const WINGFO_CHANNEL = 'infomindao';
const WINGFO_TITLE = /^\s*AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON\b/i;
const WINGFO_SOURCE = /^https:\/\/t\.me\/infomindao\/[1-9]\d*$/i;

export function isWingfoRecap(text: string, handle: string): boolean {
  return handle.toLowerCase() === WINGFO_CHANNEL && WINGFO_TITLE.test(text);
}

export function isWingfoRecapFeedItem(item: Pick<FeedItem, 'sources' | 'summary'>): boolean {
  const sources = item.sources ?? [];
  return sources.length > 0 && WINGFO_TITLE.test(item.summary ?? '') &&
    sources.every(source => source.platform === 'telegram' && WINGFO_SOURCE.test(source.postUrl));
}


export const MAX_RECAP_CHILDREN = 20;

/** A public message permalink, never a channel home, invite, query, private chat or arbitrary URL. */
export function telegramMessageReference(raw: string): { handle: string; msgId: string; url: string } | null {
  // Match the original spelling before URL parsing can normalize dot segments.
  // Telegram autolinks can be HTTP; serialize known message paths as HTTPS only.
  const m = /^https?:\/\/t\.me\/(?:s\/)?([a-z][a-z0-9_]{3,31})\/([1-9]\d{0,15})\/?$/i.exec(raw);
  if (!m || !Number.isSafeInteger(Number(m[2]))) return null;
  const handle = m[1].toLowerCase(), msgId = m[2];
  if (['joinchat', 'share', 'addstickers', 'addlist', 'addemoji', 'addtheme', 'setlanguage', 'confirmphone', 'proxy', 'login', 'socks', 'iv', 'giftcode', 'invoice', 'boost', 'contact', 'premium_multigift', 'resolve'].includes(handle)) return null;
  return { handle, msgId, url: `https://t.me/${handle}/${msgId}` };
}

/** Explicit directory titles only. A title alone is not enough to suppress a post. */
export function isLinkedRecapHeading(line: string): boolean {
  return /^\s*(?:[\p{Extended_Pictographic}\p{Emoji_Presentation}]\uFE0F?\s*)*(?:(?:(?:daily|weekly|monthly|today['’]s|latest)\s+(?:web3\s+)?(?:airdrops?\s+)?(?:recap|roundup|round-up|digest|rollup))|(?:airdrops?\s+(?:today|recap|roundup|round-up|digest|rollup))|(?:(?:list|recap|roundup|summary)\s+airdrops?(?:\s+pegasus ecosystem)?))\s*[:!]?\s*$/iu.test(line);
}

// Reviewed public snapshot evidence (2026-12-31; retained as an offline fixture).
// This is deliberately an exact, reversible projection gate, not a general
// project/source blacklist and not evidence of a currently live recurrence.
interface ReviewedMixedRecap {
  project: string;
  sourceCount: number;
  markers: readonly string[];
  sources: readonly string[];
}
const reviewedMixedRecaps: Readonly<Record<string,ReviewedMixedRecap>> = {
  '3f63a1d44258299083d3f53b315bc2fb89775a97': {
    project: "ForecastFDN", sourceCount: 1,
    markers: ["Here are 25 things that launched", "@metricxyz", "@ForecastFDN"],
    sources: [
      "x|base|https://x.com/base/status/2138579970033098919|1798712172000",
    ],
  },
  'e3e2d0f58ea6261a39d3832eb2aa5140f233974f': {
    project: "Airdrop Roundup", sourceCount: 2,
    markers: ["LIST AIRDROP PEGASUS ECOSYSTEM", "$SEAS", "GO BULL WAITLIST"],
    sources: [
      "telegram|pegazusecosystem|https://t.me/pegazusecosystem/104883|1798685117000",
      "telegram|airdropfind|https://t.me/airdropfind/131040|1798573255000",
      "telegram|pegazusecosystem|https://t.me/pegazusecosystem/104839|1798423156000",
    ],
  },
  'f33a2d185c4f3eb52a1c2fd0e2ef807c612ed719': {
    project: "Airdrop Roundup", sourceCount: 2,
    markers: ["Top DeFi news to pay attention to this week", "@protocol_fx", "@ssv_network"],
    sources: [
      "telegram|airdrops_io|https://t.me/airdrops_io/8182|1798646454000",
      "x|airdrops_io|https://x.com/airdrops_io/status/2138303919834955785|1798646356000",
      "x|pinkbrains_io|https://x.com/pinkbrains_io/status/2137478701252235489|1798449609000",
    ],
  },
  '8ed32699d87fb00fb85326db9ba6370a421dbf33': {
    project: "Airdrop Roundup", sourceCount: 1,
    markers: ["AIRDROP TODAY", "QUBERA WAITLIST", "COMBO"],
    sources: [
      "telegram|pemulungairdropid|https://t.me/pemulungairdropid/96330|1798566296000",
    ],
  },
};

/** Exact reason used by both stored/live and fallback read gates; no D1 mutation. */
export function reviewedMixedRecapReason(item: FeedItem): 'reviewed_mixed_recap_index' | null {
  const row = Object.hasOwn(reviewedMixedRecaps,item.id) ? reviewedMixedRecaps[item.id] : undefined;
  if (!row || row.project !== item.project || item.domain || !Array.isArray(item.links) || item.links.length ||
      item.sourceCount !== row.sourceCount || !Array.isArray(item.sources) ||
      item.sources.length !== row.sources.length || typeof item.summary !== 'string') return null;
  const summary = item.summary.toLowerCase();
  if (!row.markers.every(marker => summary.includes(marker.toLowerCase()))) return null;
  if (item.sources.some(s=>!s || typeof s.handle !== 'string' || typeof s.postUrl !== 'string')) return null;
  const keys = item.sources.map(s=>`${s.platform}|${s.handle.toLowerCase()}|${s.postUrl.toLowerCase()}|${s.postedAt}`);
  const keySet = new Set(keys);
  if (keySet.size !== keys.length || !row.sources.every(key=>keySet.has(key))) return null;
  return 'reviewed_mixed_recap_index';
}

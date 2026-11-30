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

import { MARKET_SECTIONS_ORDER } from './constants';
import { isGamblingProjectName, isGamblingTaskUrl, isGamblingText } from './gamblingFilter';
import type { MarketRow, MarketSectionId, MarketsResponse } from './types';

const PUBLIC_IDS: ReadonlySet<string> = new Set(MARKET_SECTIONS_ORDER);

export function isPublicMarketSectionId(id: string): id is Exclude<MarketSectionId, 'predictions'> {
  return PUBLIC_IDS.has(id);
}

export function isPublicSnapshot(key: string): boolean {
  if (key.includes(':chunk:')) return false;
  return !key.startsWith('markets:') || isPublicMarketSectionId(key.slice('markets:'.length));
}

function isPublicMarketRow(row: MarketRow): boolean {
  return Boolean(row) && Array.isArray(row.cells) &&
    !isGamblingTaskUrl(row.href) &&
    !isGamblingTaskUrl(row.icon) &&
    !row.cells.some(cell => typeof cell === 'string' &&
      (isGamblingText(cell) || isGamblingProjectName(cell) || (/^https?:\/\//i.test(cell) && isGamblingTaskUrl(cell))));
}

/** Also guards old live or cached payloads during rolling deployments. */
export function filterPublicMarkets(payload: MarketsResponse): MarketsResponse {
  const sections = payload.sections.filter(section =>
    Boolean(section) && Array.isArray(section.rows) &&
    isPublicMarketSectionId(section.id) &&
    !isGamblingTaskUrl(section.sourceUrl) &&
    !isGamblingText(section.title) && !isGamblingText(section.blurb) &&
    !isGamblingProjectName(section.source),
  ).map(section => {
    const rows = section.rows.filter(isPublicMarketRow);
    return rows.length === section.rows.length ? section : { ...section, rows };
  });
  const sectors = payload.sectors?.filter(sector =>
    !isGamblingProjectName(sector.name) && !isGamblingText(sector.name),
  );
  if (sections.length === payload.sections.length && sections.every((s, i) => s === payload.sections[i]) &&
      sectors?.length === payload.sectors?.length) return payload;
  return { ...payload, sections, ...(sectors ? { sectors } : {}) };
}

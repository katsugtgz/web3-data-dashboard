import { MARKET_SECTIONS_ORDER } from './constants';
import { isGamblingProjectName, isGamblingTaskUrl, isGamblingText } from './gamblingFilter';
import type { MarketRow, MarketSectionId, MarketsResponse } from './types';

const PUBLIC_IDS: ReadonlySet<string> = new Set(MARKET_SECTIONS_ORDER);

export function isPublicMarketSectionId(id: string): id is Exclude<MarketSectionId, 'predictions'> {
  return PUBLIC_IDS.has(id);
}

export function isPublicSnapshot(key: string): boolean {
  if (key.includes(':chunk:') || key.startsWith('meta:')) return false;
  return !key.startsWith('markets:') || isPublicMarketSectionId(key.slice('markets:'.length));
}

interface GithubRepoSignal {
  full_name: string;
  description?: string | null;
  fork?: boolean;
  archived?: boolean;
  stargazers_count: number;
}

const GITHUB_SPAM_HIGH_CONFIDENCE_RE =
  /\b(?:how-to-(?:build|launch|start|create|configure|understand|prepare|get-started-with)-[a-z0-9-]*(?:arbitrage|mev|sniper|flash-?loan|trading|trade|defi)[a-z0-9-]*(?:bot|automation)|compile-and-deploy-arbitrage-bot|wallet-drainer|crypto-drainer|seed-phrase-(?:finder|generator|cracker)|private-key-(?:finder|cracker)|brute-force-wallet)\b/i;

const GITHUB_SPAM_LOW_STAR_BOT_RE =
  /\b(?:arbitrage[-_\s]*bot|mev[-_\s]*bot|sniper[-_\s]*bot|front-?run(?:ning)?[-_\s]*bot|sandwich[-_\s]*bot|flash-?loan[-_\s]*bot|volume[-_\s]*bot|copy[-_\s]*trading[-_\s]*bot|defi[-_\s]*trade[-_\s]*automation)\b/i;

const GITHUB_SPAM_BOT_STAR_EXEMPT = 10;

// Manually verified search false positive: a jobs directory, not airdrop,
// testnet, or protocol tooling. Exact repository identity avoids dropping SDKs.
const GITHUB_OFF_TOPIC_REPOS = new Set(['boerji/awesome-remote-job-scan']);

/** Filters out forks, archived repos, and spam/scam arbitrage-bot template farms. */
export function isSpamGithubRepo(repo: GithubRepoSignal): boolean {
  if (repo.fork || repo.archived) return true;
  const fullName = repo.full_name ?? '';
  if (GITHUB_OFF_TOPIC_REPOS.has(fullName.toLowerCase())) return true;
  const repoSlug = fullName.includes('/') ? fullName.slice(fullName.indexOf('/') + 1) : fullName;
  const text = repo.description ? `${repoSlug} ${repo.description}` : repoSlug;
  if (GITHUB_SPAM_HIGH_CONFIDENCE_RE.test(repoSlug) || GITHUB_SPAM_HIGH_CONFIDENCE_RE.test(text)) {
    return true;
  }
  const stars = typeof repo.stargazers_count === 'number' && Number.isFinite(repo.stargazers_count) ? repo.stargazers_count : 0;
  return stars < GITHUB_SPAM_BOT_STAR_EXEMPT && GITHUB_SPAM_LOW_STAR_BOT_RE.test(text);
}

function isPublicGithubRow(row: MarketRow): boolean {
  const id = typeof row.id === 'string' ? row.id : '';
  const label = typeof row.cells[0] === 'string' ? row.cells[0] : '';
  const fullName = id.includes('/') ? id : label || id;
  const rawStars = row.sortValues?.[2];
  const stars = typeof rawStars === 'number' && Number.isFinite(rawStars)
    ? rawStars
    : Number(String(row.cells[2] ?? '0').replace(/,/g, '')) || 0;
  return !isSpamGithubRepo({ full_name: fullName, stargazers_count: stars });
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
    const rows = section.rows.filter(row => isPublicMarketRow(row) && (section.id !== 'github' || isPublicGithubRow(row)));
    return rows.length === section.rows.length ? section : { ...section, rows };
  });
  const sectors = payload.sectors?.filter(sector =>
    !isGamblingProjectName(sector.name) && !isGamblingText(sector.name),
  );
  if (sections.length === payload.sections.length && sections.every((s, i) => s === payload.sections[i]) &&
      sectors?.length === payload.sectors?.length) return payload;
  return { ...payload, sections, ...(sectors ? { sectors } : {}) };
}

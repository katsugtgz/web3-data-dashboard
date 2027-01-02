import type { TASK_TYPES } from './constants';

export type Grade = 'S' | 'A' | 'B' | 'C';

export type Badge = 'live' | 'token' | 'early' | 'zero' | 'rerun' | 'risk';

export type FitKey = 'zero' | 'multi' | 'small' | 'climber' | 'community' | 'technical';

export interface CardTask {
  /** Best-task provenance retained when merging independently sourced projects. */
  participation?: import('./participation').Participation;
  title: string;
  type: string;
  /** Keep the checklist key assigned before a generic ASSO7878 network label was corrected. */
  legacyType?: 'mainnet';
  status: string;
  cost: number;
  timeMinutes: number | null;
  url: string | null;
  isExclusive?: boolean;
  source?: string;
}

export interface Card {
  participation?: import('./participation').Participation;
  opportunity?: import('./opportunities').Opportunity;
  r: number;
  n: string;
  /** Stable upstream project id (surf): unique storage key for watchlist/done-tasks. */
  id?: string | null;
  chain?: string;
  chains?: string[];
  t: string | null;
  g: Grade;
  b: Badge[];
  x?: string | null;
  img?: string | null;
  f: string;
  raiseNum?: number;
  tk: string;
  h: number;
  u: string;
  /** Unix timestamp in seconds. */
  updatedTs?: number;
  fit: FitKey[];
  best: { n: string; ty: string; c: string; m: string };
  costNum?: number;
  taskTypes?: string[];
  tasks?: CardTask[];
  isStockToken?: boolean;
  riskLabel?: string;
  sc: number;
  sub: [number, number, number | null];
  url: string | null;
  source?: string;
  ogImage?: string | null;
  description?: string;
  tvlUsd?: number;
  apy?: string;
  deadline?: string;
  rewardPool?: string;
  verifiedDomain?: boolean;
}

export interface Tge {
  n: string;
  t: string;
  s: string;
  d: string;
  logo?: string | null;
  tier?: Grade;
  raise?: string;
  url?: string | null;
  source?: string;
}

export interface Tab {
  id: string;
  label: string;
}

export interface Counts {
  active: number;
  preToken: number;
}

export interface AirdropFeed {
  /** Present when the origin retained the previous successful refresh. */
  refreshFailed?: boolean;
  cards: Card[];
  tge: Tge[];
  counts: Counts;
  /** Unix timestamp in milliseconds (Date.now()). */
  fetchedAt: number;
}

/** Includes the retired legacy section id so old snapshots can still be filtered. */
export type MarketSectionId = 'crypto' | 'defi' | 'yields' | 'predictions' | 'trending' | 'github';

export interface MarketRow {
  cells: string[];
  /** Stable row identity (source-native id, e.g. coin id, pool id, repo full name). */
  id?: string;
  /**
   * Sort anchors per column, aligned with `cells` by index. Raw numeric values
   * (exact signed percentages, USD amounts, counts, Unix-ms timestamps) let the
   * frontend sort without guessing from display strings. `null` marks an
   * unsortable/absent value ("—").
   */
  sortValues?: (string | number | null)[];
  chain?: string;
  chains?: string[];
  href?: string;
  /** Authoritative HTTPS logo/avatar URL for the row's primary entity, when available. */
  icon?: string | null;
}

export interface MarketSection {
  id: MarketSectionId;
  title: string;
  blurb: string;
  cols: string[];
  rows: MarketRow[];
  source: string;
  sourceUrl: string;
  fetchedAt: number;
  stale: boolean;
  /** Optional for older Worker and Pages snapshots. */
  refreshFailed?: boolean;
  /** Original provider when this section uses a different source; independent of freshness. */
  fallbackFrom?: string;
}

export interface MarketSector {
  name: string;
  change24h: string;
  marketCap: string;
}

export interface MarketsResponse {
  generatedAt: number;
  sections: MarketSection[];
  sectors?: MarketSector[];
}

export interface HealthSnapshotStatus {
  status?: import('./freshness').Freshness;
  lastAttemptAt?: number | null;
  fetchedAt: number;
  ok: boolean;
  error?: string | null;
}

export interface HealthResponse {
  /** Ingestion availability is independent of snapshot readiness. */
  ingestion?: import('./sourceHealth').SourceIngestionHealth;
  ready?: boolean;
  ok: boolean;
  snapshots: Record<string, HealthSnapshotStatus>;
}

export type TaskType = (typeof TASK_TYPES)[number];

export type RiskLevel = 'ok' | 'warn' | 'risk';

export interface FeedSourceRef {
  platform: 'telegram' | 'x' | 'surf' | 'sheet' | 'feed';
  handle: string;
  postUrl: string;
  postedAt: number;
}

/** On-demand, per-post evidence, never a synthetic cluster-level checklist. */
export interface FeedSourceDetail extends FeedSourceRef {
  status: 'captured' | 'partial' | 'unavailable';
  text?: string;
  steps: string[];
  stepsTruncated: boolean;
  reason?: string;
}

export interface FeedSourceDetailResponse {
  schemaVersion: 1;
  id: string;
  scope: 'displayed-public-references';
  sources: FeedSourceDetail[];
}

export interface FeedItem {
  id: string;
  project: string;
  ticker?: string;
  domain?: string;
  /** Authoritative HTTPS project logo URL enriched from trusted Surf/curated indexes. */
  logo?: string | null;
  chains: string[];
  taskTypes: TaskType[];
  summary: string;
  summarySource?: 'rule' | 'ai';
  links: { url: string; known: boolean }[];
  /** URLs were scoped using per-post project evidence during normalization. */
  linkAttribution?: 'project';
  sources: FeedSourceRef[];
  sourceCount: number;
  score: number;
  risk: { level: RiskLevel; reasons: string[] };
  verifiedDomain?: boolean;
  rewardPool?: string;
  deadline?: string;
  /** Epoch ms when `deadline` passes, resolved from the post time. Absent when the text is too vague to date. */
  deadlineAt?: number;
  cost?: string;
  steps?: string[];
  ogImage?: string | null;
  ogTitle?: string;
  ogDescription?: string;
  tvlUsd?: number;
  funding?: string;
  radarId?: string;
  /** Reviewed editorial entry appended client-side. Listed like a drop, but left out of the signal statistics. */
  curated?: boolean;
  surf?: { tier?: Grade; cardRank?: number };
  firstSeen: number;
  lastSeen: number;
}

export interface DomainMeta {
  domain: string;
  logoUrl?: string | null;
  ogImage?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  tvlUsd?: number | null;
  category?: string | null;
  source: 'defillama' | 'coingecko' | 'html' | 'curated';
  fetchedAt: number;
  expiresAt: number;
  error?: string | null;
}

export interface SourceHealth {
  id: string;
  platform: string;
  handle: string;
  status: 'ok' | 'degraded' | 'down';
  lastOkAt: number | null;
  /** Only present after an X poll records a diagnostic; [] means verified coverage. */
  xFailureReasons?: import('./xSourceHealth').XFailureReason[];
  xLastAttemptAt?: number;
}

export interface FeedResponse {
  generatedAt: number;
  items: FeedItem[];
  cursor?: string;
}

export interface AgentProfile {
  agent: 'hermes' | 'openclaw' | 'claude-computer-use' | 'browser-use' | 'other';
  agentNote?: string;
  host: 'local-pc' | 'vps' | 'cloud-vm';
  os: 'windows' | 'macos' | 'linux';
  specs?: string;
  browserMode: 'headless' | 'headed' | 'computer-use';
  residentialIp: boolean;
  wallet: 'browser-extension' | 'hardware' | 'burner-extension' | 'none';
  walletNote?: string;
  budgetUsd: number;
  maxMinutes: number;
  language: 'en';
}

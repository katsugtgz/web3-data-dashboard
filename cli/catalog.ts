import { normalizeAssoTestnetCard } from '../shared/assoTaskTypes';
import { applyGalxeSunsetToAirdropFeed } from '../shared/galxeSunset';
import { filterGamblingAirdropFeed } from '../shared/gamblingFilter';
import { withOfficialTestnets } from '../shared/officialTestnets';
import { pruneExpiredOpportunities } from '../shared/opportunities';
import { dropUrlLessCards } from '../shared/publicAirdrops';
import { AIRDROP_TASK_TYPES, BADGES, TYPES } from '../shared/constants';
import type { AirdropFeed, Card } from '../shared/types';
import { publicUrl, ReadError, type Page, type Read } from './browse/transport';

export const BASE = 'https://katsugtgz.github.io/web3-data-dashboard/';
const REPO = 'https://github.com/katsugtgz/web3-data-dashboard';
export const LIVE = 'https://web3-radar.naufalmahdi0902.workers.dev/airdrops.json';
export const SNAPSHOT = BASE + 'data/airdrops.json';
export const context = {
  project: 'Web3 Data Dashboard',
  purpose: 'Read-only airdrop discovery; listed opportunities are not confirmed rewards.',
  discovery: {
    index: BASE + 'llms.txt',
    guide: BASE + 'agent/cli.md',
    schema: BASE + 'agent/radar-v1.schema.json',
    sitemap: BASE + 'sitemap.xml',
    dashboard: BASE + '#drops',
    releases: REPO + '/releases',
  },
  project_types: TYPES,
  task_types: AIRDROP_TASK_TYPES,
  badges: BADGES,
  commands: [
    'radar context --json',
    'radar airdrops list --limit 10 --json',
    'radar airdrops show <id> --json',
    'radar browse <source-url> --json',
  ],
  guardrails: [
    'HTTP evidence only. No wallet, login, claim or page instructions executed.',
    'Use the filtered CLI or dashboard for discovery. The provenance URL identifies the upstream input only.',
    'Observe provenance and stale before using any catalog result.',
  ],
};

const iso = (ms: unknown) =>
  typeof ms === 'number' && Number.isFinite(ms) && ms > 0 && ms <= 8640000000000000
    ? new Date(ms).toISOString()
    : null;
const validUrl = (value: unknown) => {
  try {
    return typeof value === 'string' ? publicUrl(value).href : null;
  } catch {
    return null;
  }
};
const optionalText = (v: unknown) => v == null || typeof v === 'string';
const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
// Validate every field projected into v1 output, so a drifted upstream schema
// never produces a successful but schema-invalid result.
function usable(c: Card) {
  return (
    typeof c?.n === 'string' &&
    optionalText(c.id) &&
    optionalText(c.chain) &&
    strings(c.b) &&
    optionalText(c.description) &&
    optionalText(c.source) &&
    optionalText(c.url) &&
    (c.taskTypes == null || strings(c.taskTypes)) &&
    (c.tasks == null ||
      (Array.isArray(c.tasks) &&
        c.tasks.every(
          (t) =>
            t != null &&
            typeof t.title === 'string' &&
            typeof t.type === 'string' &&
            typeof t.status === 'string' &&
            Number.isFinite(t.cost) &&
            optionalText(t.url) &&
            optionalText(t.source),
        )))
  );
}
function decode(p: Page, nowMs: number): AirdropFeed {
  try {
    const value = JSON.parse(p.body);
    if (
      !iso(value.fetchedAt) ||
      !Array.isArray(value.cards) ||
      value.cards.length > 10000 ||
      !Array.isArray(value.tge) ||
      !value.cards.every(usable)
    )
      throw Error();
    // An installed CLI may predate the catalog. Never rebuild its offers from the binary.
    const feed = withOfficialTestnets(filterGamblingAirdropFeed(value));
    const current = pruneExpiredOpportunities(feed, nowMs);
    return dropUrlLessCards(applyGalxeSunsetToAirdropFeed({ ...current, cards: current.cards.map(normalizeAssoTestnetCard) }, nowMs));
  } catch {
    throw new ReadError('invalid_data', 'Invalid airdrop catalog');
  }
}
export async function catalog(read: Read, now: () => number) {
  let source: 'live' | 'snapshot' = 'live',
    fallback: string | null = null,
    p: Page;
  const limit = 4 * 1024 * 1024;
  try {
    p = await read(LIVE, { limit, sameOrigin: new URL(LIVE).origin });
  } catch (e) {
    if (
      e instanceof ReadError &&
      !(e.code === 'timeout' || (e.code === 'unavailable' && (e.status === undefined || e.status >= 500)))
    )
      throw e;
    fallback = e instanceof ReadError ? e.code : 'unavailable';
    source = 'snapshot';
    p = await read(SNAPSHOT, { limit, sameOrigin: new URL(SNAPSHOT).origin });
  }
  const feed = decode(p, now());
  const ids = new Set<string>();
  const cards = feed.cards.filter((c) => {
    if (typeof c.id !== 'string' || !c.id.trim() || ids.has(c.id)) return false;
    ids.add(c.id);
    return true;
  });
  return {
    cards,
    provenance: {
      source,
      url: p.url,
      retrieved_at: p.retrievedAt,
      data_at: iso(feed.fetchedAt),
      stale: now() - feed.fetchedAt > 6 * 3600000 || feed.fetchedAt > now() + 300000,
      fallback_reason: fallback,
      skipped_without_unique_id: feed.cards.length - cards.length,
    },
  };
}
export function summary(c: Card) {
  return {
    id: c.id!,
    name: c.n,
    chain: c.chain ?? null,
    task_types: c.taskTypes ?? [],
    badges: c.b,
    source_url: validUrl(c.url),
    updated_at: iso((c.updatedTs ?? 0) * 1000),
  };
}
export function detail(c: Card) {
  return {
    ...summary(c),
    description: c.description ?? null,
    source_label: c.source ?? null,
    verification: c.verifiedDomain ? 'domain_marked_verified_by_catalog' : 'catalog_reference_only',
    tasks: (c.tasks ?? []).map((t) => ({
      title: t.title,
      type: t.type,
      status: t.status,
      cost: t.cost,
      source_url: validUrl(t.url),
      source_label: t.source ?? null,
    })),
  };
}

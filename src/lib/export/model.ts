import type { Card, FeedItem } from '../../../shared/types';
import {
  TRACKER_PRIORITY_LABEL,
  TRACKER_STATUS_LABEL,
  type CustomTask,
  type TrackerEntry,
  type TrackerStatus,
} from '../trackerTypes';
import { snapshotFromCard, snapshotFromDrop, trackerKeyForCard } from '../trackerStorage';

/** One checklist row, whether it came from the catalog, a drop step, or the user. */
export interface ExportTask {
  project: string;
  title: string;
  kind: 'Catalog' | 'Drop Step' | 'Custom';
  type: string;
  done: boolean;
  cost: number | null;
  closed: boolean;
  url: string | null;
}

/** One project row, the unit every exporter renders. */
export interface ExportRow {
  key: string;
  project: string;
  ticker: string;
  status: TrackerStatus;
  statusLabel: string;
  priorityLabel: string;
  source: 'Airdrop' | 'Drop';
  tier: string;
  chains: string;
  funding: string;
  score: number | null;
  deadline: string;
  walletTag: string;
  notes: string;
  risk: 'OK' | 'WARN' | 'RISK';
  tracked: boolean;
  url: string | null;
  updatedAt: number;
  tasksDone: number;
  tasksTotal: number;
  progress: number;
  tasks: ExportTask[];
}

export interface ExportDataset {
  rows: ExportRow[];
  generatedAt: number;
  scope: ExportScope;
  /** Count of RISK-flagged rows held back by the default guardrail. */
  hiddenRiskCount: number;
}

export type ExportScope = 'tracked' | 'filtered' | 'all';

export interface BuildDatasetInput {
  scope: ExportScope;
  entries: Readonly<Record<string, TrackerEntry>>;
  /** Live cards, used to enrich tracked rows and to fill catalog scopes. */
  cards?: readonly Card[];
  /** Live drops, used to enrich tracked rows and to fill catalog scopes. */
  drops?: readonly FeedItem[];
  /** Keys visible in the active panel, for the `filtered` scope. */
  visibleCardKeys?: ReadonlySet<string>;
  visibleDropIds?: ReadonlySet<string>;
  includeRisk?: boolean;
  now: number;
}

const RISK_LABEL = { ok: 'OK', warn: 'WARN', risk: 'RISK' } as const;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/** Removes XML-illegal control characters. */
export function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

/**
 * Neutralizes spreadsheet formula injection. Escapes any cell whose first
 * character (after leading whitespace) could start a formula in Excel or
 * Google Sheets; control characters are stripped first.
 */
export function sanitizeSpreadsheetCell(value: string): string {
  const cleaned = stripControlChars(value);
  const lead = cleaned.replace(/^\s+/, '');
  if (FORMULA_PREFIX_RE.test(lead)) return `'${cleaned}`;
  return cleaned;
}

/** Only http(s) URLs survive, so exports never carry exotic schemes. */
export function sanitizeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Snapshots store 0-100 for both cards (sc) and drops (score * 100). */
function scoreOutOfHundred(score: number | undefined): number | null {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return Math.round(score);
}

function tasksForEntry(entry: TrackerEntry): ExportTask[] {
  const doneKeys = new Set(entry.doneTaskKeys);
  const catalog: ExportTask[] = (entry.snapshot.tasks ?? []).map(task => ({
    project: entry.snapshot.name,
    title: task.title,
    kind: task.type === 'step' ? 'Drop Step' : 'Catalog',
    type: task.type,
    done: doneKeys.has(task.key),
    cost: typeof task.cost === 'number' && Number.isFinite(task.cost) ? task.cost : null,
    closed: task.closed === true,
    url: sanitizeUrl(task.url),
  }));
  const custom: ExportTask[] = entry.customTasks.map((task: CustomTask) => ({
    project: entry.snapshot.name,
    title: task.title,
    kind: 'Custom',
    type: '',
    done: task.done,
    cost: null,
    closed: false,
    url: sanitizeUrl(task.url),
  }));
  return [...catalog, ...custom];
}

function rowFromEntry(entry: TrackerEntry): ExportRow {
  const tasks = tasksForEntry(entry);
  const openTasks = tasks.filter(t => !t.closed);
  const done = openTasks.filter(t => t.done).length;
  const total = openTasks.length;
  return {
    key: entry.key,
    project: entry.snapshot.name,
    ticker: entry.snapshot.ticker ?? '',
    status: entry.status,
    statusLabel: TRACKER_STATUS_LABEL[entry.status],
    priorityLabel: entry.priority ? TRACKER_PRIORITY_LABEL[entry.priority] : '',
    source: entry.kind === 'airdrop' ? 'Airdrop' : 'Drop',
    tier: entry.snapshot.tier ?? '',
    chains: entry.snapshot.chains.join(', '),
    funding: entry.snapshot.funding ?? '',
    score: scoreOutOfHundred(entry.snapshot.score),
    deadline: entry.snapshot.deadline ?? '',
    walletTag: entry.walletTag,
    notes: entry.notes,
    risk: RISK_LABEL[entry.snapshot.riskLevel ?? 'ok'],
    tracked: true,
    url: sanitizeUrl(entry.snapshot.url),
    updatedAt: entry.updatedAt,
    tasksDone: done,
    tasksTotal: total,
    progress: total > 0 ? Math.round((done / total) * 100) : 0,
    tasks,
  };
}

/** Row for an untracked catalog item, so catalog scopes can include it. */
function rowFromCard(card: Card, entry: TrackerEntry | undefined, now: number): ExportRow {
  if (entry) return rowFromEntry(entry);
  const snapshot = snapshotFromCard(card, now);
  const tasks: ExportTask[] = (snapshot.tasks ?? []).map(task => ({
    project: snapshot.name,
    title: task.title,
    kind: 'Catalog' as const,
    type: task.type,
    done: false,
    cost: typeof task.cost === 'number' && Number.isFinite(task.cost) ? task.cost : null,
    closed: task.closed === true,
    url: sanitizeUrl(task.url),
  }));
  return {
    key: trackerKeyForCard(card),
    project: snapshot.name,
    ticker: snapshot.ticker ?? '',
    status: 'pending',
    statusLabel: '',
    priorityLabel: '',
    source: 'Airdrop',
    tier: snapshot.tier ?? '',
    chains: snapshot.chains.join(', '),
    funding: snapshot.funding ?? '',
    score: scoreOutOfHundred(snapshot.score),
    deadline: snapshot.deadline ?? '',
    walletTag: '',
    notes: '',
    risk: RISK_LABEL[snapshot.riskLevel ?? 'ok'],
    tracked: false,
    url: sanitizeUrl(snapshot.url),
    updatedAt: 0,
    tasksDone: 0,
    tasksTotal: tasks.filter(t => !t.closed).length,
    progress: 0,
    tasks,
  };
}

function rowFromDrop(item: FeedItem, entry: TrackerEntry | undefined, now: number): ExportRow {
  if (entry) return rowFromEntry(entry);
  const snapshot = snapshotFromDrop(item, now);
  return {
    key: `drop:${item.id}`,
    project: snapshot.name,
    ticker: snapshot.ticker ?? '',
    status: 'pending',
    statusLabel: '',
    priorityLabel: '',
    source: 'Drop',
    tier: snapshot.tier ?? '',
    chains: snapshot.chains.join(', '),
    funding: snapshot.funding ?? '',
    score: scoreOutOfHundred(snapshot.score),
    deadline: snapshot.deadline ?? '',
    walletTag: '',
    notes: '',
    risk: RISK_LABEL[snapshot.riskLevel ?? 'ok'],
    tracked: false,
    url: sanitizeUrl(snapshot.url),
    updatedAt: 0,
    tasksDone: 0,
    tasksTotal: snapshot.tasks?.length ?? 0,
    progress: 0,
    tasks: (snapshot.tasks ?? []).map(task => ({
      project: snapshot.name,
      title: task.title,
      kind: 'Drop Step' as const,
      type: task.type,
      done: false,
      cost: null,
      closed: false,
      url: sanitizeUrl(task.url),
    })),
  };
}

function entryForCard(entries: Readonly<Record<string, TrackerEntry>>, card: Card): TrackerEntry | undefined {
  return entries[trackerKeyForCard(card)];
}

function entryForDrop(
  entries: Readonly<Record<string, TrackerEntry>>,
  item: FeedItem,
  radarHas: (id: string) => boolean,
): TrackerEntry | undefined {
  const radarId = typeof item.radarId === 'string' ? item.radarId.trim() : '';
  if (radarId && radarHas(radarId)) {
    const linked = entries[`airdrop:${radarId}`];
    if (linked) return linked;
  }
  return entries[`drop:${item.id}`];
}

/**
 * Builds the export dataset for one scope. Catalog scopes drop RISK-flagged
 * items unless `includeRisk`; tracked items always export, risk label included.
 * ponytail: RISK exclusion keys off the snapshot's risk level, so a tracked item
 * whose risk later clears keeps exporting until the user refreshes the snapshot.
 */
export function buildDataset(input: BuildDatasetInput): ExportDataset {
  const { entries, cards = [], drops = [], includeRisk = false, now, scope } = input;
  const rows = new Map<string, ExportRow>();
  let hiddenRiskCount = 0;
  const radarIds = new Set<string>();
  for (const card of cards) {
    const id = typeof card.id === 'string' ? card.id.trim() : '';
    if (id) radarIds.add(id);
  }
  const radarHas = (id: string) => radarIds.has(id);

  if (scope === 'tracked') {
    for (const entry of Object.values(entries)) rows.set(entry.key, rowFromEntry(entry));
  }

  if (scope === 'filtered' || scope === 'all') {
    for (const card of cards) {
      const key = trackerKeyForCard(card);
      if (scope === 'filtered' && input.visibleCardKeys && !input.visibleCardKeys.has(key)) continue;
      const entry = entryForCard(entries, card);
      if (!entry && !includeRisk && card.b.includes('risk')) {
        hiddenRiskCount += 1;
        continue;
      }
      rows.set(key, rowFromCard(card, entry, now));
    }
    for (const item of drops) {
      const linkedRadar = typeof item.radarId === 'string' ? item.radarId.trim() : '';
      const key = linkedRadar && radarHas(linkedRadar) ? `airdrop:${linkedRadar}` : `drop:${item.id}`;
      if (scope === 'filtered' && input.visibleDropIds && !input.visibleDropIds.has(item.id)) continue;
      const entry = entryForDrop(entries, item, radarHas);
      if (!entry && !includeRisk && item.risk.level === 'risk') {
        hiddenRiskCount += 1;
        continue;
      }
      // A drop folded into a card already in the map must not overwrite that
      // card row and drop its catalog tasks, unless the drop itself is tracked.
      if (rows.has(key) && !entry) continue;
      rows.set(key, rowFromDrop(item, entry, now));
    }
  }

  const all = [...rows.values()];
  const kept = scope === 'tracked' ? all : all.filter(row => includeRisk || row.risk !== 'RISK' || row.tracked);
  if (scope !== 'tracked') hiddenRiskCount += all.length - kept.length;
  kept.sort((a, b) => {
    if (a.tracked !== b.tracked) return a.tracked ? -1 : 1;
    return b.updatedAt - a.updatedAt || a.project.localeCompare(b.project);
  });

  return {
    rows: kept,
    generatedAt: now,
    scope,
    hiddenRiskCount,
  };
}

/** `web3-radar-tracker-2026-12-01` style filename stem. */
export function exportStem(prefix: string, now: number): string {
  const iso = new Date(now).toISOString().slice(0, 10);
  return `${prefix}-${iso}`;
}

/** Safe, collision-checked note filename stem for Obsidian exports. */
export function safeSlug(name: string, used: Set<string>): string {
  let slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (!slug) slug = 'project';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug)) slug = `${slug}-project`;
  let candidate = slug;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${slug}-${n}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

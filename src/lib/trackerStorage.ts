import type { Card, CardTask, FeedItem, Grade, RiskLevel } from '../../shared/types';
import { cardStorageKey, getCardTaskKeyPairs, getCardTasks, getTaskStorageKeys } from '../hooks/useWatchlist';
import {
  TRACKER_BACKUP_SCHEMA,
  TRACKER_PRIORITIES,
  TRACKER_STATUSES,
  TRACKER_STORAGE_KEY,
  type BackupPayload,
  type CustomTask,
  type TrackerEntry,
  type TrackerPriority,
  type TrackerStatus,
  type TrackerStoreV1,
  type TrackerTaskSnapshot,
  type TrackedSnapshot,
} from './trackerTypes';

export const NOTES_MAX = 1000;
export const WALLET_TAG_MAX = 40;
export const CUSTOM_TASK_TITLE_MAX = 200;
export const MAX_ENTRIES = 2000;

const STATUS_SET = new Set<string>(TRACKER_STATUSES);
const PRIORITY_SET = new Set<string>(TRACKER_PRIORITIES);
const RISK_SET = new Set<string>(['ok', 'warn', 'risk']);
const GRADE_SET = new Set<string>(['S', 'A', 'B', 'C']);

export function trackerKeyForCard(card: Pick<Card, 'id' | 'n'>): string {
  return `airdrop:${cardStorageKey(card)}`;
}

/**
 * Drop identity. A drop that points at a curated card through `radarId` shares
 * that card's key so it never duplicates a tracked airdrop.
 */
export function trackerKeyForDrop(
  item: Pick<FeedItem, 'id' | 'radarId'>,
  radarIndex?: ReadonlyMap<string, unknown> | null,
): string {
  const radarId = typeof item.radarId === 'string' ? item.radarId.trim() : '';
  if (radarId && radarIndex?.has(radarId)) return `airdrop:${radarId}`;
  return `drop:${item.id}`;
}

/** True when `key` names a curated card entry. */
export function isAirdropKey(key: string): boolean {
  return key.startsWith('airdrop:');
}

/** Project key used for a card's catalog task storage keys. */
export function entryTaskProjectKey(entry: Pick<TrackerEntry, 'key'>): string {
  return isAirdropKey(entry.key) ? entry.key.slice('airdrop:'.length) : entry.key;
}

function trimmed(value: string | null | undefined, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function safeUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmedValue = value.trim();
  if (!trimmedValue) return null;
  try {
    const url = new URL(trimmedValue);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function snapshotTasks(tasks: readonly CardTask[] | undefined, projectKey: string): TrackerTaskSnapshot[] {
  if (!tasks?.length) return [];
  return getTaskStorageKeys(projectKey, tasks).map((key, i) => ({
    key,
    title: trimmed(tasks[i].title, CUSTOM_TASK_TITLE_MAX),
    type: trimmed(tasks[i].type, 40),
    cost: Number.isFinite(tasks[i].cost) ? tasks[i].cost : undefined,
    url: safeUrl(tasks[i].url),
    closed: tasks[i].status.trim().toUpperCase() === 'CLOSED',
  }));
}

export function snapshotFromCard(card: Card, now: number): TrackedSnapshot {
  const chains = card.chains?.length ? card.chains : card.chain ? [card.chain] : [];
  return {
    name: trimmed(card.n, 160),
    ticker: card.t ? trimmed(card.t, 24) : null,
    chains: chains.map(c => trimmed(c, 40)).filter(Boolean),
    tier: card.g as Grade,
    funding: trimmed(card.f, 60),
    score: Number.isFinite(card.sc) ? card.sc : undefined,
    deadline: card.deadline ? trimmed(card.deadline, 60) : null,
    url: safeUrl(card.url),
    source: card.source ? trimmed(card.source, 40) : undefined,
    riskLevel: card.b.includes('risk') ? 'risk' : 'ok',
    tasks: snapshotTasks(getCardTasks(card), cardStorageKey(card)),
    capturedAt: now,
  };
}

export function snapshotFromDrop(item: FeedItem, now: number): TrackedSnapshot {
  const primaryLink = item.links.find(link => safeUrl(link.url))?.url ?? null;
  const steps = (item.steps ?? []).slice(0, 40);
  const stepKeys = getTaskStorageKeys(`drop:${item.id}`, steps.map(step => ({ title: step, type: 'step' })));
  return {
    name: trimmed(item.project, 160),
    ticker: item.ticker ? trimmed(item.ticker, 24) : null,
    chains: item.chains.map(c => trimmed(c, 40)).filter(Boolean),
    tier: item.surf?.tier ?? null,
    funding: item.funding ? trimmed(item.funding, 60) : undefined,
    score: Number.isFinite(item.score) ? Math.round(item.score * 100) : undefined,
    deadline: item.deadline ? trimmed(item.deadline, 60) : null,
    url: safeUrl(primaryLink),
    source: item.curated ? 'curated' : 'feed',
    riskLevel: item.risk.level,
    tasks: steps.map((step, i) => ({
      key: stepKeys[i],
      title: trimmed(step, CUSTOM_TASK_TITLE_MAX),
      type: 'step',
    })),
    capturedAt: now,
  };
}

/** Drop step storage keys, aligned with `snapshotFromDrop` task order. */
export function dropStepKeys(item: Pick<FeedItem, 'id' | 'steps'>): string[] {
  const steps = (item.steps ?? []).map(step => ({ title: step, type: 'step' }));
  return getTaskStorageKeys(`drop:${item.id}`, steps);
}

export function emptyEntry(
  key: string,
  status: TrackerStatus,
  snapshot: TrackedSnapshot,
  now: number,
): TrackerEntry {
  return {
    key,
    kind: isAirdropKey(key) ? 'airdrop' : 'drop',
    status,
    statusManual: false,
    priority: '',
    walletTag: '',
    notes: '',
    doneTaskKeys: [],
    customTasks: [],
    addedAt: now,
    updatedAt: now,
    snapshot,
  };
}

/** Status implied by checklist progress: pending → ongoing → done. */
export function deriveAutoStatus(doneCount: number, total: number): TrackerStatus {
  if (total <= 0 || doneCount <= 0) return 'pending';
  return doneCount >= total ? 'done' : 'ongoing';
}

function touch(entry: TrackerEntry, now: number): TrackerEntry {
  return { ...entry, updatedAt: now };
}

/**
 * Applies checklist-derived status. A manual dropdown pick wins until the user
 * resets it, so auto-sync never overwrites an explicit choice.
 */
export function applyAutoStatus(entry: TrackerEntry, doneCount: number, total: number, now: number): TrackerEntry {
  if (entry.statusManual) return entry;
  if (entry.status === 'claimed' || entry.status === 'skipped') return entry;
  return { ...touch(entry, now), status: deriveAutoStatus(doneCount, total) };
}

export function setStatus(entry: TrackerEntry, status: TrackerStatus, now: number): TrackerEntry {
  return { ...touch(entry, now), status, statusManual: true };
}

export function setPriority(entry: TrackerEntry, priority: TrackerPriority, now: number): TrackerEntry {
  return { ...touch(entry, now), priority };
}

export function setWalletTag(entry: TrackerEntry, walletTag: string, now: number): TrackerEntry {
  return { ...touch(entry, now), walletTag: trimmed(walletTag, WALLET_TAG_MAX) };
}

export function setNotes(entry: TrackerEntry, notes: string, now: number): TrackerEntry {
  return { ...touch(entry, now), notes: trimmed(notes, NOTES_MAX) };
}

function nextCustomId(entry: TrackerEntry, now: number): string {
  let n = entry.customTasks.length + 1;
  const base = `c${now.toString(36)}`;
  while (entry.customTasks.some(t => t.id === `${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function addCustomTask(entry: TrackerEntry, title: string, now: number): TrackerEntry {
  const clean = trimmed(title.trim(), CUSTOM_TASK_TITLE_MAX);
  if (!clean) return entry;
  const task: CustomTask = { id: nextCustomId(entry, now), title: clean, done: false };
  return { ...touch(entry, now), customTasks: [...entry.customTasks, task] };
}

export function removeCustomTask(entry: TrackerEntry, id: string, now: number): TrackerEntry {
  return { ...touch(entry, now), customTasks: entry.customTasks.filter(t => t.id !== id) };
}

export function toggleCustomTask(entry: TrackerEntry, id: string, now: number): TrackerEntry {
  const customTasks = entry.customTasks.map(t => (t.id === id ? { ...t, done: !t.done } : t));
  return { ...touch(entry, now), customTasks };
}

/** Toggles a drop step or catalog task key stored on the entry. */
export function toggleTaskKey(entry: TrackerEntry, taskKey: string, now: number): TrackerEntry {
  const has = entry.doneTaskKeys.includes(taskKey);
  const doneTaskKeys = has
    ? entry.doneTaskKeys.filter(k => k !== taskKey)
    : [...entry.doneTaskKeys, taskKey];
  return { ...touch(entry, now), doneTaskKeys };
}

export function isTaskKeyTracked(entry: TrackerEntry | undefined, taskKey: string): boolean {
  return Boolean(entry?.doneTaskKeys.includes(taskKey));
}

/** Progress across catalog tasks and custom tasks, in one shape for UI and export. */
export interface EntryProgress {
  done: number;
  total: number;
  percent: number;
}

export function entryProgress(
  entry: TrackerEntry,
  catalogDoneKeys: ReadonlySet<string>,
  catalogTotal: number,
): EntryProgress {
  const entryDoneKeys = new Set(entry.doneTaskKeys);
  const catalogDone =
    entry.snapshot.tasks?.reduce(
      (count, task) => count + (catalogDoneKeys.has(task.key) || entryDoneKeys.has(task.key) ? 1 : 0),
      0,
    ) ?? 0;
  const customDone = entry.customTasks.filter(t => t.done).length;
  const done = catalogDone + customDone;
  const total = Math.max(catalogTotal, entry.snapshot.tasks?.length ?? 0) + entry.customTasks.length;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}

function sanitizeCustomTasks(value: unknown): CustomTask[] {
  if (!Array.isArray(value)) return [];
  const out: CustomTask[] = [];
  for (const raw of value.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue;
    const task = raw as Record<string, unknown>;
    const id = typeof task.id === 'string' ? task.id.slice(0, 64) : '';
    const title = typeof task.title === 'string' ? trimmed(task.title, CUSTOM_TASK_TITLE_MAX) : '';
    if (!id || !title) continue;
    out.push({ id, title, done: task.done === true, url: safeUrl(task.url as string | null | undefined) });
  }
  return out;
}

function sanitizeSnapshot(value: unknown): TrackedSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? trimmed(raw.name, 160) : '';
  if (!name) return null;
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .slice(0, 200)
        .map((entry: unknown): TrackerTaskSnapshot | null => {
          if (!entry || typeof entry !== 'object') return null;
          const task = entry as Record<string, unknown>;
          const key = typeof task.key === 'string' ? task.key.slice(0, 400) : '';
          const title = typeof task.title === 'string' ? trimmed(task.title, CUSTOM_TASK_TITLE_MAX) : '';
          if (!key || !title) return null;
          return {
            key,
            title,
            type: typeof task.type === 'string' ? trimmed(task.type, 40) : '',
            cost: typeof task.cost === 'number' && Number.isFinite(task.cost) ? task.cost : undefined,
            url: safeUrl(task.url as string | null | undefined),
            closed: task.closed === true,
          };
        })
        .filter((task): task is TrackerTaskSnapshot => task !== null)
    : [];
  return {
    name,
    ticker: typeof raw.ticker === 'string' ? trimmed(raw.ticker, 24) : null,
    chains: Array.isArray(raw.chains)
      ? raw.chains.filter((c): c is string => typeof c === 'string').slice(0, 12).map(c => c.slice(0, 40))
      : [],
    tier: typeof raw.tier === 'string' && GRADE_SET.has(raw.tier) ? (raw.tier as Grade) : null,
    funding: typeof raw.funding === 'string' ? trimmed(raw.funding, 60) : undefined,
    score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : undefined,
    deadline: typeof raw.deadline === 'string' ? trimmed(raw.deadline, 60) : null,
    url: safeUrl(raw.url as string | null | undefined),
    source: typeof raw.source === 'string' ? trimmed(raw.source, 40) : undefined,
    riskLevel:
      typeof raw.riskLevel === 'string' && RISK_SET.has(raw.riskLevel) ? (raw.riskLevel as RiskLevel) : undefined,
    tasks,
    capturedAt: typeof raw.capturedAt === 'number' && Number.isFinite(raw.capturedAt) ? raw.capturedAt : 0,
  };
}

/** Validates one stored entry, returning null when it cannot be repaired. */
export function sanitizeEntry(value: unknown): TrackerEntry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const key = typeof raw.key === 'string' ? raw.key.slice(0, 400) : '';
  if (!key || (!key.startsWith('airdrop:') && !key.startsWith('drop:'))) return null;
  const snapshot = sanitizeSnapshot(raw.snapshot);
  if (!snapshot) return null;
  const status = typeof raw.status === 'string' && STATUS_SET.has(raw.status) ? (raw.status as TrackerStatus) : 'pending';
  const priority =
    typeof raw.priority === 'string' && PRIORITY_SET.has(raw.priority) ? (raw.priority as TrackerPriority) : '';
  const doneTaskKeys = Array.isArray(raw.doneTaskKeys)
    ? raw.doneTaskKeys.filter((k): k is string => typeof k === 'string').slice(0, 400)
    : [];
  const addedAt = typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt) ? raw.addedAt : 0;
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : addedAt;
  return {
    key,
    kind: isAirdropKey(key) ? 'airdrop' : 'drop',
    status,
    statusManual: raw.statusManual === true,
    priority,
    walletTag: typeof raw.walletTag === 'string' ? trimmed(raw.walletTag, WALLET_TAG_MAX) : '',
    notes: typeof raw.notes === 'string' ? trimmed(raw.notes, NOTES_MAX) : '',
    doneTaskKeys,
    customTasks: sanitizeCustomTasks(raw.customTasks),
    addedAt,
    updatedAt,
    snapshot,
  };
}

export function parseTrackerStore(raw: string | null): TrackerStoreV1 {
  if (!raw) return { version: 1, entries: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { version: 1, entries: {} };
    const entriesRaw = (parsed as Record<string, unknown>).entries;
    if (!entriesRaw || typeof entriesRaw !== 'object') return { version: 1, entries: {} };
    const entries: Record<string, TrackerEntry> = {};
    for (const value of Object.values(entriesRaw as Record<string, unknown>).slice(0, MAX_ENTRIES)) {
      const entry = sanitizeEntry(value);
      if (entry) entries[entry.key] = entry;
    }
    return { version: 1, entries };
  } catch {
    return { version: 1, entries: {} };
  }
}

export function serializeTrackerStore(store: TrackerStoreV1): string {
  return JSON.stringify(store);
}

/** Reads the store in the browser; returns an empty store where storage is absent or blocked. */
export function readTrackerStore(): TrackerStoreV1 {
  try {
    return parseTrackerStore(globalThis.localStorage?.getItem(TRACKER_STORAGE_KEY) ?? null);
  } catch {
    return { version: 1, entries: {} };
  }
}

/** Persists the store; quota and privacy-mode failures are swallowed by design. */
export function writeTrackerStore(store: TrackerStoreV1): void {
  try {
    globalThis.localStorage?.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore(store));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function buildBackup(store: TrackerStoreV1, exportedAt: Date): BackupPayload {
  return { schema: TRACKER_BACKUP_SCHEMA, exportedAt: exportedAt.toISOString(), entries: Object.values(store.entries) };
}

export type BackupParseResult = { ok: true; payload: BackupPayload } | { ok: false; error: string };

export function parseBackup(raw: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Backup is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'Backup must be a JSON object.' };
  const raw2 = parsed as Record<string, unknown>;
  if (raw2.schema !== TRACKER_BACKUP_SCHEMA) return { ok: false, error: 'Unrecognized backup schema.' };
  if (!Array.isArray(raw2.entries)) return { ok: false, error: 'Backup has no entries array.' };
  if (raw2.entries.length > MAX_ENTRIES) return { ok: false, error: `Backup has more than ${MAX_ENTRIES} entries.` };
  const entries: TrackerEntry[] = [];
  for (const value of raw2.entries) {
    const entry = sanitizeEntry(value);
    if (!entry) return { ok: false, error: 'Backup contains an invalid entry.' };
    entries.push(entry);
  }
  return {
    ok: true,
    payload: {
      schema: TRACKER_BACKUP_SCHEMA,
      exportedAt: typeof raw2.exportedAt === 'string' ? raw2.exportedAt.slice(0, 40) : new Date(0).toISOString(),
      entries,
    },
  };
}

function unionStrings(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])];
}

function unionCustomTasks(a: readonly CustomTask[], b: readonly CustomTask[]): CustomTask[] {
  const byId = new Map<string, CustomTask>();
  for (const task of a) byId.set(task.id, task);
  for (const task of b) byId.set(task.id, task);
  return [...byId.values()];
}

/** Per-key merge: the newer entry wins, checklists are unioned so no tick is lost. */
export function mergeBackup(current: TrackerStoreV1, payload: BackupPayload): TrackerStoreV1 {
  const entries = { ...current.entries };
  for (const incoming of payload.entries) {
    const existing = entries[incoming.key];
    if (!existing) {
      entries[incoming.key] = incoming;
      continue;
    }
    const newer = incoming.updatedAt >= existing.updatedAt ? incoming : existing;
    const older = newer === incoming ? existing : incoming;
    entries[incoming.key] = {
      ...newer,
      doneTaskKeys: unionStrings(newer.doneTaskKeys, older.doneTaskKeys),
      customTasks: unionCustomTasks(newer.customTasks, older.customTasks),
    };
  }
  return { version: 1, entries };
}

export function entriesFromBackup(payload: BackupPayload): TrackerStoreV1 {
  const entries: Record<string, TrackerEntry> = {};
  for (const entry of payload.entries) entries[entry.key] = entry;
  return { version: 1, entries };
}

/** Legacy task key `[projectKey, title, type, occurrence]`, or null when malformed. */
export function parseLegacyTaskKey(raw: string): { projectKey: string; title: string; type: string } | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 4) return null;
    if (typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string' || typeof parsed[2] !== 'string') return null;
    if (typeof parsed[3] !== 'number') return null;
    return { projectKey: parsed[0], title: parsed[1], type: parsed[2] };
  } catch {
    return null;
  }
}

/**
 * Lossless upgrade from the pre-tracker watchlist keys. Saved projects become
 * tracked entries; projects with done tasks become tracked entries whose status
 * reflects their progress. Unknown project keys keep a minimal snapshot so the
 * user's data is never dropped.
 */
export function migrateLegacyWatchlist(
  saved: ReadonlySet<string>,
  doneTasks: ReadonlySet<string>,
  cards: readonly Card[],
  now: number,
): TrackerStoreV1 {
  const cardByKey = new Map<string, Card>();
  for (const card of cards) cardByKey.set(cardStorageKey(card), card);

  const doneByProject = new Map<string, string[]>();
  for (const raw of doneTasks) {
    const parsed = parseLegacyTaskKey(raw);
    if (!parsed) continue;
    const list = doneByProject.get(parsed.projectKey) ?? [];
    list.push(raw);
    doneByProject.set(parsed.projectKey, list);
  }

  const projectKeys = new Set<string>([...saved, ...doneByProject.keys()]);
  const entries: Record<string, TrackerEntry> = {};
  for (const projectKey of projectKeys) {
    const card = cardByKey.get(projectKey);
    const key = `airdrop:${projectKey}`;
    const snapshot = card
      ? snapshotFromCard(card, now)
      : {
          name: projectKey.slice(0, 160),
          chains: [],
          capturedAt: now,
        };
    const doneKeys = doneByProject.get(projectKey) ?? [];
    const totalTasks = card ? getCardTaskKeyPairs(card, getCardTasks(card)).length : doneKeys.length;
    entries[key] = {
      ...emptyEntry(key, deriveAutoStatus(doneKeys.length, totalTasks), snapshot, now),
      doneTaskKeys: doneKeys,
    };
  }
  return { version: 1, entries };
}

/**
 * Folds `drop:<id>` entries into their matched `airdrop:` key once radar links
 * hydrate, keeping notes, wallet tags, status, and custom tasks.
 */
export function reconcileDropLinks(
  store: TrackerStoreV1,
  drops: readonly Pick<FeedItem, 'id' | 'radarId'>[],
  radarIndex: ReadonlyMap<string, Card>,
): TrackerStoreV1 {
  let changed = false;
  const entries = { ...store.entries };
  for (const drop of drops) {
    const dropKey = `drop:${drop.id}`;
    const entry = entries[dropKey];
    if (!entry || !drop.radarId || !radarIndex.has(drop.radarId)) continue;
    const airdropKey = `airdrop:${drop.radarId}`;
    const existing = entries[airdropKey];
    const newer = !existing || entry.updatedAt >= existing.updatedAt ? entry : existing;
    const older = newer === entry ? existing : entry;
    const merged: TrackerEntry = {
      ...newer,
      key: airdropKey,
      kind: 'airdrop',
      status: entry.statusManual ? entry.status : newer.status,
      statusManual: entry.statusManual || Boolean(existing?.statusManual),
      notes: newer.notes || older?.notes || '',
      walletTag: newer.walletTag || older?.walletTag || '',
      priority: newer.priority || older?.priority || '',
      doneTaskKeys: unionStrings(entry.doneTaskKeys, existing?.doneTaskKeys ?? []),
      customTasks: unionCustomTasks(entry.customTasks, existing?.customTasks ?? []),
      addedAt: Math.min(entry.addedAt, existing?.addedAt ?? entry.addedAt),
      updatedAt: Math.max(entry.updatedAt, existing?.updatedAt ?? entry.updatedAt),
    };
    entries[airdropKey] = merged;
    delete entries[dropKey];
    changed = true;
  }
  return changed ? { version: 1, entries } : store;
}

/** Replaces snapshot metadata for entries matched by a live feed item. */
export function refreshEntrySnapshot(entry: TrackerEntry, snapshot: TrackedSnapshot): TrackerEntry {
  if (snapshot.capturedAt < entry.snapshot.capturedAt) return entry;
  return { ...entry, snapshot };
}

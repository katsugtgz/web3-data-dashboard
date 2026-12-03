import type { Card, CardTask, FeedItem, Grade, RiskLevel } from '../../shared/types';
import { cardStorageKey, getCardTasks, getTaskStorageKeys } from '../hooks/useWatchlist';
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

/** Largest time value `new Date(value)` accepts; anything beyond throws on `toISOString()`. */
const MAX_DATE_MS = 8.64e15;

/** Clamps a stored epoch milliseconds value into the range `Date` can represent. */
function safeTimestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), MAX_DATE_MS)
    : fallback;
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

/** Re-derives the status from the entry's own checklist after any checklist edit. Manual picks win. */
export function syncAutoStatus(entry: TrackerEntry, now: number): TrackerEntry {
  if (entry.statusManual || entry.status === 'claimed' || entry.status === 'skipped') return entry;
  const status = deriveStatusFromEntry(entry);
  if (status === entry.status) return entry;
  return { ...touch(entry, now), status };
}

/** Clears a manual status pick so the checklist drives the status again. */
export function resetStatus(entry: TrackerEntry, now: number): TrackerEntry {
  return syncAutoStatus({ ...touch(entry, now), statusManual: false, status: 'pending', statusResetAt: now }, now);
}

export function setStatus(entry: TrackerEntry, status: TrackerStatus, now: number): TrackerEntry {
  const next: TrackerEntry = { ...touch(entry, now), status, statusManual: true };
  delete next.statusResetAt;
  return next;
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
  const customTasks = entry.customTasks.filter(t => t.id !== id);
  if (customTasks.length === entry.customTasks.length) return entry;
  return {
    ...touch(entry, now),
    customTasks,
    customTaskTombstones: [...(entry.customTaskTombstones ?? []), id],
  };
}

export function toggleCustomTask(entry: TrackerEntry, id: string, now: number): TrackerEntry {
  const customTasks = entry.customTasks.map(t => (t.id === id ? { ...t, done: !t.done } : t));
  return { ...touch(entry, now), customTasks };
}

/** Toggles a drop step or catalog task key stored on the entry. Un-ticking records a tombstone; ticking clears it. */
export function toggleTaskKey(entry: TrackerEntry, taskKey: string, now: number, legacyTaskKey?: string): TrackerEntry {
  const legacy = legacyTaskKey && legacyTaskKey !== taskKey ? legacyTaskKey : undefined;
  const has = entry.doneTaskKeys.includes(taskKey) || (legacy !== undefined && entry.doneTaskKeys.includes(legacy));
  const removed = new Set(legacy ? [taskKey, legacy] : [taskKey]);
  return has
    ? {
        ...touch(entry, now),
        doneTaskKeys: entry.doneTaskKeys.filter(k => !removed.has(k)),
        doneTaskTombstones: [...new Set([...(entry.doneTaskTombstones ?? []), ...removed])],
      }
    : {
        ...touch(entry, now),
        doneTaskKeys: [...new Set([...entry.doneTaskKeys, taskKey])],
        doneTaskTombstones: (entry.doneTaskTombstones ?? []).filter(k => !removed.has(k)),
      };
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
    capturedAt: safeTimestamp(raw.capturedAt, 0),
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
  const stringList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((k): k is string => typeof k === 'string').slice(0, 400) : [];
  const addedAt = safeTimestamp(raw.addedAt, 0);
  const updatedAt = safeTimestamp(raw.updatedAt, addedAt);
  const statusResetAt =
    typeof raw.statusResetAt === 'number' && Number.isFinite(raw.statusResetAt) && raw.statusResetAt > 0
      ? Math.min(raw.statusResetAt, MAX_DATE_MS)
      : undefined;
  return {
    key,
    kind: isAirdropKey(key) ? 'airdrop' : 'drop',
    status,
    statusManual: raw.statusManual === true,
    ...(statusResetAt !== undefined ? { statusResetAt } : {}),
    priority,
    walletTag: typeof raw.walletTag === 'string' ? trimmed(raw.walletTag, WALLET_TAG_MAX) : '',
    notes: typeof raw.notes === 'string' ? trimmed(raw.notes, NOTES_MAX) : '',
    doneTaskKeys,
    doneTaskTombstones: stringList(raw.doneTaskTombstones),
    customTasks: sanitizeCustomTasks(raw.customTasks),
    customTaskTombstones: stringList(raw.customTaskTombstones),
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
    let count = 0;
    for (const value of Object.values(entriesRaw as Record<string, unknown>)) {
      if (count >= MAX_ENTRIES) break;
      const entry = sanitizeEntry(value);
      if (!entry) continue;
      if (!entries[entry.key]) count += 1;
      entries[entry.key] = entry;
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
  const byKey = new Map<string, TrackerEntry>();
  for (const value of raw2.entries) {
    const entry = sanitizeEntry(value);
    if (!entry) return { ok: false, error: 'Backup contains an invalid entry.' };
    const existing = byKey.get(entry.key);
    byKey.set(entry.key, existing ? mergeEntries(existing, entry) : entry);
  }
  return {
    ok: true,
    payload: {
      schema: TRACKER_BACKUP_SCHEMA,
      exportedAt: typeof raw2.exportedAt === 'string' ? raw2.exportedAt.slice(0, 40) : new Date(0).toISOString(),
      entries: [...byKey.values()],
    },
  };
}

/**
 * Auto status from the entry's own checklist: open (not closed) snapshot tasks
 * whose key is ticked, plus custom tasks.
 */
export function deriveStatusFromEntry(entry: TrackerEntry): TrackerStatus {
  const ticked = new Set(entry.doneTaskKeys);
  const open = (entry.snapshot.tasks ?? []).filter(task => !task.closed);
  const done = open.filter(task => ticked.has(task.key)).length + entry.customTasks.filter(t => t.done).length;
  return deriveAutoStatus(done, open.length + entry.customTasks.length);
}

/**
 * Merges two copies of one entry. Ticks are unioned so work done on another
 * device survives, minus tombstoned removals (unless re-ticked on the newer
 * side). Custom tasks union by id with the newer copy's version winning.
 * Manual statuses win unless superseded by a newer `statusResetAt`; otherwise
 * status is re-derived from the merged checklist. When `fillEmpty` is true,
 * empty notes, walletTag, and priority fall back to the older copy; by default
 * cleared values on the newer copy are preserved. Key and kind come from `a`.
 */
export function mergeEntries(
  a: TrackerEntry,
  b: TrackerEntry,
  options?: { fillEmpty?: boolean },
): TrackerEntry {
  const fillEmpty = options?.fillEmpty === true;
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const older = newer === a ? b : a;
  const newerDone = new Set(newer.doneTaskKeys);
  const removed = new Set([
    ...(older.doneTaskTombstones ?? []).filter(k => !newerDone.has(k)),
    ...(newer.doneTaskTombstones ?? []).filter(k => !newerDone.has(k)),
  ]);
  const doneTaskKeys = [...new Set([...a.doneTaskKeys, ...b.doneTaskKeys])].filter(k => !removed.has(k));
  const removedIds = new Set([...(a.customTaskTombstones ?? []), ...(b.customTaskTombstones ?? [])]);
  const byId = new Map<string, CustomTask>();
  for (const task of older.customTasks) byId.set(task.id, task);
  for (const task of newer.customTasks) byId.set(task.id, task);
  const statusResetAt = Math.max(a.statusResetAt ?? 0, b.statusResetAt ?? 0);
  const merged: TrackerEntry = {
    ...newer,
    key: a.key,
    kind: a.kind,
    addedAt: Math.min(a.addedAt, b.addedAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    notes: fillEmpty ? newer.notes || older.notes || '' : newer.notes,
    walletTag: fillEmpty ? newer.walletTag || older.walletTag || '' : newer.walletTag,
    priority: fillEmpty ? newer.priority || older.priority || '' : newer.priority,
    doneTaskKeys,
    doneTaskTombstones: [...removed],
    customTasks: [...byId.values()].filter(task => !removedIds.has(task.id)),
    customTaskTombstones: [...removedIds],
  };
  if (statusResetAt > 0) merged.statusResetAt = statusResetAt;
  else delete merged.statusResetAt;
  if (newer.statusManual && newer.updatedAt >= (older.statusResetAt ?? 0)) {
    return { ...merged, status: newer.status, statusManual: true };
  }
  if (older.statusManual && older.updatedAt > (newer.statusResetAt ?? 0)) {
    return { ...merged, status: older.status, statusManual: true };
  }
  return syncAutoStatus({ ...merged, statusManual: false, status: 'pending' }, merged.updatedAt);
}

function deduplicateEntries(list: readonly TrackerEntry[]): TrackerEntry[] {
  const byKey = new Map<string, TrackerEntry>();
  for (const entry of list) {
    const existing = byKey.get(entry.key);
    byKey.set(entry.key, existing ? mergeEntries(existing, entry) : entry);
  }
  return [...byKey.values()];
}

/** Per-key merge: the newer entry wins, checklists are merged so no tick or removal is lost. */
export function mergeBackup(current: TrackerStoreV1, payload: BackupPayload): { store: TrackerStoreV1; skipped: number } {
  const incomingEntries = deduplicateEntries(payload.entries);
  const entries = { ...current.entries };
  let size = Object.keys(entries).length;
  let skipped = 0;
  for (const incoming of incomingEntries) {
    const existing = entries[incoming.key];
    if (existing) {
      entries[incoming.key] = mergeEntries(existing, incoming);
      continue;
    }
    if (size >= MAX_ENTRIES) {
      skipped += 1;
      continue;
    }
    entries[incoming.key] = incoming;
    size += 1;
  }
  return { store: { version: 1, entries }, skipped };
}

/** Replace restore: newest entries fill the store up to MAX_ENTRIES. `skipped` counts the rest. */
export function entriesFromBackup(payload: BackupPayload): { store: TrackerStoreV1; skipped: number } {
  const distinct = deduplicateEntries(payload.entries);
  const sorted = distinct.sort((a, b) => b.updatedAt - a.updatedAt);
  const entries: Record<string, TrackerEntry> = {};
  let kept = 0;
  for (const entry of sorted) {
    if (kept >= MAX_ENTRIES) break;
    entries[entry.key] = entry;
    kept += 1;
  }
  return { store: { version: 1, entries }, skipped: distinct.length - kept };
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
    const radarId = typeof drop.radarId === 'string' ? drop.radarId.trim() : '';
    if (!entry || !radarId || !radarIndex.has(radarId)) continue;
    const airdropKey = `airdrop:${radarId}`;
    const existing = entries[airdropKey];
    const merged = existing
      ? { ...mergeEntries(entry, existing, { fillEmpty: true }), key: airdropKey, kind: 'airdrop' as const }
      : { ...entry, key: airdropKey, kind: 'airdrop' as const };
    entries[airdropKey] = merged;
    delete entries[dropKey];
    changed = true;
  }
  return changed ? { version: 1, entries } : store;
}

/** Replaces snapshot metadata for entries matched by a live feed item. */
export function refreshEntrySnapshot(entry: TrackerEntry, snapshot: TrackedSnapshot): TrackerEntry {
  if (snapshot.capturedAt < entry.snapshot.capturedAt) return entry;
  if (entry.snapshot.capturedAt > 0 && snapshotsEqual(entry.snapshot, snapshot)) return entry;
  return { ...entry, snapshot };
}

/** Content equality for snapshots, ignoring `capturedAt`. */
export function snapshotsEqual(a: TrackedSnapshot, b: TrackedSnapshot): boolean {
  if (a.name !== b.name) return false;
  if ((a.ticker ?? null) !== (b.ticker ?? null)) return false;
  if ((a.tier ?? null) !== (b.tier ?? null)) return false;
  if ((a.funding ?? '') !== (b.funding ?? '')) return false;
  if ((a.score ?? null) !== (b.score ?? null)) return false;
  if ((a.deadline ?? null) !== (b.deadline ?? null)) return false;
  if ((a.url ?? null) !== (b.url ?? null)) return false;
  if ((a.source ?? '') !== (b.source ?? '')) return false;
  if ((a.riskLevel ?? null) !== (b.riskLevel ?? null)) return false;
  if (a.chains.length !== b.chains.length) return false;
  for (let i = 0; i < a.chains.length; i += 1) if (a.chains[i] !== b.chains[i]) return false;
  const at = a.tasks ?? [];
  const bt = b.tasks ?? [];
  if (at.length !== bt.length) return false;
  for (let i = 0; i < at.length; i += 1) {
    const x = at[i];
    const y = bt[i];
    if (x.key !== y.key || x.title !== y.title || x.type !== y.type) return false;
    if ((x.cost ?? null) !== (y.cost ?? null)) return false;
    if ((x.url ?? null) !== (y.url ?? null)) return false;
    if (Boolean(x.closed) !== Boolean(y.closed)) return false;
  }
  return true;
}

/** Saved project keys and done task keys as the legacy watchlist exposed them, derived from airdrop entries. */
export function deriveAirdropSets(entries: Record<string, TrackerEntry>): { saved: Set<string>; doneTasks: Set<string> } {
  const saved = new Set<string>();
  const doneTasks = new Set<string>();
  for (const entry of Object.values(entries)) {
    if (entry.kind !== 'airdrop') continue;
    saved.add(entryTaskProjectKey(entry));
    for (const key of entry.doneTaskKeys) doneTasks.add(key);
  }
  return { saved, doneTasks };
}

/** True when the entry carries user-entered edits or checklist progress that untracking would erase. */
export function hasTrackerUserData(entry: TrackerEntry): boolean {
  return (
    entry.status !== 'pending' ||
    entry.statusManual ||
    entry.priority !== '' ||
    entry.walletTag.trim() !== '' ||
    entry.notes.trim() !== '' ||
    entry.doneTaskKeys.length > 0 ||
    entry.customTasks.length > 0
  );
}


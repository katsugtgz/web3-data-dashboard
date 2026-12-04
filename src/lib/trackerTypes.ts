import type { Grade, RiskLevel } from '../../shared/types';

/** Lifecycle state a tracked project can be in. */
export type TrackerStatus = 'pending' | 'ongoing' | 'done' | 'claimed' | 'skipped';

/** Optional user priority; empty string means unset. */
export type TrackerPriority = '' | 'high' | 'medium' | 'low';

export type TrackerEntityKind = 'airdrop' | 'drop';

/** User-authored checklist item, available on both cards and drops. */
export interface CustomTask {
  id: string;
  title: string;
  done: boolean;
  url?: string | null;
}

/** Catalog task captured at track time so removed sheet rows stay exportable. */
export interface TrackerTaskSnapshot {
  key: string;
  title: string;
  type: string;
  cost?: number;
  url?: string | null;
  closed?: boolean;
}

/**
 * Lightweight metadata copy. Keeps a tracked item readable and exportable after
 * it leaves the live feed, without storing logos, HTML, or full source posts.
 */
export interface TrackedSnapshot {
  name: string;
  ticker?: string | null;
  chains: string[];
  tier?: Grade | null;
  funding?: string;
  score?: number;
  deadline?: string | null;
  url?: string | null;
  source?: string;
  riskLevel?: RiskLevel;
  tasks?: TrackerTaskSnapshot[];
  capturedAt: number;
}

export interface TrackerEntry {
  /** Canonical identity: `airdrop:<cardStorageKey>` or `drop:<item.id>`. */
  key: string;
  kind: TrackerEntityKind;
  status: TrackerStatus;
  /** True once the user picked a status from the dropdown; auto-sync stops overriding it. */
  statusManual: boolean;
  /** Timestamp when the user explicitly reset a manual status back to auto, so merging an older manual backup cannot resurrect the old manual pick. */
  statusResetAt?: number;
  priority: TrackerPriority;
  walletTag: string;
  notes: string;
  /** Keys created by `taskStorageKey(projectKey, title, type, occurrence)`. */
  doneTaskKeys: string[];
  /** Catalog task keys the user un-ticked, so an older backup merge cannot resurrect them. */
  doneTaskTombstones?: string[];
  customTasks: CustomTask[];
  /** Custom task ids the user removed, so an older backup merge cannot resurrect them. */
  customTaskTombstones?: string[];
  addedAt: number;
  updatedAt: number;
  snapshot: TrackedSnapshot;
}

export interface TrackerStoreV1 {
  version: 1;
  entries: Record<string, TrackerEntry>;
}

export interface BackupPayload {
  schema: 'web3-radar-tracker-v1';
  exportedAt: string;
  entries: TrackerEntry[];
}

export const TRACKER_STORAGE_KEY = 'radar.tracker.v1';
export const TRACKER_BACKUP_SCHEMA = 'web3-radar-tracker-v1';

export const TRACKER_STATUSES: readonly TrackerStatus[] = ['pending', 'ongoing', 'done', 'claimed', 'skipped'];

export const TRACKER_STATUS_LABEL: Record<TrackerStatus, string> = {
  pending: 'Pending',
  ongoing: 'Ongoing',
  done: 'Done',
  claimed: 'Claimed',
  skipped: 'Skipped',
};

/** Comma-delimited status labels for spreadsheet dropdown validation. */
export const TRACKER_STATUS_CSV = TRACKER_STATUSES.map(s => TRACKER_STATUS_LABEL[s]).join(',');

export const TRACKER_PRIORITIES: readonly Exclude<TrackerPriority, ''>[] = ['high', 'medium', 'low'];

export const TRACKER_PRIORITY_LABEL: Record<Exclude<TrackerPriority, ''>, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

/** Comma-delimited priority labels for spreadsheet dropdown validation. */
export const TRACKER_PRIORITY_CSV = TRACKER_PRIORITIES.map(p => TRACKER_PRIORITY_LABEL[p]).join(',');

export const EMPTY_TRACKER_STORE: TrackerStoreV1 = { version: 1, entries: {} };

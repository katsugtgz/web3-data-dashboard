import { useCallback, useMemo, useState } from 'react';
import type { TrackerEntry, TrackerPriority, TrackerStatus } from '../lib/trackerTypes';
import type { EntryProgress } from '../lib/trackerStorage';

export type TrackerStatusFilter = 'all' | TrackerStatus;
export type TrackerSourceFilter = 'all' | 'airdrop' | 'drop';
export type TrackerPriorityFilter = 'all' | 'unset' | TrackerPriority;
export type TrackerSortKey = 'updated' | 'status' | 'priority' | 'progress' | 'score' | 'name';

export interface TrackerViewRow {
  entry: TrackerEntry;
  progress: EntryProgress;
  searchText: string;
}

const STATUS_ORDER: Record<TrackerStatus, number> = {
  ongoing: 0,
  pending: 1,
  done: 2,
  claimed: 3,
  skipped: 4,
};

const PRIORITY_ORDER: Record<TrackerPriority, number> = { high: 0, medium: 1, low: 2, '': 3 };

function matchesStatus(row: TrackerViewRow, filter: TrackerStatusFilter): boolean {
  return filter === 'all' || row.entry.status === filter;
}

function matchesPriority(row: TrackerViewRow, filter: TrackerPriorityFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'unset') return row.entry.priority === '';
  return row.entry.priority === filter;
}

/** Case-insensitive match across name, ticker, chains, wallet tag, and notes. */
export function matchesSearch(row: TrackerViewRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.searchText.includes(q);
}

export function sortRows(rows: readonly TrackerViewRow[], sort: TrackerSortKey): TrackerViewRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    switch (sort) {
      case 'status':
        return STATUS_ORDER[a.entry.status] - STATUS_ORDER[b.entry.status] || b.entry.updatedAt - a.entry.updatedAt;
      case 'priority':
        return PRIORITY_ORDER[a.entry.priority] - PRIORITY_ORDER[b.entry.priority] || b.entry.updatedAt - a.entry.updatedAt;
      case 'progress':
        return b.progress.percent - a.progress.percent || b.entry.updatedAt - a.entry.updatedAt;
      case 'score':
        return (b.entry.snapshot.score ?? -1) - (a.entry.snapshot.score ?? -1) || b.entry.updatedAt - a.entry.updatedAt;
      case 'name':
        return a.entry.snapshot.name.localeCompare(b.entry.snapshot.name);
      default:
        return b.entry.updatedAt - a.entry.updatedAt;
    }
  });
  return copy;
}

export interface TrackerFilterState {
  status: TrackerStatusFilter;
  source: TrackerSourceFilter;
  priority: TrackerPriorityFilter;
  wallet: string;
  query: string;
  sort: TrackerSortKey;
  visible: TrackerViewRow[];
  counts: Record<TrackerStatus | 'total', number>;
  walletTags: string[];
  hasAnyFilter: boolean;
  setStatus: (next: TrackerStatusFilter) => void;
  setSource: (next: TrackerSourceFilter) => void;
  setPriority: (next: TrackerPriorityFilter) => void;
  setWallet: (next: string) => void;
  setQuery: (next: string) => void;
  setSort: (next: TrackerSortKey) => void;
  resetFilters: () => void;
}

export function buildTrackerViewRows(
  entries: readonly TrackerEntry[],
  progressOf: (entry: TrackerEntry) => EntryProgress,
): TrackerViewRow[] {
  return entries.map(entry => ({
    entry,
    progress: progressOf(entry),
    searchText: [
      entry.snapshot.name,
      entry.snapshot.ticker ?? '',
      entry.snapshot.chains.join(' '),
      entry.walletTag,
      entry.notes,
    ]
      .join(' ')
      .toLowerCase(),
  }));
}

export function filterTrackerViewRows(
  rows: readonly TrackerViewRow[],
  filters: {
    status: TrackerStatusFilter;
    source: TrackerSourceFilter;
    priority: TrackerPriorityFilter;
    wallet: string;
    query: string;
  },
): TrackerViewRow[] {
  return rows.filter(
    row =>
      matchesStatus(row, filters.status) &&
      (filters.source === 'all' || row.entry.kind === filters.source) &&
      matchesPriority(row, filters.priority) &&
      (!filters.wallet || row.entry.walletTag === filters.wallet) &&
      matchesSearch(row, filters.query),
  );
}

/** Filter, search, sort, and KPI counts for the Tracker tab. */
export function useTrackerFilters(rows: readonly TrackerViewRow[]): TrackerFilterState {
  const [status, setStatus] = useState<TrackerStatusFilter>('all');
  const [source, setSource] = useState<TrackerSourceFilter>('all');
  const [priority, setPriority] = useState<TrackerPriorityFilter>('all');
  const [wallet, setWallet] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackerSortKey>('updated');

  const counts = useMemo(() => {
    const next: Record<TrackerStatus | 'total', number> = {
      total: rows.length,
      pending: 0,
      ongoing: 0,
      done: 0,
      claimed: 0,
      skipped: 0,
    };
    for (const row of rows) next[row.entry.status] += 1;
    return next;
  }, [rows]);

  const walletTags = useMemo(() => {
    const tags = new Set<string>();
    for (const row of rows) if (row.entry.walletTag) tags.add(row.entry.walletTag);
    return [...tags].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  // A wallet tag vanishes once its last entry is retagged or removed. Fall back to
  // 'all' then so the list never goes empty for a tag the dropdown cannot show.
  const activeWallet = walletTags.includes(wallet) ? wallet : '';

  const visible = useMemo(
    () => sortRows(filterTrackerViewRows(rows, { status, source, priority, wallet: activeWallet, query }), sort),
    [rows, status, source, priority, activeWallet, query, sort],
  );

  const resetFilters = useCallback(() => {
    setStatus('all');
    setSource('all');
    setPriority('all');
    setWallet('');
    setQuery('');
  }, []);

  return {
    status,
    source,
    priority,
    wallet: activeWallet,
    query,
    sort,
    visible,
    counts,
    walletTags,
    hasAnyFilter: status !== 'all' || source !== 'all' || priority !== 'all' || activeWallet !== '' || query.trim() !== '',
    setStatus,
    setSource,
    setPriority,
    setWallet,
    setQuery,
    setSort,
    resetFilters,
  };
}

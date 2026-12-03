import { useCallback, useMemo, useState, type RefObject } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import { exportStem } from '../lib/export/model';
import { downloadBlob } from '../lib/clipboard';
import type { TrackerPanelProps } from '../components/TrackerPanel';
import type { FormatTab } from '../components/ExportModal';
import type { ToastState } from '../components/Toast';
import { trackerKeyForCard } from '../lib/trackerStorage';
import type { TrackerApi } from './useTracker';

interface Input {
  tracker: TrackerApi;
  searchRef: RefObject<HTMLInputElement | null>;
  /** Active tab; the 'Current view' export scope covers only the open panel. */
  tab: string;
  /** Everything the Airdrops and Drops filters keep, before their page limits. */
  filteredCards: readonly Card[];
  filteredDrops: readonly FeedItem[];
  onOpenExport: (scope: ExportScope, tab?: FormatTab) => void;
  onSelectTab: (id: string) => void;
  onBackupDone: (toast: ToastState) => void;
  /** Optional untrack wrapper (e.g. Undo toast) overriding `tracker.untrack` for row removal. */
  onUntrack?: (key: string) => void;
}

export interface TrackerWiring {
  trackerProps: TrackerPanelProps;
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
  hasCurrentView: boolean;
}

const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * Tracker panel props plus the visible-item keys that drive the filtered export
 * scope. Keeps App a composition shell.
 */
export function useTrackerWiring({
  tracker,
  searchRef,
  tab,
  filteredCards,
  filteredDrops,
  onOpenExport,
  onSelectTab,
  onBackupDone,
  onUntrack,
}: Input): TrackerWiring {
  // Only the open panel is the "Current view"; the other panel's set stays empty.
  const visibleCardKeys = useMemo(
    () => (tab === 'airdrops' ? new Set(filteredCards.map(trackerKeyForCard)) : NO_KEYS),
    [tab, filteredCards],
  );
  const visibleDropIds = useMemo(
    () => (tab === 'drops' ? new Set(filteredDrops.map(item => item.id)) : NO_KEYS),
    [tab, filteredDrops],
  );

  const backup = useCallback(() => {
    downloadBlob(
      `${exportStem('web3-radar-tracker-backup', Date.now())}.json`,
      JSON.stringify(tracker.exportBackup(), null, 2),
      'application/json',
    );
    onBackupDone({ message: 'Backup downloaded.', tone: 'ok' });
  }, [onBackupDone, tracker]);

  const trackerProps = useMemo<TrackerPanelProps>(
    () => ({
      entries: tracker.tracked,
      searchRef,
      onSetStatus: tracker.setStatus,
      onSetPriority: tracker.setPriority,
      onSetWalletTag: tracker.setWalletTag,
      onSetNotes: tracker.setNotes,
      onToggleTask: tracker.toggleTask,
      onResetStatus: tracker.resetStatus,
      onAddCustomTask: tracker.addCustomTask,
      onToggleCustomTask: tracker.toggleCustomTask,
      onRemoveCustomTask: tracker.removeCustomTask,
      onRemoveEntry: onUntrack ?? tracker.untrack,
      onOpenExport,
      onBackup: backup,
      onRestore: () => onOpenExport('tracked', 'backup'),
      onGoAirdrops: () => onSelectTab('airdrops'),
      onGoDrops: () => onSelectTab('drops'),
    }),
    [backup, onOpenExport, onSelectTab, onUntrack, searchRef, tracker],
  );

  const hasCurrentView = tab === 'airdrops' || tab === 'drops';
  return { trackerProps, visibleCardKeys, visibleDropIds, hasCurrentView };
}

export interface ExportDialogState {
  open: boolean;
  scope: ExportScope;
  /** Format tab the dialog opens on; undefined leaves it on the default Excel / Sheets tab. */
  tab: FormatTab | undefined;
  toast: ToastState | null;
  openAt: (scope: ExportScope, tab?: FormatTab) => void;
  close: () => void;
  setToast: (toast: ToastState | null) => void;
}

/** Export dialog open/scope/tab/toast state, kept out of App's render body. */
export function useExportDialog(): ExportDialogState {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>('tracked');
  const [tab, setTab] = useState<FormatTab | undefined>(undefined);
  const [toast, setToast] = useState<ToastState | null>(null);
  const openAt = useCallback((next: ExportScope, nextTab?: FormatTab) => {
    setScope(next);
    setTab(nextTab);
    setToast(null);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return useMemo(
    () => ({ open, scope, tab, toast, openAt, close, setToast }),
    [open, scope, tab, toast, openAt, close],
  );
}

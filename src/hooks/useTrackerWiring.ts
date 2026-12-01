import { useCallback, useMemo, useState, type RefObject } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import { exportStem } from '../lib/export/model';
import { downloadBlob } from '../lib/clipboard';
import type { TrackerPanelProps } from '../components/TrackerPanel';
import type { TrackerApi } from './useTracker';

interface Input {
  tracker: TrackerApi;
  searchRef: RefObject<HTMLInputElement | null>;
  renderedCards: readonly Card[];
  renderedDrops: readonly FeedItem[];
  onOpenExport: (scope: ExportScope) => void;
  onSelectTab: (id: string) => void;
  onBackupDone: (message: string) => void;
}

export interface TrackerWiring {
  trackerProps: TrackerPanelProps;
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
}

/**
 * Tracker panel props plus the visible-item keys that drive the filtered export
 * scope. Keeps App a composition shell.
 */
export function useTrackerWiring({
  tracker,
  searchRef,
  renderedCards,
  renderedDrops,
  onOpenExport,
  onSelectTab,
  onBackupDone,
}: Input): TrackerWiring {
  const visibleCardKeys = useMemo(
    () => new Set(renderedCards.map(card => `airdrop:${card.id ?? card.n}`)),
    [renderedCards],
  );
  const visibleDropIds = useMemo(() => new Set(renderedDrops.map(item => item.id)), [renderedDrops]);

  const backup = useCallback(() => {
    downloadBlob(
      `${exportStem('web3-radar-tracker-backup', Date.now())}.json`,
      JSON.stringify(tracker.exportBackup(), null, 2),
      'application/json',
    );
    onBackupDone('Backup downloaded.');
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
      onAddCustomTask: tracker.addCustomTask,
      onToggleCustomTask: tracker.toggleCustomTask,
      onRemoveCustomTask: tracker.removeCustomTask,
      onRemoveEntry: tracker.untrack,
      onOpenExport,
      onBackup: backup,
      onRestore: () => onOpenExport('tracked'),
      onGoAirdrops: () => onSelectTab('airdrops'),
      onGoDrops: () => onSelectTab('drops'),
    }),
    [backup, onOpenExport, onSelectTab, searchRef, tracker],
  );

  return { trackerProps, visibleCardKeys, visibleDropIds };
}

export interface ExportDialogState {
  open: boolean;
  scope: ExportScope;
  toast: string | null;
  openAt: (scope: ExportScope) => void;
  close: () => void;
  setToast: (message: string | null) => void;
}

/** Export dialog open/scope/toast state, kept out of App's render body. */
export function useExportDialog(): ExportDialogState {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>('tracked');
  const [toast, setToast] = useState<string | null>(null);
  const openAt = useCallback((next: ExportScope) => {
    setScope(next);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return useMemo(() => ({ open, scope, toast, openAt, close, setToast }), [open, scope, toast, openAt, close]);
}

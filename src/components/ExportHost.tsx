import { lazy, Suspense } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import { ChunkErrorBoundary } from './ChunkErrorBoundary';
import type { FormatTab } from './ExportModal';
import type { ToastState } from './Toast';

const ExportModalLazy = lazy(() => import('./ExportModal').then(m => ({ default: m.ExportModal })));

interface Props {
  open: boolean;
  scope: ExportScope;
  hasCurrentView?: boolean;
  tab?: FormatTab;
  status?: ToastState | null;
  entries: readonly TrackerEntry[];
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
  onToast: (toast: ToastState) => void;
  onClose: () => void;
  onExportBackup: () => BackupPayload;
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => number;
}

/**
 * Lazily mounts the export dialog, keeping the modal chunk out of the initial
 * bundle and App free of export plumbing. Toasts render in AppDialogs.
 */
export function ExportHost({
  open,
  scope,
  hasCurrentView,
  tab,
  status,
  entries,
  cards,
  drops,
  visibleCardKeys,
  visibleDropIds,
  onToast,
  onClose,
  onExportBackup,
  onImportBackup,
}: Props) {
  return (
    <>
      {open && (
        <ChunkErrorBoundary label="export" onReset={onClose}>
          <Suspense fallback={null}>
            <ExportModalLazy
              open={open}
              onClose={onClose}
              entries={entries}
              cards={cards}
              drops={drops}
              visibleCardKeys={visibleCardKeys}
              visibleDropIds={visibleDropIds}
              initialScope={scope}
              hasCurrentView={hasCurrentView}
              initialTab={tab}
              status={status ?? null}
              toast={onToast}
              onExportBackup={onExportBackup}
              onImportBackup={onImportBackup}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
    </>
  );
}

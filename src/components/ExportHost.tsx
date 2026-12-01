import { lazy, Suspense } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import { ChunkErrorBoundary } from './ChunkErrorBoundary';
import { Toast } from './Toast';

const ExportModalLazy = lazy(() => import('./ExportModal').then(m => ({ default: m.ExportModal })));

interface Props {
  open: boolean;
  scope: ExportScope;
  entries: readonly TrackerEntry[];
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
  toast: string | null;
  onToast: (message: string) => void;
  onDismissToast: () => void;
  onClose: () => void;
  onExportBackup: () => BackupPayload;
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => void;
}

/**
 * Lazily mounts the export dialog and its toast, keeping the modal chunk out of
 * the initial bundle and App free of export plumbing.
 */
export function ExportHost({
  open,
  scope,
  entries,
  cards,
  drops,
  visibleCardKeys,
  visibleDropIds,
  toast,
  onToast,
  onDismissToast,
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
              toast={onToast}
              onExportBackup={onExportBackup}
              onImportBackup={onImportBackup}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
      {toast && <Toast toast={{ message: toast, tone: 'ok' }} onDismiss={onDismissToast} />}
    </>
  );
}

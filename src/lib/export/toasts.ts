import type { ToastState } from '../../components/Toast';

export type ExportFailure = 'file' | 'clipboard';

/** Toast for an export step that failed. A blocked clipboard is not about scope size. */
export function exportFailureToast(kind: ExportFailure): ToastState {
  return kind === 'clipboard'
    ? { message: 'Copy failed. The browser blocked clipboard access. Download the file instead.', tone: 'warn' }
    : { message: 'Export failed. Try a smaller scope.', tone: 'warn' };
}

/** Toast after a restore. `skipped` counts backup entries the tracker refused at its entry limit. */
export function restoreToast(total: number, mode: 'merge' | 'replace', skipped: number): ToastState {
  if (skipped > 0) {
    const restored = Math.max(0, total - skipped);
    return {
      message: `Restored ${restored} of ${total} entries (${mode}). ${skipped} skipped because the tracker is at its entry limit.`,
      tone: 'warn',
    };
  }
  return { message: `Restored ${total} entries (${mode}).`, tone: 'ok' };
}

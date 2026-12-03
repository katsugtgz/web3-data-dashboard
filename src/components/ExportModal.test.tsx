import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import * as exportModel from '../lib/export/model';
import { ExportModal, ReplaceConfirm, type ExportModalProps } from './ExportModal';
import { createHookHarness, type RenderedElement } from './hookTestHarness';
import { exportFailureToast, restoreToast } from '../lib/export/toasts';

const noop = () => {};
const emptyBackup = { schema: 'web3-radar-tracker-v1' as const, exportedAt: '', entries: [] };

const renderModal = (over: Partial<ExportModalProps> = {}) =>
  renderToStaticMarkup(
    <ExportModal
      open
      onClose={noop}
      entries={[]}
      cards={[]}
      drops={[]}
      toast={noop}
      onExportBackup={() => emptyBackup}
      onImportBackup={() => 0}
      buildDataset={countingBuildDataset}
      {...over}
    />,
  );

const RISK_LABEL = 'Include RISK-flagged catalog items';

// Counts renders that build the export dataset during render. Injected through
// the prop (not `mock.module`, which is process-global in Bun and would poison
// other test files).
const datasetBuilds = { count: 0 };
const countingBuildDataset: typeof exportModel.buildDataset = input => {
  datasetBuilds.count += 1;
  return exportModel.buildDataset(input);
};

function createInteractiveModal(props: ExportModalProps) {
  const harness = createHookHarness();
  let lastFind: ((pred: (el: RenderedElement) => boolean) => RenderedElement) | null = null;
  let lastElements: RenderedElement[] = [];

  const render = () => {
    const out = harness.renderTree(ExportModal, props, {
      unwrapRenderProp: ['ModalDrawer'],
      skipComponents: ['CopyStatusBanner'],
    });
    lastElements = out.elements;
    lastFind = out.find;
    return lastElements;
  };

  const find = (pred: (el: RenderedElement) => boolean) => {
    if (!lastFind) throw new Error('render() must be called before find()');
    return lastFind(pred);
  };

  return { render, find, focused: harness.focused, unmount: harness.unmount };
}

describe('export failure toast', () => {
  test('a failed export is a warning, not a success toast', () => {
    expect(exportFailureToast('file')).toEqual({ message: 'Export failed. Try a smaller scope.', tone: 'warn' });
  });

  test('a clipboard failure gets its own message without the smaller-scope advice', () => {
    const toast = exportFailureToast('clipboard');
    expect(toast.tone).toBe('warn');
    expect(toast.message).not.toContain('smaller scope');
    expect(toast.message).not.toBe(exportFailureToast('file').message);
  });
});

describe('replace restore confirmation', () => {
  test('states what replace deletes and how many entries the backup brings, with a way back', () => {
    const html = renderToStaticMarkup(
      <ReplaceConfirm trackedCount={3} backupCount={5} onConfirm={noop} onCancel={noop} />,
    );
    expect(html).toContain('Replace deletes all 3 tracked projects and their checklists.');
    expect(html).toContain('It restores 5 entries from the backup.');
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('>Replace everything<');
    expect(html).toContain('>Cancel<');
  });

  test('returns focus to the Restore button on cancel and to the textarea after confirming replace', async () => {
    const validBackupJson = JSON.stringify({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-01-01T00:00:00.000Z',
      entries: [],
    });

    const cancelFlow = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'button' && el.text === 'Replace').props.onClick();
    cancelFlow.render();
    await cancelFlow.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'button' && el.text === 'Cancel').props.onClick();
    cancelFlow.render();
    expect(cancelFlow.focused).toEqual(['button:Cancel', 'button:Restore']);

    const confirmFlow = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'button' && el.text === 'Replace').props.onClick();
    confirmFlow.render();
    await confirmFlow.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'button' && el.text === 'Replace everything').props.onClick();
    confirmFlow.render();
    expect(confirmFlow.focused).toEqual(['button:Cancel', 'textarea:textarea']);

    const mergeFlow = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    mergeFlow.render();
    mergeFlow.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    mergeFlow.render();
    await mergeFlow.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    mergeFlow.render();
    expect(mergeFlow.focused).toEqual(['textarea:textarea']);

    cancelFlow.unmount();
    confirmFlow.unmount();
    mergeFlow.unmount();
  });

  test('preserves pasted backup JSON, restore mode, and pending replace confirmation across format tab switches', async () => {
    const validBackupJson = JSON.stringify({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-01-01T00:00:00.000Z',
      entries: [],
    });

    const modal = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    modal.render();
    modal.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    modal.render();
    modal.find(el => el.type === 'button' && el.text === 'Replace').props.onClick();
    modal.render();
    await modal.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    modal.render();
    expect(modal.find(el => el.type === 'button' && el.text === 'Replace everything')).toBeDefined();

    // Switch away to CSV and back to Backup.
    modal.find(el => el.type === 'button' && el.text === 'CSV').props.onClick();
    modal.render();
    modal.find(el => el.type === 'button' && el.text === 'Backup').props.onClick();
    modal.render();

    expect(modal.find(el => el.type === 'textarea').props.value).toBe(validBackupJson);
    expect(modal.find(el => el.type === 'button' && el.text === 'Replace').props['aria-pressed']).toBe(true);
    expect(modal.find(el => el.type === 'button' && el.text === 'Replace everything')).toBeDefined();
    modal.unmount();
  });
});

describe('export scope options', () => {
  test('the RISK checkbox shows only for catalog scopes, where it filters rows', () => {
    expect(renderModal({ initialScope: 'tracked' })).not.toContain(RISK_LABEL);
    expect(renderModal({ initialScope: 'filtered' })).toContain(RISK_LABEL);
    expect(renderModal({ initialScope: 'all' })).toContain(RISK_LABEL);
  });

  test('a tracked-scope render does not build the catalog dataset for the risk note', () => {
    datasetBuilds.count = 0;
    renderModal({ initialScope: 'tracked' });
    expect(datasetBuilds.count).toBe(0);
    renderModal({ initialScope: 'all' });
    expect(datasetBuilds.count).toBe(1);
  });

  test('omits Current view and falls back to Tracked when hasCurrentView is false', () => {
    expect(renderModal()).toContain('>Current view<');

    datasetBuilds.count = 0;
    const html = renderModal({ hasCurrentView: false, initialScope: 'filtered' });
    expect(html).not.toContain('Current view');
    expect(html).not.toContain(RISK_LABEL);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Tracked \(0\)<\/button>/);
    expect(datasetBuilds.count).toBe(0);

    const allHtml = renderModal({ hasCurrentView: false, initialScope: 'all' });
    expect(allHtml).not.toContain('Current view');
    expect(allHtml).toContain(RISK_LABEL);
    expect(allHtml).toMatch(/aria-pressed="true"[^>]*>All loaded<\/button>/);
  });
});

describe('export status banner inside modal', () => {
  test('renders ok and warn export status messages inside the dialog body', () => {
    const okHtml = renderModal({ status: { message: 'Excel workbook downloaded.', tone: 'ok' } });
    expect(okHtml).toContain('copy-status-ok');
    expect(okHtml).toContain('Excel workbook downloaded.');

    const warnHtml = renderModal({ status: { message: 'Export failed. Try a smaller scope.', tone: 'warn' } });
    expect(warnHtml).toContain('copy-status-warn');
    expect(warnHtml).toContain('Export failed. Try a smaller scope.');

    const emptyHtml = renderModal({ status: null });
    expect(emptyHtml).not.toContain('copy-status-ok');
    expect(emptyHtml).not.toContain('copy-status-warn');
  });
});

describe('export dialog tabs', () => {
  test('opens on the Excel / Sheets tab by default and on the backup tab on request', () => {
    const sheets = renderModal();
    expect(sheets).toContain('Download styled .xlsx');
    expect(sheets).not.toContain('Download JSON backup');
    const backup = renderModal({ initialTab: 'backup' });
    expect(backup).toContain('Download JSON backup');
    expect(backup).not.toContain('Download styled .xlsx');
  });
});

describe('restore toast', () => {
  test('confirms the restored count and mode', () => {
    expect(restoreToast(5, 'merge', 0)).toEqual({ message: 'Restored 5 entries (merge).', tone: 'ok' });
  });

  test('warns when the tracker skipped entries at its limit', () => {
    expect(restoreToast(5, 'replace', 2)).toEqual({
      message: 'Restored 3 of 5 entries (replace). 2 skipped because the tracker is at its entry limit.',
      tone: 'warn',
    });
  });
});

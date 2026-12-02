import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import * as exportModel from '../lib/export/model';
import { ExportModal, ReplaceConfirm, type ExportModalProps } from './ExportModal';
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
      {...over}
    />,
  );

const RISK_LABEL = 'Include RISK-flagged catalog items';

// Counts renders that build the export dataset during render.
const datasetBuilds = { count: 0 };
const realBuildDataset = exportModel.buildDataset;
mock.module('../lib/export/model', () => ({
  ...exportModel,
  buildDataset: (input: exportModel.BuildDatasetInput) => {
    datasetBuilds.count += 1;
    return realBuildDataset(input);
  },
}));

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

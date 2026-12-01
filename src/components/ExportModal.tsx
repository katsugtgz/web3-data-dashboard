import { useState } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import { buildDataset, exportStem } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import { copyText, downloadBlob } from '../lib/clipboard';
import { ModalDrawer } from './ModalDrawer';
import { DownloadIcon, XIcon } from './Icons';

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  entries: readonly TrackerEntry[];
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys?: ReadonlySet<string>;
  visibleDropIds?: ReadonlySet<string>;
  initialScope?: ExportScope;
  toast: (message: string) => void;
  onExportBackup: () => BackupPayload;
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => void;
}

type FormatTab = 'sheets' | 'csv' | 'notion' | 'obsidian' | 'backup';

const FORMAT_TABS: { id: FormatTab; label: string }[] = [
  { id: 'sheets', label: 'Excel / Sheets' },
  { id: 'csv', label: 'CSV' },
  { id: 'notion', label: 'Notion' },
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'backup', label: 'Backup' },
];

function entryRecord(entries: readonly TrackerEntry[]): Record<string, TrackerEntry> {
  const record: Record<string, TrackerEntry> = {};
  for (const entry of entries) record[entry.key] = entry;
  return record;
}

/** Export and backup dialog. Every format is generated locally, on demand. */
export function ExportModal({
  open,
  onClose,
  entries,
  cards,
  drops,
  visibleCardKeys,
  visibleDropIds,
  initialScope = 'tracked',
  toast,
  onExportBackup,
  onImportBackup,
}: ExportModalProps) {
  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [includeRisk, setIncludeRisk] = useState(false);
  const [tab, setTab] = useState<FormatTab>('sheets');
  const [busy, setBusy] = useState(false);
  const [restoreText, setRestoreText] = useState('');
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');

  const dataset = () => buildDataset({
    scope,
    entries: entryRecord(entries),
    cards,
    drops,
    visibleCardKeys,
    visibleDropIds,
    includeRisk,
    now: Date.now(),
  });

  const run = async (label: string, task: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await task();
      toast(label);
    } catch {
      toast('Export failed. Try a smaller scope.');
    } finally {
      setBusy(false);
    }
  };

  const exportXlsx = () =>
    run('Excel workbook downloaded.', async () => {
      const { buildXlsx } = await import('../lib/export/xlsx');
      const data = dataset();
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.xlsx`, buildXlsx(data), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    });

  const exportProjectsCsv = () =>
    run('Projects CSV downloaded.', async () => {
      const { buildProjectsCsv } = await import('../lib/export/csv');
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.csv`, `﻿${buildProjectsCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const exportTasksCsv = () =>
    run('Tasks CSV downloaded.', async () => {
      const { buildTasksCsv } = await import('../lib/export/csv');
      downloadBlob(`${exportStem('web3-radar-tasks', Date.now())}.csv`, `﻿${buildTasksCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const copyTsv = () =>
    run('Copied. Paste into Google Sheets with Ctrl+V.', async () => {
      const { buildSheetsTsv } = await import('../lib/export/csv');
      const ok = await copyText(buildSheetsTsv(dataset()));
      if (!ok) throw new Error('clipboard unavailable');
    });

  const exportNotionCsv = () =>
    run('Notion CSV downloaded.', async () => {
      const { buildNotionCsv } = await import('../lib/export/notion');
      downloadBlob(`${exportStem('web3-radar-notion-db', Date.now())}.csv`, `﻿${buildNotionCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const copyNotionMarkdown = () =>
    run('Notion checklist copied.', async () => {
      const { buildNotionMarkdown } = await import('../lib/export/notion');
      const ok = await copyText(buildNotionMarkdown(dataset()));
      if (!ok) throw new Error('clipboard unavailable');
    });

  const exportObsidianMarkdown = () =>
    run('Markdown downloaded.', async () => {
      const { buildObsidianMarkdown } = await import('../lib/export/obsidian');
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.md`, buildObsidianMarkdown(dataset()), 'text/markdown;charset=utf-8');
    });

  const exportObsidianVault = () =>
    run('Obsidian vault downloaded.', async () => {
      const { buildObsidianVault } = await import('../lib/export/obsidian');
      downloadBlob(`${exportStem('web3-radar-obsidian-vault', Date.now())}.zip`, buildObsidianVault(dataset()), 'application/zip');
    });

  const downloadBackup = () => {
    const payload = onExportBackup();
    downloadBlob(`${exportStem('web3-radar-tracker-backup', Date.now())}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast('Backup downloaded.');
  };

  const applyRestore = async () => {
    const { parseBackup } = await import('../lib/trackerStorage');
    const parsed = parseBackup(restoreText);
    if (!parsed.ok) {
      toast(parsed.error);
      return;
    }
    onImportBackup(parsed.payload, restoreMode);
    setRestoreText('');
    toast(`Restored ${parsed.payload.entries.length} entries (${restoreMode}).`);
  };

  const riskNote = dataset().hiddenRiskCount;

  return (
    <ModalDrawer id="export-modal" labelledBy="export-modal-title" open={open} onClose={onClose}>
      {dismiss => (
        <div className="dlg-inner export-modal-inner">
          <div className="dlg-sticky-head">
            <div className="dlg-head">
              <div className="dlg-title-group">
                <h2 id="export-modal-title">Export tracker</h2>
              </div>
              <button type="button" className="dlg-x" onClick={() => { dismiss(); onClose(); }} aria-label="Close export dialog">
                <XIcon size={16} />
              </button>
            </div>
          </div>

          <div className="dlg-scroll-body">
            <section className="export-section" aria-label="Export scope">
              <h3>Scope</h3>
              <div className="seg-group seg-group-compact" role="group" aria-label="Export scope">
                <button type="button" className="seg-btn" aria-pressed={scope === 'tracked'} onClick={() => setScope('tracked')}>
                  Tracked ({entries.length})
                </button>
                <button type="button" className="seg-btn" aria-pressed={scope === 'filtered'} onClick={() => setScope('filtered')}>
                  Current view
                </button>
                <button type="button" className="seg-btn" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
                  All loaded
                </button>
              </div>
              <label className="export-check">
                <input type="checkbox" checked={includeRisk} onChange={event => setIncludeRisk(event.target.checked)} />
                <span>
                  Include RISK-flagged catalog items
                  {riskNote > 0 ? ` (${riskNote} hidden)` : ''}
                </span>
              </label>
            </section>

            <div className="seg-group export-tabs" role="tablist" aria-label="Export format">
              {FORMAT_TABS.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className="seg-btn"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'sheets' && (
              <section className="export-section" aria-label="Excel and Google Sheets">
                <button type="button" className="btn" onClick={exportXlsx} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Download styled .xlsx</span>
                </button>
                <p className="note">
                  Three sheets: Tracker, Task Checklist, and Summary. Includes header freeze, filters, status dropdowns, colored status fills, and live progress formulas. Opens in Excel, and in Google Sheets through File, Import.
                </p>
                <button type="button" className="btn btn-subtle" onClick={copyTsv} disabled={busy}>
                  Copy as TSV for Google Sheets
                </button>
                <p className="note">Paste with Ctrl+V into an open sheet. Use the .xlsx file for colors and dropdowns.</p>
              </section>
            )}

            {tab === 'csv' && (
              <section className="export-section" aria-label="CSV exports">
                <button type="button" className="btn" onClick={exportProjectsCsv} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Projects CSV</span>
                </button>
                <button type="button" className="btn btn-subtle" onClick={exportTasksCsv} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Tasks CSV</span>
                </button>
                <p className="note">UTF-8 with BOM, RFC-4180 quoting, and formula-injection escaping. Projects CSV has one row per project; Tasks CSV has one row per task.</p>
              </section>
            )}

            {tab === 'notion' && (
              <section className="export-section" aria-label="Notion exports">
                <button type="button" className="btn" onClick={exportNotionCsv} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Notion database CSV</span>
                </button>
                <button type="button" className="btn btn-subtle" onClick={copyNotionMarkdown} disabled={busy}>
                  <span>Copy markdown checklist</span>
                </button>
                <p className="note">In Notion: New page, Import, CSV. The markdown checklist pastes as interactive to-do blocks.</p>
              </section>
            )}

            {tab === 'obsidian' && (
              <section className="export-section" aria-label="Obsidian exports">
                <button type="button" className="btn" onClick={exportObsidianVault} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Obsidian vault .zip</span>
                </button>
                <button type="button" className="btn btn-subtle" onClick={exportObsidianMarkdown} disabled={busy}>
                  <DownloadIcon size={14} />
                  <span>Single .md note</span>
                </button>
                <p className="note">The vault has a dashboard note with wikilinks and a dataview query, plus one note per project with YAML properties and checkboxes.</p>
              </section>
            )}

            {tab === 'backup' && (
              <section className="export-section" aria-label="Backup and restore">
                <button type="button" className="btn" onClick={downloadBackup}>
                  <DownloadIcon size={14} />
                  <span>Download JSON backup</span>
                </button>
                <label className="export-field">
                  <span>Restore from backup JSON</span>
                  <textarea
                    value={restoreText}
                    rows={4}
                    placeholder="Paste the contents of a backup file"
                    onChange={event => setRestoreText(event.target.value)}
                  />
                </label>
                <div className="seg-group seg-group-compact" role="group" aria-label="Restore mode">
                  <button type="button" className="seg-btn" aria-pressed={restoreMode === 'merge'} onClick={() => setRestoreMode('merge')}>
                    Merge
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={restoreMode === 'replace'} onClick={() => setRestoreMode('replace')}>
                    Replace
                  </button>
                </div>
                <button type="button" className="btn btn-subtle" onClick={applyRestore} disabled={!restoreText.trim()}>
                  Restore
                </button>
                <p className="note">Merge keeps the newer copy of each project and unions checklists. Replace overwrites everything.</p>
              </section>
            )}
          </div>
        </div>
      )}
    </ModalDrawer>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ExportScope } from '../lib/export/model';
import { buildDataset, exportStem } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import { copyText, downloadBlob } from '../lib/clipboard';
import { exportFailureToast, restoreToast, type ExportFailure } from '../lib/export/toasts';
import { CopyStatusBanner } from './CopyStatusBanner';
import { ModalDrawer } from './ModalDrawer';
import { DownloadIcon, XIcon } from './Icons';
import type { ToastState } from './Toast';

export type FormatTab = 'sheets' | 'csv' | 'notion' | 'obsidian' | 'backup';

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  entries: readonly TrackerEntry[];
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys?: ReadonlySet<string>;
  visibleDropIds?: ReadonlySet<string>;
  initialScope?: ExportScope;
  /** False when the active tab has no filterable catalog view, hiding the "Current view" option. */
  hasCurrentView?: boolean;
  /** Tab the dialog opens on. */
  initialTab?: FormatTab;
  /** Active export status rendered inside the top-layer dialog so it is visible and announced. */
  status?: ToastState | null;
  toast: (toast: ToastState) => void;
  onExportBackup: () => BackupPayload;
  /** Returns how many backup entries the tracker skipped because of its entry limit. */
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => number;
  /** Dataset builder; tests inject a counting wrapper instead of mocking the module. */
  buildDataset?: typeof buildDataset;
}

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

interface ReplaceConfirmProps {
  trackedCount: number;
  backupCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Second step of a replace-mode restore, rendered in place of the Restore button.
 * Focus lands on Cancel so a repeated Enter cannot confirm the delete by accident.
 */
export function ReplaceConfirm({ trackedCount, backupCount, onConfirm, onCancel }: ReplaceConfirmProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  const deleted =
    trackedCount === 0
      ? 'The tracker is empty, so replace deletes nothing.'
      : `Replace deletes all ${trackedCount} tracked ${trackedCount === 1 ? 'project' : 'projects'} and their checklists.`;

  return (
    <>
      <p className="note" role="alert">
        {deleted} It restores {backupCount} {backupCount === 1 ? 'entry' : 'entries'} from the backup. This cannot be
        undone. Download a JSON backup first if you want to keep the current tracker.
      </p>
      <button type="button" className="btn" onClick={onConfirm}>
        Replace everything
      </button>
      <button type="button" className="btn btn-subtle" ref={cancelRef} onClick={onCancel}>
        Cancel
      </button>
    </>
  );
}

interface BackupDraft {
  text: string;
  mode: 'merge' | 'replace';
  pending: BackupPayload | null;
}

interface BackupRestoreSectionProps {
  trackedCount: number;
  draft: BackupDraft;
  onChangeDraft: (updater: (prev: BackupDraft) => BackupDraft) => void;
  toast: (toast: ToastState) => void;
  onExportBackup: () => BackupPayload;
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => number;
}

/** Backup download and JSON restore tab, including replace confirmation and focus restoration. */
function BackupRestoreSection({
  trackedCount,
  draft,
  onChangeDraft,
  toast,
  onExportBackup,
  onImportBackup,
}: BackupRestoreSectionProps) {
  const { text: restoreText, mode: restoreMode, pending: pendingBackup } = draft;
  const restoreBtnRef = useRef<HTMLButtonElement>(null);
  const restoreTextareaRef = useRef<HTMLTextAreaElement>(null);
  const restoreFocusRef = useRef<'button' | 'textarea' | null>(null);

  useEffect(() => {
    if (pendingBackup !== null || restoreFocusRef.current === null) return;
    const target = restoreFocusRef.current;
    restoreFocusRef.current = null;
    const btn = restoreBtnRef.current;
    if (target === 'button' && btn && !btn.disabled) {
      btn.focus();
    } else {
      restoreTextareaRef.current?.focus();
    }
  }, [pendingBackup]);

  const downloadBackup = () => {
    const payload = onExportBackup();
    downloadBlob(`${exportStem('web3-radar-tracker-backup', Date.now())}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast({ message: 'Backup downloaded.', tone: 'ok' });
  };

  const commitRestore = (payload: BackupPayload) => {
    const skipped = onImportBackup(payload, restoreMode);
    restoreTextareaRef.current?.focus();
    onChangeDraft(prev => ({ ...prev, text: '', pending: null }));
    toast(restoreToast(payload.entries.length, restoreMode, skipped));
  };

  const applyRestore = async () => {
    const { parseBackup } = await import('../lib/trackerStorage');
    const parsed = parseBackup(restoreText);
    if (!parsed.ok) {
      toast({ message: parsed.error, tone: 'warn' });
      return;
    }
    // Replace deletes the whole tracker, so it waits for an explicit confirmation.
    if (restoreMode === 'replace') {
      onChangeDraft(prev => ({ ...prev, pending: parsed.payload }));
      return;
    }
    commitRestore(parsed.payload);
  };

  const selectRestoreMode = (mode: 'merge' | 'replace') => {
    onChangeDraft(prev => ({ ...prev, mode, pending: null }));
  };

  return (
    <section className="export-section" aria-label="Backup and restore">
      <button type="button" className="btn" onClick={downloadBackup}>
        <DownloadIcon size={14} />
        <span>Download JSON backup</span>
      </button>
      <label className="export-field">
        <span>Restore from backup JSON</span>
        <textarea
          ref={restoreTextareaRef}
          value={restoreText}
          rows={4}
          placeholder="Paste the contents of a backup file"
          onChange={event => {
            const nextText = event.target.value;
            onChangeDraft(prev => ({ ...prev, text: nextText, pending: null }));
          }}
        />
      </label>
      <div className="seg-group seg-group-compact" role="group" aria-label="Restore mode">
        <button type="button" className="seg-btn" aria-pressed={restoreMode === 'merge'} onClick={() => selectRestoreMode('merge')}>
          Merge
        </button>
        <button type="button" className="seg-btn" aria-pressed={restoreMode === 'replace'} onClick={() => selectRestoreMode('replace')}>
          Replace
        </button>
      </div>
      {pendingBackup ? (
        <ReplaceConfirm
          trackedCount={trackedCount}
          backupCount={pendingBackup.entries.length}
          onConfirm={() => commitRestore(pendingBackup)}
          onCancel={() => {
            restoreFocusRef.current = 'button';
            onChangeDraft(prev => ({ ...prev, pending: null }));
          }}
        />
      ) : (
        <button ref={restoreBtnRef} type="button" className="btn btn-subtle" onClick={applyRestore} disabled={!restoreText.trim()}>
          Restore
        </button>
      )}
      <p className="note">Merge keeps the newer copy of each project and unions checklists. Replace overwrites everything.</p>
    </section>
  );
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
  hasCurrentView = true,
  initialTab = 'sheets',
  status = null,
  toast,
  onExportBackup,
  onImportBackup,
  buildDataset: buildDatasetProp = buildDataset,
}: ExportModalProps) {
  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [includeRisk, setIncludeRisk] = useState(false);
  const [tab, setTab] = useState<FormatTab>(initialTab);
  const [busy, setBusy] = useState(false);
  // Kept in ExportModal so pasted JSON, mode, and a pending replace survive format tab switches.
  // ponytail: replace asks for confirmation instead of snapshotting the store first;
  // upgrade path: download the current backup automatically before a replace runs.
  const [backupDraft, setBackupDraft] = useState<BackupDraft>({ text: '', mode: 'merge', pending: null });

  const effectiveScope: ExportScope = !hasCurrentView && scope === 'filtered' ? 'tracked' : scope;

  const dataset = () =>
    buildDatasetProp({ scope: effectiveScope, entries: entryRecord(entries), cards, drops, visibleCardKeys, visibleDropIds, includeRisk, now: Date.now() });

  const run = async (label: string, failure: ExportFailure, task: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await task();
      toast({ message: label, tone: 'ok' });
    } catch (error) {
      console.error(`Export step "${label}" failed`, error);
      toast(exportFailureToast(failure));
    } finally {
      setBusy(false);
    }
  };

  const exportXlsx = () =>
    run('Excel workbook downloaded.', 'file', async () => {
      const { buildXlsx } = await import('../lib/export/xlsx');
      const data = dataset();
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.xlsx`, buildXlsx(data), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    });

  const exportProjectsCsv = () =>
    run('Projects CSV downloaded.', 'file', async () => {
      const { buildProjectsCsv } = await import('../lib/export/csv');
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.csv`, `﻿${buildProjectsCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const exportTasksCsv = () =>
    run('Tasks CSV downloaded.', 'file', async () => {
      const { buildTasksCsv } = await import('../lib/export/csv');
      downloadBlob(`${exportStem('web3-radar-tasks', Date.now())}.csv`, `﻿${buildTasksCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const copyTsv = () =>
    run('Copied. Paste into Google Sheets with Ctrl+V.', 'clipboard', async () => {
      const { buildSheetsTsv } = await import('../lib/export/csv');
      const ok = await copyText(buildSheetsTsv(dataset()));
      if (!ok) throw new Error('clipboard unavailable');
    });

  const exportNotionCsv = () =>
    run('Notion CSV downloaded.', 'file', async () => {
      const { buildNotionCsv } = await import('../lib/export/notion');
      downloadBlob(`${exportStem('web3-radar-notion-db', Date.now())}.csv`, `﻿${buildNotionCsv(dataset())}`, 'text/csv;charset=utf-8');
    });

  const copyNotionMarkdown = () =>
    run('Notion checklist copied.', 'clipboard', async () => {
      const { buildNotionMarkdown } = await import('../lib/export/notion');
      const ok = await copyText(buildNotionMarkdown(dataset()));
      if (!ok) throw new Error('clipboard unavailable');
    });

  const exportObsidianMarkdown = () =>
    run('Markdown downloaded.', 'file', async () => {
      const { buildObsidianMarkdown } = await import('../lib/export/obsidian');
      downloadBlob(`${exportStem('web3-radar-tracker', Date.now())}.md`, buildObsidianMarkdown(dataset()), 'text/markdown;charset=utf-8');
    });

  const exportObsidianVault = () =>
    run('Obsidian vault downloaded.', 'file', async () => {
      const { buildObsidianVault } = await import('../lib/export/obsidian');
      downloadBlob(`${exportStem('web3-radar-obsidian-vault', Date.now())}.zip`, buildObsidianVault(dataset()), 'application/zip');
    });

  // hiddenRiskCount does not depend on `now`, and tracked rows are never risk-filtered.
  const riskNote = useMemo(
    () => (effectiveScope === 'tracked' ? 0 : buildDatasetProp({ scope: effectiveScope, entries: entryRecord(entries), cards, drops, visibleCardKeys, visibleDropIds, includeRisk, now: 0 }).hiddenRiskCount),
    [effectiveScope, includeRisk, entries, cards, drops, visibleCardKeys, visibleDropIds, buildDatasetProp],
  );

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
            <CopyStatusBanner status={status} />

            <section className="export-section" aria-label="Export scope">
              <h3>Scope</h3>
              <div className="seg-group seg-group-compact" role="group" aria-label="Export scope">
                <button type="button" className="seg-btn" aria-pressed={effectiveScope === 'tracked'} onClick={() => setScope('tracked')}>
                  Tracked ({entries.length})
                </button>
                {hasCurrentView && (
                  <button type="button" className="seg-btn" aria-pressed={effectiveScope === 'filtered'} onClick={() => setScope('filtered')}>
                    Current view
                  </button>
                )}
                <button type="button" className="seg-btn" aria-pressed={effectiveScope === 'all'} onClick={() => setScope('all')}>
                  All loaded
                </button>
              </div>
              {/* Tracked rows are never filtered by risk, so the switch only applies to catalog scopes. */}
              {effectiveScope !== 'tracked' && (
                <label className="export-check">
                  <input type="checkbox" checked={includeRisk} onChange={event => setIncludeRisk(event.target.checked)} />
                  <span>
                    Include RISK-flagged catalog items
                    {riskNote > 0 ? ` (${riskNote} hidden)` : ''}
                  </span>
                </label>
              )}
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
              <BackupRestoreSection
                trackedCount={entries.length}
                draft={backupDraft}
                onChangeDraft={setBackupDraft}
                toast={toast}
                onExportBackup={onExportBackup}
                onImportBackup={onImportBackup}
              />
            )}
          </div>
        </div>
      )}
    </ModalDrawer>
  );
}

/**
 * CSV and TSV builders for the export dataset.
 *
 * These functions do not emit a UTF-8 BOM; a caller that needs one (Excel on
 * Windows misreads non-ASCII without it) prepends `﻿` to the result.
 */
import {
  sanitizeSpreadsheetCell,
  type ExportDataset,
  type ExportRow,
} from './model';

const CRLF = '\r\n';

/** RFC-4180 field: quote when the value holds a comma, quote, CR, or LF. */
function csvField(value: string): string {
  const safe = sanitizeSpreadsheetCell(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvRow(fields: readonly string[]): string {
  return fields.map(csvField).join(',');
}

function ymd(updatedAt: number): string {
  return updatedAt ? new Date(updatedAt).toISOString().slice(0, 10) : '';
}

/** Open tasks only, so the checklist lines up with Tasks Done / Tasks Total. */
function checklistCell(row: ExportRow): string {
  return row.tasks
    .filter(task => !task.closed)
    .map(task => `${task.done ? '[x]' : '[ ]'} ${task.title}`)
    .join(' ; ');
}

/** Projects sheet as RFC-4180 CSV, one row per project. */
export function buildProjectsCsv(dataset: ExportDataset): string {
  const header = [
    'Project',
    'Status',
    'Priority',
    'Tasks Done',
    'Tasks Total',
    'Progress %',
    'Source',
    'Tier',
    'Chains',
    'Funding',
    'Score',
    'Deadline',
    'Wallet Tag',
    'Notes',
    'Risk',
    'URL',
    'Last Updated',
    'Checklist',
  ];
  const lines = [csvRow(header)];
  for (const row of dataset.rows) {
    lines.push(
      csvRow([
        row.project,
        row.statusLabel,
        row.priorityLabel,
        String(row.tasksDone),
        String(row.tasksTotal),
        String(row.progress),
        row.source,
        row.tier,
        row.chains,
        row.funding,
        row.score === null ? '' : String(row.score),
        row.deadline,
        row.walletTag,
        row.notes,
        row.risk,
        row.url ?? '',
        ymd(row.updatedAt),
        checklistCell(row),
      ]),
    );
  }
  return `${lines.join(CRLF)}${CRLF}`;
}

/** Tasks sheet as RFC-4180 CSV, one row per task across every project. */
export function buildTasksCsv(dataset: ExportDataset): string {
  const header = ['Project', 'Task', 'Kind', 'Type', 'Done', 'Cost', 'Open/Closed', 'Task URL'];
  const lines = [csvRow(header)];
  for (const row of dataset.rows) {
    for (const task of row.tasks) {
      lines.push(
        csvRow([
          task.project,
          task.title,
          task.kind,
          task.type,
          task.done ? 'Yes' : 'No',
          task.cost === null ? '' : String(task.cost),
          task.closed ? 'Closed' : 'Open',
          task.url ?? '',
        ]),
      );
    }
  }
  return `${lines.join(CRLF)}${CRLF}`;
}

/** TSV field: flatten embedded TAB, CR, and LF to a single space, then sanitize. */
function tsvField(value: string): string {
  return sanitizeSpreadsheetCell(value.replace(/[\t\r\n]+/g, ' '));
}

/** Google Sheets paste format: TAB-delimited, unquoted, one row per project. */
export function buildSheetsTsv(dataset: ExportDataset): string {
  const header = [
    'Project',
    'Status',
    'Priority',
    'Tasks Done',
    'Tasks Total',
    'Progress %',
    'Source',
    'Tier',
    'Chains',
    'Wallet Tag',
    'Risk',
    'URL',
  ];
  const lines = [header.join('\t')];
  for (const row of dataset.rows) {
    lines.push(
      [
        row.project,
        row.statusLabel,
        row.priorityLabel,
        String(row.tasksDone),
        String(row.tasksTotal),
        String(row.progress),
        row.source,
        row.tier,
        row.chains,
        row.walletTag,
        row.risk,
        row.url ?? '',
      ]
        .map(tsvField)
        .join('\t'),
    );
  }
  return `${lines.join(CRLF)}${CRLF}`;
}

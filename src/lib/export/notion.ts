import { TRACKER_STATUSES, TRACKER_STATUS_LABEL, type TrackerStatus } from '../trackerTypes';
import { sanitizeSpreadsheetCell, type ExportDataset, type ExportRow, type ExportTask } from './model';

/** Column order tuned for Notion's Import -> CSV auto-mapping. */
const NOTION_COLUMNS = [
  'Name',
  'Status',
  'Priority',
  'Source',
  'Tier',
  'Chains',
  'Progress',
  'Done',
  'Wallet',
  'Funding',
  'Deadline',
  'URL',
  'Notes',
  'Last Updated',
  'Risk',
] as const;

/** Section order for the markdown page. `skipped` last, sections without rows omitted. */
const SECTION_ORDER: readonly TrackerStatus[] = ['ongoing', 'pending', 'done', 'claimed', 'skipped'];

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function csvField(value: string): string {
  const safe = sanitizeSpreadsheetCell(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function doneLabel(row: ExportRow): string {
  return row.progress === 100 && row.tasksTotal > 0 ? 'Yes' : 'No';
}

function progressLabel(row: ExportRow): string {
  return row.tasksTotal > 0 ? String(row.progress) : '';
}

function lastUpdated(row: ExportRow): string {
  return row.updatedAt > 0 ? isoDay(row.updatedAt) : '';
}

function csvValueFor(column: (typeof NOTION_COLUMNS)[number], row: ExportRow): string {
  switch (column) {
    case 'Name':
      return row.project;
    case 'Status':
      return row.statusLabel;
    case 'Priority':
      return row.priorityLabel;
    case 'Source':
      return row.source;
    case 'Tier':
      return row.tier;
    case 'Chains':
      return row.chains;
    case 'Progress':
      return progressLabel(row);
    case 'Done':
      return doneLabel(row);
    case 'Wallet':
      return row.walletTag;
    case 'Funding':
      return row.funding;
    case 'Deadline':
      return row.deadline;
    case 'URL':
      return row.url ?? '';
    case 'Notes':
      return row.notes;
    case 'Last Updated':
      return lastUpdated(row);
    case 'Risk':
      return row.risk;
  }
}

/** RFC-4180 CSV, CRLF line endings, cells sanitized against formula injection. */
export function buildNotionCsv(dataset: ExportDataset): string {
  const lines = [NOTION_COLUMNS.join(',')];
  for (const row of dataset.rows) {
    lines.push(NOTION_COLUMNS.map(column => csvField(csvValueFor(column, row))).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function escapePipes(value: string): string {
  return value.replace(/\|/g, '\\|');
}

function metadataLine(row: ExportRow): string {
  const parts: string[] = [];
  if (row.statusLabel) parts.push(`Status: ${row.statusLabel}`);
  if (row.priorityLabel) parts.push(`Priority: ${row.priorityLabel}`);
  if (row.source) parts.push(`Source: ${row.source}`);
  if (row.tier) parts.push(`Tier: ${row.tier}`);
  if (row.chains) parts.push(`Chains: ${row.chains}`);
  if (row.walletTag) parts.push(`Wallet: ${row.walletTag}`);
  if (row.tasksTotal > 0) parts.push(`Progress: ${row.tasksDone}/${row.tasksTotal}`);
  if (row.deadline) parts.push(`Deadline: ${row.deadline}`);
  if (row.url) parts.push(`URL: ${row.url}`);
  return parts.length > 0 ? `> ${parts.join(' | ')}` : '';
}

function taskLine(task: ExportTask): string {
  const marker = task.done ? '- [x]' : '- [ ]';
  let line = `${marker} ${task.title}`;
  if (task.closed) line += ' (closed)';
  if (task.url) line += ` [link](${task.url})`;
  return line;
}

function projectBlock(row: ExportRow): string[] {
  const block: string[] = [`### ${escapePipes(row.project)}`];
  const meta = metadataLine(row);
  if (meta) block.push(meta);
  if (row.risk !== 'OK') block.push(`> Risk flag: ${row.risk}`);
  if (row.notes) {
    for (const line of row.notes.split(/\r?\n/)) block.push(`> ${line}`);
  }
  for (const task of row.tasks) block.push(taskLine(task));
  return block;
}

/** Markdown that pastes into a Notion page and yields interactive to-do blocks. */
export function buildNotionMarkdown(dataset: ExportDataset): string {
  const regions: string[][] = [];
  regions.push([
    '# Web3 Radar Tracker',
    `Generated ${isoDay(dataset.generatedAt)} from ${dataset.rows.length} projects, scope: ${dataset.scope}.`,
  ]);

  const counts = new Map<TrackerStatus, number>();
  for (const row of dataset.rows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const summary = ['| Status | Count |', '| --- | --- |'];
  for (const status of TRACKER_STATUSES) {
    summary.push(`| ${TRACKER_STATUS_LABEL[status]} | ${counts.get(status) ?? 0} |`);
  }
  summary.push(`| Total | ${dataset.rows.length} |`);
  regions.push(summary);

  for (const status of SECTION_ORDER) {
    const rows = dataset.rows.filter(row => row.status === status);
    if (rows.length === 0) continue;
    const section: string[] = [`## ${TRACKER_STATUS_LABEL[status]} (${rows.length})`];
    for (const row of rows) section.push(...projectBlock(row));
    regions.push(section);
  }

  return `${regions.map(region => region.join('\n')).join('\n\n')}\n`;
}

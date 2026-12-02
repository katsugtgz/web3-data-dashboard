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

/** One line of text: line breaks and control characters become single spaces. */
function flat(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
}

/** Escape a leading list, quote, heading or code-fence marker so a note line stays a paragraph. */
function escapeMarker(line: string): string {
  return line.replace(/^(\s*)([-*+#>`~]|\d+[.)](?=\s))/, '$1\\$2');
}

function metadataLine(row: ExportRow): string {
  const parts: string[] = [];
  if (row.statusLabel) parts.push(`Status: ${row.statusLabel}`);
  if (row.priorityLabel) parts.push(`Priority: ${row.priorityLabel}`);
  if (row.source) parts.push(`Source: ${row.source}`);
  if (row.tier) parts.push(`Tier: ${flat(row.tier)}`);
  if (row.chains) parts.push(`Chains: ${flat(row.chains)}`);
  if (row.walletTag) parts.push(`Wallet: ${flat(row.walletTag)}`);
  if (row.tasksTotal > 0) parts.push(`Progress: ${row.tasksDone}/${row.tasksTotal}`);
  if (row.deadline) parts.push(`Deadline: ${flat(row.deadline)}`);
  if (row.url) parts.push(`URL: ${row.url}`);
  return parts.length > 0 ? `> ${parts.join(' | ')}` : '';
}

function taskLine(task: ExportTask): string {
  const marker = task.done ? '- [x]' : '- [ ]';
  // A flattened title cannot start a second checkbox line.
  let line = `${marker} ${flat(task.title)}`;
  if (task.closed) line += ' (closed)';
  if (task.url) line += ` [link](${task.url})`;
  return line;
}

function projectBlock(row: ExportRow): string[] {
  const block: string[] = [`### ${escapePipes(flat(row.project))}`];
  const meta = metadataLine(row);
  if (meta) block.push(meta);
  if (row.risk !== 'OK') block.push(`> Risk flag: ${row.risk}`);
  if (row.notes) {
    // Note lines keep their own line inside a quote, with block markers escaped.
    for (const line of row.notes.split(/\r\n|\r|\n/)) block.push(`> ${escapeMarker(line)}`);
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

  // Untracked catalog rows only carry a placeholder status, so they are counted apart.
  const counts = new Map<TrackerStatus, number>();
  let untracked = 0;
  for (const row of dataset.rows) {
    if (row.tracked) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    else untracked += 1;
  }
  const summary = ['| Status | Count |', '| --- | --- |'];
  for (const status of TRACKER_STATUSES) {
    summary.push(`| ${TRACKER_STATUS_LABEL[status]} | ${counts.get(status) ?? 0} |`);
  }
  if (untracked > 0) summary.push(`| Untracked | ${untracked} |`);
  summary.push(`| Total | ${dataset.rows.length} |`);
  regions.push(summary);

  const groups: [string, ExportRow[]][] = SECTION_ORDER.map(status => [
    TRACKER_STATUS_LABEL[status],
    dataset.rows.filter(row => row.tracked && row.status === status),
  ]);
  groups.push(['Untracked', dataset.rows.filter(row => !row.tracked)]);
  for (const [label, group] of groups) {
    if (group.length === 0) continue;
    const section: string[] = [`## ${label} (${group.length})`];
    for (const row of group) section.push(...projectBlock(row));
    regions.push(section);
  }

  return `${regions.map(region => region.join('\n')).join('\n\n')}\n`;
}

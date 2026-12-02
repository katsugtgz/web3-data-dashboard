import { TRACKER_STATUS_LABEL, type TrackerStatus } from '../trackerTypes';
import type { ExportDataset, ExportRow, ExportTask } from './model';
import { safeSlug } from './model';
import { buildZip, utf8, type ZipEntry } from './zip';

const DASHBOARD_NAME = '00-Airdrop-Tracker';

/** One line of text: line breaks and control characters become single spaces. */
function flat(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
}

/** Escape a leading list, quote, heading or code-fence marker so a note line stays a paragraph. */
function escapeMarker(line: string): string {
  return line.replace(/^(\s*)([-*+#>`~]|\d+[.)](?=\s))/, '$1\\$2');
}

/** YAML double-quoted scalar. Flattens control characters, then escapes backslashes and quotes. */
function quote(value: string): string {
  return `"${flat(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function progressText(row: ExportRow): string {
  return `${row.tasksDone}/${row.tasksTotal}`;
}

function taskLine(task: ExportTask): string {
  const box = task.done ? '- [x]' : '- [ ]';
  const title = flat(task.title);
  // Brackets in link text are escaped so the title cannot close the link early.
  const text = task.url ? `[${title.replace(/[[\]]/g, '\\$&')}](${task.url})` : title;
  return `${box} ${text}${task.closed ? ' (closed)' : ''}`;
}

function tableCell(value: string): string {
  return flat(value).replace(/\|/g, '\\|');
}

function blockquoteText(value: string): string {
  return flat(value);
}

/** Untracked catalog rows only carry a placeholder status, so they print none. */
function statusLabel(row: ExportRow): string {
  return row.tracked ? TRACKER_STATUS_LABEL[row.status] : '';
}

/** One Obsidian note for a project row. */
export function buildProjectMarkdown(row: ExportRow, dashboardName: string): string {
  const source = row.source.toLowerCase();
  const priority = row.priorityLabel ? row.priorityLabel.toLowerCase() : '';
  const updated = row.updatedAt > 0 ? isoDate(row.updatedAt) : '';
  const lines: string[] = [];

  lines.push('---');
  lines.push(`title: ${quote(row.project)}`);
  lines.push(`type: ${quote('web3-airdrop')}`);
  lines.push(`source: ${quote(source)}`);
  lines.push(`status: ${quote(row.tracked ? row.status : '')}`);
  if (priority) lines.push(`priority: ${quote(priority)}`);
  if (row.tier) lines.push(`tier: ${quote(row.tier)}`);
  if (row.funding) lines.push(`funding: ${quote(row.funding)}`);
  if (row.walletTag) lines.push(`wallet: ${quote(row.walletTag)}`);
  if (row.chains) lines.push(`chains: ${quote(row.chains)}`);
  if (row.deadline) lines.push(`deadline: ${quote(row.deadline)}`);
  lines.push(`progress: ${quote(progressText(row))}`);
  lines.push(`tasks_done: ${row.tasksDone}`);
  lines.push(`tasks_total: ${row.tasksTotal}`);
  if (row.url) lines.push(`url: ${quote(row.url)}`);
  lines.push(`risk: ${quote(row.risk)}`);
  if (updated) lines.push(`updated: ${quote(updated)}`);
  lines.push('tags:');
  lines.push('  - web3/airdrop');
  if (row.tracked) lines.push(`  - status/${row.status}`);
  if (priority) lines.push(`  - priority/${priority}`);
  lines.push('---');
  lines.push('');

  lines.push(`# ${flat(row.project)}`);
  lines.push('');

  const meta: string[] = [];
  if (row.ticker) meta.push(`- Ticker: ${flat(row.ticker)}`);
  meta.push(`- Source: ${row.source}`);
  if (row.tracked) meta.push(`- Status: ${TRACKER_STATUS_LABEL[row.status]}`);
  if (row.priorityLabel) meta.push(`- Priority: ${row.priorityLabel}`);
  if (row.tier) meta.push(`- Tier: ${flat(row.tier)}`);
  if (row.funding) meta.push(`- Funding: ${flat(row.funding)}`);
  if (row.walletTag) meta.push(`- Wallet: ${flat(row.walletTag)}`);
  meta.push(`- Progress: ${progressText(row)}`);
  if (row.chains) meta.push(`- Chains: ${flat(row.chains)}`);
  if (row.deadline) meta.push(`- Deadline: ${flat(row.deadline)}`);
  if (row.url) meta.push(`- URL: [${row.url}](${row.url})`);
  meta.push(`- Risk: ${row.risk}`);
  if (updated) meta.push(`- Updated: ${updated}`);
  lines.push(...meta);
  lines.push('');

  lines.push('## Notes');
  // Each note line is kept on its own line, with block markers escaped so the
  // note cannot grow headings or checklists.
  lines.push(row.notes.trim() ? row.notes.trim().split(/\r\n|\r|\n/).map(escapeMarker).join('\n') : '_No notes._');
  lines.push('');

  lines.push('## Tasks');
  if (row.tasks.length > 0) {
    for (const task of row.tasks) lines.push(taskLine(task));
  } else {
    lines.push('_No tasks._');
  }
  lines.push('');

  lines.push(`Back [[${dashboardName}]]`);
  return lines.join('\n');
}

const STATUS_ORDER: readonly TrackerStatus[] = ['ongoing', 'pending', 'done', 'claimed', 'skipped'];

/** Single combined Obsidian note holding every row. */
export function buildObsidianMarkdown(dataset: ExportDataset): string {
  const lines: string[] = [];

  lines.push('---');
  lines.push(`type: ${quote('web3-tracker-export')}`);
  lines.push(`generated: ${quote(new Date(dataset.generatedAt).toISOString())}`);
  lines.push(`projects: ${dataset.rows.length}`);
  lines.push('tags:');
  lines.push('  - web3/tracker');
  lines.push('---');
  lines.push('');

  lines.push('# Airdrop Tracker');
  lines.push('');
  lines.push('| Project | Status | Priority | Progress | Chains |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const row of dataset.rows) {
    lines.push(
      `| ${tableCell(row.project)} | ${statusLabel(row)} | ${tableCell(row.priorityLabel || '-')} | ${progressText(row)} | ${tableCell(row.chains || '-')} |`,
    );
  }
  lines.push('');

  const groups: [string, ExportRow[]][] = STATUS_ORDER.map(status => [
    TRACKER_STATUS_LABEL[status],
    dataset.rows.filter(row => row.tracked && row.status === status),
  ]);
  groups.push(['Untracked', dataset.rows.filter(row => !row.tracked)]);
  for (const [label, group] of groups) {
    if (group.length === 0) continue;
    lines.push(`## ${label} (${group.length})`);
    lines.push('');
    for (const row of group) {
      lines.push(`### ${flat(row.project)}`);
      lines.push('');
      const status = statusLabel(row);
      lines.push(
        `> ${status ? `Status: ${status} | ` : ''}Priority: ${row.priorityLabel || '-'} | Progress: ${progressText(row)} | Chains: ${blockquoteText(row.chains) || '-'}`,
      );
      lines.push(`> Notes: ${blockquoteText(row.notes) || '_No notes._'}`);
      lines.push('');
      for (const task of row.tasks) lines.push(taskLine(task));
      lines.push('');
    }
  }

  return lines.join('\n');
}

function buildDashboard(rows: readonly { row: ExportRow; slug: string }[]): string {
  const lines: string[] = [];
  lines.push('# Airdrop Tracker');
  lines.push('');
  lines.push('| Project | Status | Priority | Progress | Chains |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const { row, slug } of rows) {
    const alias = tableCell(row.project);
    lines.push(
      `| [[${slug}|${alias}]] | ${statusLabel(row)} | ${tableCell(row.priorityLabel || '-')} | ${progressText(row)} | ${tableCell(row.chains || '-')} |`,
    );
  }
  lines.push('');
  lines.push('```dataview');
  lines.push('TABLE status AS Status, priority AS Priority, wallet AS Wallet, progress AS Progress, chains AS Chains, deadline AS Deadline');
  lines.push('FROM "projects"');
  lines.push('```');
  return lines.join('\n');
}

/** Dashboard note plus one note per project, zipped as an Obsidian vault. */
export function buildObsidianVault(dataset: ExportDataset): Uint8Array {
  const used = new Set<string>();
  const slugged = dataset.rows.map(row => ({ row, slug: safeSlug(row.project, used) }));

  const entries: ZipEntry[] = [
    { path: `${DASHBOARD_NAME}.md`, data: utf8(buildDashboard(slugged)) },
  ];
  for (const { row, slug } of slugged) {
    entries.push({
      path: `projects/${slug}.md`,
      data: utf8(buildProjectMarkdown(row, DASHBOARD_NAME)),
    });
  }
  return buildZip(entries, new Date(dataset.generatedAt));
}

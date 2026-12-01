import { describe, expect, test } from 'bun:test';
import type { ExportDataset, ExportRow, ExportTask } from './model';
import { buildNotionCsv, buildNotionMarkdown } from './notion';

function task(overrides: Partial<ExportTask> = {}): ExportTask {
  return {
    project: 'Alpha',
    title: 'Do a thing',
    kind: 'Catalog',
    type: 'task',
    done: false,
    cost: null,
    closed: false,
    url: null,
    ...overrides,
  };
}

function row(overrides: Partial<ExportRow> = {}): ExportRow {
  return {
    key: 'airdrop:alpha',
    project: 'Alpha',
    ticker: 'ALP',
    status: 'ongoing',
    statusLabel: 'Ongoing',
    priorityLabel: 'High',
    source: 'Airdrop',
    tier: 'A',
    chains: 'Ethereum, Base',
    funding: '$10M',
    score: 80,
    deadline: '2026-12-31',
    walletTag: 'main',
    notes: 'Some note',
    risk: 'OK',
    tracked: true,
    url: 'https://example.com/alpha',
    updatedAt: Date.UTC(2026, 11, 1),
    tasksDone: 1,
    tasksTotal: 2,
    progress: 50,
    tasks: [],
    ...overrides,
  };
}

function dataset(rows: ExportRow[]): ExportDataset {
  return { rows, generatedAt: Date.UTC(2026, 11, 1), scope: 'all', hiddenRiskCount: 0 };
}

const HEADER =
  'Name,Status,Priority,Source,Tier,Chains,Progress,Done,Wallet,Funding,Deadline,URL,Notes,Last Updated,Risk';

describe('buildNotionCsv', () => {
  test('header matches the exact Notion column list', () => {
    const csv = buildNotionCsv(dataset([row()]));
    expect(csv.split('\r\n')[0]).toBe(HEADER);
  });

  test('every data row carries the same field count as the header', () => {
    const rows = [
      row({ key: 'a', project: 'Alpha' }),
      row({ key: 'b', project: 'Beta', notes: 'has, comma and "quote"', chains: 'Base' }),
      row({ key: 'c', project: 'Gamma', tasksTotal: 0, progress: 0, deadline: '' }),
    ];
    const csv = buildNotionCsv(dataset(rows));
    const lines = csv.split('\r\n').filter(Boolean);
    const fieldCount = (line: string) => parseCsvLine(line).length;
    const expected = fieldCount(lines[0]);
    expect(expected).toBe(15);
    for (const line of lines.slice(1)) expect(fieldCount(line)).toBe(expected);
  });

  test('a formula-like project name gets a neutralising leading apostrophe', () => {
    const csv = buildNotionCsv(dataset([row({ project: '=1+1' })]));
    const firstCell = parseCsvLine(csv.split('\r\n')[1])[0];
    expect(firstCell).toBe("'=1+1");
  });

  test('progress and done reflect task state', () => {
    const csv = buildNotionCsv(
      dataset([
        row({ key: 'a', project: 'Finished', tasksDone: 2, tasksTotal: 2, progress: 100 }),
        row({ key: 'b', project: 'Unstarted', tasksDone: 0, tasksTotal: 0, progress: 100 }),
      ]),
    );
    const [, finished, unstarted] = csv.split('\r\n');
    const f = parseCsvLine(finished);
    const u = parseCsvLine(unstarted);
    expect(f[6]).toBe('100');
    expect(f[7]).toBe('Yes');
    expect(u[6]).toBe('');
    expect(u[7]).toBe('No');
  });
});

describe('buildNotionMarkdown', () => {
  test('mixed task set renders checked and unchecked to-do lines', () => {
    const md = buildNotionMarkdown(
      dataset([
        row({
          tasks: [task({ title: 'Done one', done: true }), task({ title: 'Open one', done: false })],
        }),
      ]),
    );
    expect(md).toContain('- [x] Done one');
    expect(md).toContain('- [ ] Open one');
  });

  test('sections appear Ongoing before Pending before Done', () => {
    const md = buildNotionMarkdown(
      dataset([
        row({ key: 'a', project: 'DoneProj', status: 'done', statusLabel: 'Done' }),
        row({ key: 'b', project: 'PendingProj', status: 'pending', statusLabel: 'Pending' }),
        row({ key: 'c', project: 'OngoingProj', status: 'ongoing', statusLabel: 'Ongoing' }),
      ]),
    );
    const ongoing = md.indexOf('## Ongoing');
    const pending = md.indexOf('## Pending');
    const done = md.indexOf('## Done');
    expect(ongoing).toBeGreaterThan(-1);
    expect(ongoing).toBeLessThan(pending);
    expect(pending).toBeLessThan(done);
  });

  test('RISK row shows a flag line, OK row does not', () => {
    const risky = buildNotionMarkdown(dataset([row({ risk: 'RISK' })]));
    const ok = buildNotionMarkdown(dataset([row({ risk: 'OK' })]));
    expect(risky).toContain('> Risk flag: RISK');
    expect(ok).not.toContain('Risk flag');
  });

  test('pipes inside a project name are escaped in the heading', () => {
    const md = buildNotionMarkdown(dataset([row({ project: 'Alpha | Beta' })]));
    expect(md).toContain('### Alpha \\| Beta');
  });

  test('summary table lists every status plus total', () => {
    const md = buildNotionMarkdown(dataset([row(), row({ key: 'b', status: 'done', statusLabel: 'Done' })]));
    expect(md).toContain('| Status | Count |');
    for (const label of ['Ongoing', 'Pending', 'Done', 'Claimed', 'Skipped']) {
      expect(md).toContain(`| ${label} |`);
    }
    expect(md).toContain('| Total | 2 |');
  });
});

/** Minimal RFC-4180 parser for the assertions above. */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

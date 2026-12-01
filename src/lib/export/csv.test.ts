import { describe, expect, test } from 'bun:test';
import { buildProjectsCsv, buildSheetsTsv, buildTasksCsv } from './csv';
import type { ExportDataset, ExportRow, ExportTask } from './model';

/** Minimal RFC-4180 reader for the tests: handles quotes, doubled quotes, CRLF. */
function parseCsv(text: string): string[][] {
  const body = text.endsWith('\r\n') ? text.slice(0, -2) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' && body[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 2;
      continue;
    }
    field += ch;
    i += 1;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

function task(overrides: Partial<ExportTask>): ExportTask {
  return {
    project: 'Acme',
    title: 'Task',
    kind: 'Catalog',
    type: 'quest',
    done: false,
    cost: null,
    closed: false,
    url: null,
    ...overrides,
  };
}

function row(overrides: Partial<ExportRow>): ExportRow {
  return {
    key: 'airdrop:acme',
    project: 'Acme',
    ticker: 'ACM',
    status: 'pending',
    statusLabel: 'Pending',
    priorityLabel: 'High',
    source: 'Airdrop',
    tier: 'T1',
    chains: 'Ethereum, Base',
    funding: '$10M',
    score: 80,
    deadline: '2026-12-31',
    walletTag: 'main',
    notes: 'note',
    risk: 'OK',
    tracked: true,
    url: 'https://example.com',
    updatedAt: 1764547200000,
    tasksDone: 1,
    tasksTotal: 2,
    progress: 50,
    tasks: [task({ done: true, title: 'Done one' }), task({ title: 'Open one' })],
    ...overrides,
  };
}

function dataset(rows: ExportRow[]): ExportDataset {
  return { rows, generatedAt: 1764547200000, scope: 'tracked', hiddenRiskCount: 0 };
}

describe('buildProjectsCsv', () => {
  test('round-trips comma, quote, and newline in a project name', () => {
    const name = 'Acme, "Inc"\nLabs';
    const csv = buildProjectsCsv(dataset([row({ project: name })]));
    const parsed = parseCsv(csv);
    expect(parsed[1][0]).toBe(name);
  });

  test('neutralizes formula-leading values with an apostrophe', () => {
    for (const value of ['=1+1', '+x', '-x', '@x']) {
      const parsed = parseCsv(buildProjectsCsv(dataset([row({ project: value })])));
      expect(parsed[1][0]).toBe(`'${value}`);
    }
  });

  test('checklist cell marks done and open tasks', () => {
    const parsed = parseCsv(
      buildProjectsCsv(
        dataset([
          row({
            tasks: [task({ done: true, title: 'Bridge' }), task({ done: false, title: 'Swap' })],
          }),
        ]),
      ),
    );
    expect(parsed[1][17]).toBe('[x] Bridge ; [ ] Swap');
  });

  test('header and row column counts match', () => {
    const parsed = parseCsv(buildProjectsCsv(dataset([row({})])));
    expect(parsed[0]).toHaveLength(18);
    expect(parsed[1]).toHaveLength(parsed[0].length);
  });
});

describe('buildTasksCsv', () => {
  test('header and row column counts match', () => {
    const parsed = parseCsv(buildTasksCsv(dataset([row({})])));
    expect(parsed[0]).toHaveLength(8);
    expect(parsed[1]).toHaveLength(parsed[0].length);
  });

  test('writes Done as Yes/No and cost empty when null', () => {
    const parsed = parseCsv(buildTasksCsv(dataset([row({})])));
    expect(parsed[1][4]).toBe('Yes');
    expect(parsed[1][5]).toBe('');
  });
});

describe('buildSheetsTsv', () => {
  function tsvLines(csv: string): string[][] {
    return csv
      .replace(/\r\n$/, '')
      .split('\r\n')
      .map(line => line.split('\t'));
  }

  test('replaces an embedded newline with a space', () => {
    const lines = tsvLines(buildSheetsTsv(dataset([row({ project: 'Acme\nCorp' })])));
    expect(lines[1][0]).toBe('Acme Corp');
    expect(lines[1]).toHaveLength(lines[0].length);
  });

  test('neutralizes formula-leading values with an apostrophe', () => {
    for (const value of ['=1+1', '+x', '-x', '@x']) {
      const lines = tsvLines(buildSheetsTsv(dataset([row({ project: value })])));
      expect(lines[1][0]).toBe(`'${value}`);
    }
  });

  test('header and row column counts match', () => {
    const lines = tsvLines(buildSheetsTsv(dataset([row({})])));
    expect(lines[0]).toHaveLength(12);
    expect(lines[1]).toHaveLength(lines[0].length);
  });
});

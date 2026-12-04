import { describe, expect, test } from 'bun:test';
import { buildProjectsCsv, buildSheetsTsv, buildTasksCsv } from './csv';
import { parseCsv } from './csvTestHelper';
import type { ExportDataset, ExportRow, ExportTask } from './model';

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

  test('untracked rows print a blank Status in the CSV and the TSV', () => {
    const ghost = dataset([row({ tracked: false, status: null, statusLabel: '', priorityLabel: '' })]);
    expect(parseCsv(buildProjectsCsv(ghost))[1][1]).toBe('');
    expect(buildSheetsTsv(ghost).split('\r\n')[1].split('\t')[1]).toBe('');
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

  test('closed tasks are left out of the checklist, matching Tasks Total', () => {
    const parsed = parseCsv(
      buildProjectsCsv(
        dataset([
          row({
            tasks: [task({ done: true, title: 'Bridge' }), task({ title: 'Swap' }), task({ title: 'Ghost', closed: true })],
          }),
        ]),
      ),
    );
    expect(parsed[1][4]).toBe('2');
    expect(parsed[1][17]).toBe('[x] Bridge ; [ ] Swap');
  });

  test('header and row column counts match', () => {
    const parsed = parseCsv(buildProjectsCsv(dataset([row({})])));
    expect(parsed[0]).toHaveLength(18);
    expect(parsed[1]).toHaveLength(parsed[0].length);
  });
});

describe('buildTasksCsv', () => {
  test("a custom task titled =1+1 exports as '=1+1", () => {
    const parsed = parseCsv(buildTasksCsv(dataset([row({ tasks: [task({ title: '=1+1', kind: 'Custom', type: '' })] })])));
    expect(parsed[1][1]).toBe("'=1+1");
  });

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

describe('parseCsv', () => {
  test('throws on unterminated quoted fields', () => {
    expect(() => parseCsv('a,"unterminated')).toThrow('Unterminated quoted CSV field');
    expect(() => parseCsv('a,"still open\r\n')).toThrow('Unterminated quoted CSV field');
    expect(() => parseCsv('a,"escaped""')).toThrow('Unterminated quoted CSV field');
  });

  test('throws on malformed quote placement', () => {
    expect(() => parseCsv('"a"b,c')).toThrow('Unexpected character after closing CSV quote');
    expect(() => parseCsv('a"b,c')).toThrow('Unexpected quote inside unquoted CSV field');
  });
});

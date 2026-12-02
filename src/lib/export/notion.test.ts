import { describe, expect, test } from 'bun:test';
import { parseCsv } from './csvTestHelper';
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
      row({ key: 'd', project: 'Delta', notes: 'line one\nline two, with comma' }),
    ];
    const parsed = parseCsv(buildNotionCsv(dataset(rows)));
    expect(parsed[0]).toHaveLength(15);
    expect(parsed).toHaveLength(rows.length + 1);
    for (const record of parsed.slice(1)) expect(record).toHaveLength(parsed[0].length);
    // Quoted line breaks stay inside the Notes cell.
    expect(parsed[4][12]).toBe('line one\nline two, with comma');
  });

  test('a formula-like project name gets a neutralising leading apostrophe', () => {
    const csv = buildNotionCsv(dataset([row({ project: '=1+1' })]));
    expect(parseCsv(csv)[1][0]).toBe("'=1+1");
  });

  test('progress and done reflect task state', () => {
    const csv = buildNotionCsv(
      dataset([
        row({ key: 'a', project: 'Finished', tasksDone: 2, tasksTotal: 2, progress: 100 }),
        row({ key: 'b', project: 'Unstarted', tasksDone: 0, tasksTotal: 0, progress: 100 }),
      ]),
    );
    const [, f, u] = parseCsv(csv);
    expect(f[6]).toBe('100');
    expect(f[7]).toBe('Yes');
    expect(u[6]).toBe('');
    expect(u[7]).toBe('No');
  });

  test('untracked rows leave the Status cell blank', () => {
    const csv = buildNotionCsv(dataset([row({ tracked: false, status: null, statusLabel: '', priorityLabel: '' })]));
    expect(parseCsv(csv)[1][1]).toBe('');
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

  test('untracked rows sit under Untracked and never count as Pending', () => {
    const md = buildNotionMarkdown(
      dataset([row({ key: 'c', project: 'Ghost', tracked: false, status: null, statusLabel: '', priorityLabel: '' })]),
    );
    expect(md).not.toContain('## Pending');
    expect(md).toContain('## Untracked (1)');
    expect(md).toContain('| Pending | 0 |');
    expect(md).toContain('| Untracked | 1 |');
    expect(md).not.toContain('Status: Pending');
  });

  test('user text with line breaks or list markers cannot inject structure', () => {
    const md = buildNotionMarkdown(
      dataset([
        row({
          project: 'Alpha\n## Injected',
          notes: '- [ ] fake\n> quote\n```',
          walletTag: 'w\n- [ ] x',
          tasks: [
            task({ title: 'Swap\n- [ ] Claim' }),
            task({ title: 'x](https://evil.test)', url: 'https://example.com/claim' }),
          ],
        }),
      ]),
    );
    expect(md).toContain('### Alpha ## Injected');
    expect(md).toContain('> \\- [ ] fake');
    expect(md).toContain('> \\> quote');
    expect(md).toContain('> \\```');
    expect(md).toContain('Wallet: w - [ ] x');
    expect(md).toContain('- [ ] Swap - [ ] Claim');
    expect(md).toContain('- [ ] x](https://evil.test) [link](https://example.com/claim)');
    // Exactly the two task lines start a checkbox.
    expect(md.match(/^- \[[ x]\] /gm)).toHaveLength(2);
    expect(md).not.toContain('\n## Injected');
  });

  test('note escaping preserves inline formatting and escapes numbered lists, headings, fences, and rules', () => {
    const notes = [
      '1. Join Discord',
      '2) Step two',
      '**Important** deadline',
      '*italic*',
      '`code`',
      '~~strike~~',
      '-10%',
      '+5',
      '#tag',
      '- item',
      '* item',
      '+ item',
      '## Heading',
      '> quote',
      '```js',
      '~~~',
      '***',
      '---',
      '___',
      '===',
      '[1]: https://example.com',
      '<div>raw</div>',
      'a < b',
    ].join('\n');
    const expected = [
      '> 1\\. Join Discord',
      '> 2\\) Step two',
      '> **Important** deadline',
      '> *italic*',
      '> `code`',
      '> ~~strike~~',
      '> -10%',
      '> +5',
      '> #tag',
      '> \\- item',
      '> \\* item',
      '> \\+ item',
      '> \\## Heading',
      '> \\> quote',
      '> \\```js',
      '> \\~~~',
      '> \\***',
      '> \\---',
      '> \\___',
      '> \\===',
      '> \\[1]: https://example.com',
      '> \\<div>raw</div>',
      '> a < b',
    ].join('\n');
    const md = buildNotionMarkdown(dataset([row({ notes })]));
    expect(md).toContain(expected);
  });

  test('task link destinations percent-encode parentheses', () => {
    const md = buildNotionMarkdown(
      dataset([row({ tasks: [task({ title: 'Docs', url: 'https://example.com/a)_(b)' })] })]),
    );
    expect(md).toContain('- [ ] Docs [link](https://example.com/a%29_%28b%29)');
  });
});

import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildXlsx } from './xlsx';
import type { ExportDataset, ExportRow, ExportTask } from './model';
import { TRACKER_PRIORITY_CSV, TRACKER_STATUS_CSV } from '../trackerTypes';

const task = (project: string, title: string, done: boolean): ExportTask => ({
  project,
  title,
  kind: 'Catalog',
  type: 'task',
  done,
  cost: null,
  closed: false,
  url: null,
});

function row(partial: Partial<ExportRow> & { project: string }): ExportRow {
  return {
    key: partial.project,
    ticker: '',
    status: 'pending',
    statusLabel: 'Pending',
    priorityLabel: '',
    source: 'Airdrop',
    tier: '',
    chains: '',
    funding: '',
    score: null,
    deadline: '',
    walletTag: '',
    notes: '',
    risk: 'OK',
    tracked: true,
    url: null,
    updatedAt: 0,
    tasksDone: 0,
    tasksTotal: 0,
    progress: 0,
    tasks: [],
    ...partial,
  };
}

const dataset: ExportDataset = {
  rows: [
    row({
      project: 'Alpha',
      statusLabel: 'Ongoing',
      priorityLabel: 'High',
      url: 'https://example.com/a',
      tasks: [task('Alpha', 'Follow', true), task('Alpha', 'Claim', false)],
    }),
    row({ project: "=CMD|'/c calc'!A0" }),
    row({ project: 'A & B < C' }),
  ],
  generatedAt: Date.parse('2026-12-01T00:00:00Z'),
  scope: 'tracked',
  hiddenRiskCount: 0,
};

function sheetText(bytes: Uint8Array, sheet: number): string {
  const marker = `xl/worksheets/sheet${sheet}.xml`;
  // STORE zip: central directory holds file name then the data follows locally.
  // Simplest reliable path is the local header scan used by readStoreEntry.
  return readStoreEntry(bytes, marker);
}

/** Minimal STORE-mode zip reader: parse EOCD, then each central dir entry. */
function readStoreEntry(zip: Uint8Array, path: string): string {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('no EOCD');
  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) throw new Error('bad central dir');
    const size = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localOff = dv.getUint32(ptr + 42, true);
    const name = dec.decode(zip.subarray(ptr + 46, ptr + 46 + nameLen));
    if (name === path) {
      const lnameLen = dv.getUint16(localOff + 26, true);
      const lextraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lnameLen + lextraLen;
      return dec.decode(zip.subarray(dataStart, dataStart + size));
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`missing entry ${path}`);
}

function listNames(zip: Uint8Array): string[] {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('no EOCD');
  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    names.push(dec.decode(zip.subarray(ptr + 46, ptr + 46 + nameLen)));
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

const PYTHON_INTERPRETERS: ReadonlyArray<readonly [command: string, prefix: readonly string[]]> = [
  ['python3', []],
  ['py', ['-3']],
  ['python', []],
];

/** First Python 3.9+ interpreter that answers, matching scripts/run-python-tests.mts. */
function findPython(): string[] | null {
  for (const [command, prefix] of PYTHON_INTERPRETERS) {
    const probe = Bun.spawnSync(
      [command, ...prefix, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'],
      {
        stdout: 'ignore',
        stderr: 'ignore',
        stdin: 'ignore',
      },
    );
    if (probe.exitCode === 0) return [command, ...prefix];
  }
  return null;
}

describe('buildXlsx', () => {
  test('returns a zip (PK\\x03\\x04)', () => {
    const bytes = buildXlsx(dataset);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  test('contains all OOXML parts', () => {
    const names = listNames(buildXlsx(dataset));
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
    ]) {
      expect(names).toContain(part);
    }
  });

  test('every xml part parses with python zipfile + ElementTree', () => {
    const dir = mkdtempSync(join(tmpdir(), 'xlsx-'));
    try {
      const file = join(dir, 'book.xlsx');
      writeFileSync(file, buildXlsx(dataset));
      const script = [
        'import sys, zipfile, xml.etree.ElementTree as ET',
        'z = zipfile.ZipFile(sys.argv[1])',
        'bad = z.testzip()',
        'assert bad is None, bad',
        'n = 0',
        'for name in z.namelist():',
        '    if name.endswith(".xml"):',
        '        ET.fromstring(z.read(name))',
        '        n += 1',
        'print("OK", n)',
      ].join('\n');
      // Same probe order as scripts/run-python-tests.mts; a failed or missing
      // interpreter must fail the test instead of skipping the check.
      const python = findPython();
      expect(python).not.toBeNull();
      const res = Bun.spawnSync([...python!, '-c', script, file]);
      expect(res.exitCode).toBe(0);
      expect(res.stdout.toString()).toContain('OK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);

  test('sheet1 has freeze pane, autofilter, both validations', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain('ySplit="1"');
    expect(s1).toContain('autoFilter');
    expect(s1).toContain(`&quot;${TRACKER_STATUS_CSV}&quot;`);
    expect(s1).toContain(`&quot;${TRACKER_PRIORITY_CSV}&quot;`);
    expect(s1).toContain('HYPERLINK(');
    expect(s1).toContain('https://example.com/a');
  });

  test('task counts match checklist rows by key, not project name', () => {
    const rows = [
      row({ key: 'airdrop:a', project: 'Alpha', tasks: [task('Alpha', 'Follow', true)] }),
      row({ key: 'drop:b', project: 'Alpha', tasks: [] }),
      row({ key: 'drop:c', project: 'a*b?c~d', tasks: [task('a*b?c~d', 'X', false)] }),
      row({ key: 'drop:d', project: '=Alpha', tasks: [] }),
    ];
    const bytes = buildXlsx({ ...dataset, rows });
    const s1 = sheetText(bytes, 1);
    const s2 = sheetText(bytes, 2);
    expect(s2).toContain('<t xml:space="preserve">airdrop:a</t>');
    expect(s1).toContain(`<c r="R2" t="inlineStr"><is><t xml:space="preserve">airdrop:a</t></is></c>`);
    expect(s1).toContain(`COUNTIFS('Task Checklist'!$I$2:$I$3,$R2`);
    expect(s1).toContain(`COUNTIFS('Task Checklist'!$I$2:$I$3,$R3,`);
    expect(s1).not.toContain(`'Task Checklist'!$A$`);
  });

  test('task counts exclude closed checklist tasks', () => {
    const bytes = buildXlsx(dataset);
    const s1 = sheetText(bytes, 1);
    const s3 = sheetText(bytes, 3);
    expect(s1).toContain(`COUNTIFS('Task Checklist'!$I$2:$I$3,$R2,'Task Checklist'!$E$2:$E$3,&quot;Done&quot;,'Task Checklist'!$G$2:$G$3,&quot;Open&quot;)`);
    expect(s1).toContain(`COUNTIFS('Task Checklist'!$I$2:$I$3,$R2,'Task Checklist'!$G$2:$G$3,&quot;Open&quot;)`);
    expect(s3).toContain(`COUNTIFS('Task Checklist'!$E$2:$E$3,&quot;Done&quot;,'Task Checklist'!$G$2:$G$3,&quot;Open&quot;)`);
    expect(s3).toContain(`COUNTIFS('Task Checklist'!$I$2:$I$3,&quot;&lt;&gt;&quot;,'Task Checklist'!$G$2:$G$3,&quot;Open&quot;)`);
  });

  test('untracked rows print a blank Status cell', () => {
    const bytes = buildXlsx({
      ...dataset,
      rows: [row({ key: 'airdrop:x', project: 'Alpha', tracked: false, status: null, statusLabel: '' })],
    });
    expect(sheetText(bytes, 1)).toContain(`<c r="B2" t="inlineStr"><is><t xml:space="preserve"></t></is></c>`);
  });

  test('dropdown lists come from the tracker status and priority constants', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain(`<formula1>&quot;${TRACKER_STATUS_CSV}&quot;</formula1>`);
    expect(s1).toContain(`<formula1>&quot;${TRACKER_PRIORITY_CSV}&quot;</formula1>`);
  });

  test('formula-like text is an inline string, never a formula or apostrophe-prefixed', () => {
    const rows = [
      row({ key: 'k1', project: '=1+1', notes: '-note', tasks: [] }),
      row({ key: 'k2', project: '+SUM(A1)', notes: '@cmd', tasks: [] }),
    ];
    const s1 = sheetText(buildXlsx({ ...dataset, rows }), 1);
    expect(s1).toContain(`<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>`);
    expect(s1).toContain(`<c r="N2" t="inlineStr"><is><t xml:space="preserve">-note</t></is></c>`);
    expect(s1).toContain(`<c r="A3" t="inlineStr"><is><t xml:space="preserve">+SUM(A1)</t></is></c>`);
    expect(s1).toContain(`<c r="N3" t="inlineStr"><is><t xml:space="preserve">@cmd</t></is></c>`);
    expect(s1).not.toMatch(/<t xml:space="preserve">'/);
    expect(s1).not.toMatch(/<c r="[AN][23]"[^>]*><f>/);
  });

  test('control characters are stripped from cell text', () => {
    const s1 = sheetText(buildXlsx({ ...dataset, rows: [row({ key: 'k', project: 'a\u0000b\u001Fc', tasks: [] })] }), 1);
    expect(s1).toContain(`<t xml:space="preserve">abc</t></is></c>`);
  });

  test('out-of-range timestamps print blank instead of aborting the export', () => {
    const rows = [
      row({ key: 'k1', project: 'Big', updatedAt: 9_000_000_000_000_000, tasks: [] }),
      row({ key: 'k2', project: 'NaN', updatedAt: Number.NaN, tasks: [] }),
    ];
    const s1 = sheetText(buildXlsx({ ...dataset, rows }), 1);
    expect(s1).toContain(`<c r="Q2" t="inlineStr"><is><t xml:space="preserve"></t></is></c>`);
    expect(s1).toContain(`<c r="Q3" t="inlineStr"><is><t xml:space="preserve"></t></is></c>`);
  });

  test('an out-of-range generatedAt does not abort the export', () => {
    const s3 = sheetText(buildXlsx({ ...dataset, generatedAt: 9_000_000_000_000_000 }), 3);
    expect(s3).toContain(`<c r="B22" t="inlineStr"><is><t xml:space="preserve"></t></is></c>`);
  });

  test('xml special characters are escaped', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain('A &amp; B &lt; C');
    expect(s1).toContain(`<t xml:space="preserve">=CMD|'/c calc'!A0</t>`);
  });

  test('sheet2 done cells are literal Done/Pending', () => {
    const s2 = sheetText(buildXlsx(dataset), 2);
    expect(s2).toContain('>Done<');
    expect(s2).toContain('>Pending<');
  });

  test('empty dataset still emits valid workbook', () => {
    const bytes = buildXlsx({ ...dataset, rows: [] });
    const s1 = sheetText(bytes, 1);
    expect(s1).toContain('ySplit="1"');
    expect(s1).not.toContain('<dataValidation ');
  });
});

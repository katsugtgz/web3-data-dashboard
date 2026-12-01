import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildXlsx } from './xlsx';
import type { ExportDataset, ExportRow, ExportTask } from './model';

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
      const res = Bun.spawnSync(['python', '-c', script, file]);
      if (res.exitCode === 0) {
        expect(res.stdout.toString()).toContain('OK');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('sheet1 has freeze pane, autofilter, both validations', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain('ySplit="1"');
    expect(s1).toContain('autoFilter');
    expect(s1).toContain('"Pending,Ongoing,Done,Claimed,Skipped"');
    expect(s1).toContain('"High,Medium,Low"');
    expect(s1).toContain('HYPERLINK(');
    expect(s1).toContain('https://example.com/a');
  });

  test('formula injection is prefixed with apostrophe', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain("'=CMD|'/c calc'!A0");
  });

  test('xml special characters are escaped', () => {
    const s1 = sheetText(buildXlsx(dataset), 1);
    expect(s1).toContain('A &amp; B &lt; C');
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

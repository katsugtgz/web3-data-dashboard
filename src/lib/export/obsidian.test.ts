import { describe, expect, test } from 'bun:test';
import type { ExportDataset, ExportRow, ExportTask } from './model';
import { buildObsidianMarkdown, buildObsidianVault, buildProjectMarkdown } from './obsidian';

const NOW = 1_700_000_000_000;

function task(overrides: Partial<ExportTask> = {}): ExportTask {
  return {
    project: 'Alpha',
    title: 'Claim',
    kind: 'Catalog',
    type: 'claim',
    done: false,
    cost: null,
    closed: false,
    url: null,
    ...overrides,
  };
}

function row(overrides: Partial<ExportRow> = {}): ExportRow {
  return {
    key: 'airdrop:surf-1',
    project: 'Alpha',
    ticker: 'ALP',
    status: 'ongoing',
    statusLabel: 'Ongoing',
    priorityLabel: 'High',
    source: 'Airdrop',
    tier: 'S',
    chains: 'Base, Optimism',
    funding: '$10M',
    score: 88,
    deadline: '2026-12-31',
    walletTag: 'Main',
    notes: 'Check the docs',
    risk: 'OK',
    tracked: true,
    url: 'https://alpha.test',
    updatedAt: NOW,
    tasksDone: 1,
    tasksTotal: 2,
    progress: 50,
    tasks: [
      task({ title: 'Claim', done: true, url: 'https://alpha.test/claim' }),
      task({ title: 'Bridge', closed: true }),
    ],
    ...overrides,
  };
}

function dataset(rows: ExportRow[]): ExportDataset {
  return { rows, generatedAt: NOW, scope: 'tracked', hiddenRiskCount: 0 };
}

/** Minimal YAML frontmatter reader: key: value plus a `tags:` block list. */
function parseFrontmatter(markdown: string): Record<string, string | string[]> {
  const lines = markdown.split('\n');
  expect(lines[0]).toBe('---');
  const end = lines.indexOf('---', 1);
  expect(end).toBeGreaterThan(0);
  const out: Record<string, string | string[]> = {};
  let tagKey: string | null = null;
  for (const line of lines.slice(1, end)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && tagKey) {
      const arr = out[tagKey] as string[];
      arr.push(item[1].trim());
      continue;
    }
    const kv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, raw] = kv;
    if (raw === '') {
      out[key] = [];
      tagKey = key;
      continue;
    }
    tagKey = null;
    out[key] = raw.startsWith('"') ? raw.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\') : raw;
  }
  return out;
}

/** Reads central-directory entry names from a STORE-mode zip. */
function zipEntryPaths(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThanOrEqual(0);
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(offset, true)).toBe(0x02014b50);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    names.push(decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen)));
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

describe('buildProjectMarkdown', () => {
  test('frontmatter parses as key/value lines and carries status and progress', () => {
    const fm = parseFrontmatter(buildProjectMarkdown(row(), '00-Airdrop-Tracker'));
    expect(fm.title).toBe('Alpha');
    expect(fm.type).toBe('web3-airdrop');
    expect(fm.source).toBe('airdrop');
    expect(fm.status).toBe('ongoing');
    expect(fm.progress).toBe('1/2');
    expect(fm.tasks_done).toBe('1');
    expect(fm.tasks_total).toBe('2');
    expect(fm.updated).toBe('2023-11-14');
    expect(fm.tags).toEqual(['web3/airdrop', 'status/ongoing', 'priority/high']);
  });

  test('escapes quotes and backslashes in string values', () => {
    const md = buildProjectMarkdown(row({ project: 'A "B" \\ C' }), '00-Airdrop-Tracker');
    expect(md).toContain('title: "A \\"B\\" \\\\ C"');
  });

  test('empty optional keys are omitted except title, type, status', () => {
    const fm = parseFrontmatter(
      buildProjectMarkdown(row({ priorityLabel: '', tier: '', funding: '', walletTag: '', url: null, updatedAt: 0 }), '00-Airdrop-Tracker'),
    );
    expect(fm.title).toBe('Alpha');
    expect(fm.type).toBe('web3-airdrop');
    expect(fm.status).toBe('ongoing');
    expect('priority' in fm).toBe(false);
    expect('tier' in fm).toBe(false);
    expect('funding' in fm).toBe(false);
    expect('wallet' in fm).toBe(false);
    expect('url' in fm).toBe(false);
    expect('updated' in fm).toBe(false);
  });

  test('renders notes, task states, links and back link', () => {
    const md = buildProjectMarkdown(row(), '00-Airdrop-Tracker');
    expect(md).toContain('## Notes');
    expect(md).toContain('Check the docs');
    expect(md).toContain('- [x] [Claim](https://alpha.test/claim)');
    expect(md).toContain('- [ ] Bridge (closed)');
    expect(md.trim().endsWith('Back [[00-Airdrop-Tracker]]')).toBe(true);
    expect(md.includes('—')).toBe(false);
  });
});

describe('buildObsidianMarkdown', () => {
  test('top frontmatter and summary table with escaped pipes', () => {
    const md = buildObsidianMarkdown(dataset([row({ project: 'A|B' })]));
    const fm = parseFrontmatter(md);
    expect(fm.type).toBe('web3-tracker-export');
    expect(fm.projects).toBe('1');
    expect(fm.tags).toEqual(['web3/tracker']);
    expect(md).toContain('| Project | Status | Priority | Progress | Chains |');
    expect(md).toContain('A\\|B');
  });

  test('groups by status with section headers and checklists', () => {
    const md = buildObsidianMarkdown(dataset([row(), row({ project: 'Beta', status: 'pending', priorityLabel: '' })]));
    expect(md).toContain('## Ongoing (1)');
    expect(md).toContain('## Pending (1)');
    expect(md).not.toContain('## Done (');
    expect(md).toContain('- [x] [Claim](https://alpha.test/claim)');
  });
});

describe('buildObsidianVault', () => {
  test('dashboard has dataview fenced block and wikilinks', () => {
    const vault = buildObsidianVault(dataset([row()]));
    const md = new TextDecoder().decode(vault);
    expect(md).toContain('```dataview');
    expect(md).toContain('FROM "projects"');
    expect(md).toContain('file.folder = this.file.folder');
    expect(md).toContain('[[alpha|Alpha]]');
  });

  test('path traversal never escapes projects/', async () => {
    const vault = buildObsidianVault(dataset([row({ project: '../../etc/passwd' })]));
    const tmp = `${process.cwd()}/obsidian-vault-test-${Date.now()}.zip`;
    await Bun.write(tmp, vault);
    try {
      const bytes = new Uint8Array(await Bun.file(tmp).arrayBuffer());
      const paths = zipEntryPaths(bytes);
      expect(paths.length).toBe(2);
      for (const path of paths) {
        expect(path.startsWith('projects/') || path === '00-Airdrop-Tracker.md').toBe(true);
        expect(path.includes('..')).toBe(false);
      }
    } finally {
      await Bun.file(tmp).delete();
    }
  });

  test('duplicate project names produce distinct entry paths', () => {
    const vault = buildObsidianVault(dataset([row(), row({ key: 'airdrop:surf-2' })]));
    const paths = zipEntryPaths(vault);
    expect(paths).toContain('projects/alpha.md');
    expect(paths).toContain('projects/alpha-2.md');
    expect(paths.length).toBe(3);
  });
});

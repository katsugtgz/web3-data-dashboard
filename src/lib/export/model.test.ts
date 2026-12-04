import { describe, expect, test } from 'bun:test';
import type { Card, FeedItem } from '../../../shared/types';
import { buildDataset, exportStem, safeSlug, sanitizeSpreadsheetCell, sanitizeUrl } from './model';
import { emptyEntry, setNotes, setPriority, setWalletTag, snapshotFromCard, snapshotFromDrop, toggleTaskKey } from '../trackerStorage';

const NOW = 1_700_000_000_000;

function card(overrides: Partial<Card> = {}): Card {
  return {
    r: 1,
    n: 'Alpha',
    id: 'surf-1',
    t: 'ALP',
    g: 'S',
    b: [],
    f: '$10M',
    tk: '1/1',
    h: 100,
    u: 'today',
    fit: ['zero'],
    best: { n: 'Claim', ty: 'claim', c: 'Free', m: '5 min' },
    tasks: [
      { title: 'Claim', type: 'claim', status: 'OPEN', cost: 0, timeMinutes: 5, url: null },
      { title: 'Old', type: 'claim', status: 'CLOSED', cost: 0, timeMinutes: 5, url: null },
    ],
    sc: 88,
    sub: [8, 8, null],
    url: 'https://alpha.test',
    ...overrides,
  };
}

function drop(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: 'd1',
    project: 'Beta',
    ticker: 'BET',
    chains: ['Base'],
    taskTypes: ['quest'],
    summary: 'Do it.',
    links: [{ url: 'https://beta.test/q', known: true }],
    sources: [],
    sourceCount: 1,
    score: 0.72,
    risk: { level: 'ok', reasons: [] },
    steps: ['Step one'],
    firstSeen: 1,
    lastSeen: 2,
    ...overrides,
  };
}

describe('cell sanitizers', () => {
  test('formula prefixes are neutralized', () => {
    for (const value of ['=SUM(A1)', '+1', '-1', '@cmd', '\t=x', '\r=x']) {
      expect(sanitizeSpreadsheetCell(value).startsWith("'")).toBe(true);
    }
    expect(sanitizeSpreadsheetCell('normal text')).toBe('normal text');
  });

  test('control characters are stripped before the formula check', () => {
    expect(sanitizeSpreadsheetCell('\u0000=1')).toBe("'=1");
  });

  test('only http(s) URLs without credentials survive', () => {
    expect(sanitizeUrl('https://ok.test/path')).toBe('https://ok.test/path');
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('https://user:pass@ok.test')).toBeNull();
    expect(sanitizeUrl(null)).toBeNull();
  });
});

describe('dataset scopes', () => {
  const base = emptyEntry('airdrop:surf-1', 'ongoing', snapshotFromCard(card(), NOW), NOW);
  const entries = {
    'airdrop:surf-1': setWalletTag(setNotes(setPriority(base, 'high', NOW), 'check', NOW), 'Main', NOW),
  };

  test('tracked scope exports only tracked entries', () => {
    const dataset = buildDataset({ scope: 'tracked', entries, cards: [card(), card({ id: 'surf-2', n: 'Gamma' })], now: NOW });
    expect(dataset.rows).toHaveLength(1);
    expect(dataset.rows[0].project).toBe('Alpha');
    expect(dataset.rows[0].walletTag).toBe('Main');
    expect(dataset.rows[0].priorityLabel).toBe('High');
    expect(dataset.rows[0].tasksDone).toBe(0);
    expect(dataset.rows[0].tasksTotal).toBe(1);
  });

  test('all scope merges cards and drops, tracked rows first', () => {
    const dataset = buildDataset({
      scope: 'all',
      entries,
      cards: [card(), card({ id: 'surf-2', n: 'Gamma' })],
      drops: [drop()],
      now: NOW,
    });
    expect(dataset.rows.map(r => r.project)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(dataset.rows[0].tracked).toBe(true);
    expect(dataset.rows[1].source).toBe('Drop');
  });

  test('a drop linked through radarId does not duplicate its card', () => {
    const dataset = buildDataset({
      scope: 'all',
      entries,
      cards: [card()],
      drops: [drop({ radarId: 'surf-1' })],
      now: NOW,
    });
    expect(dataset.rows).toHaveLength(1);
    expect(dataset.rows[0].project).toBe('Alpha');
  });

  test('an untracked drop linked through radarId keeps the untracked card row', () => {
    const dataset = buildDataset({
      scope: 'all',
      entries: {},
      cards: [card()],
      drops: [drop({ radarId: 'surf-1' })],
      now: NOW,
    });
    expect(dataset.rows).toHaveLength(1);
    expect(dataset.rows[0].source).toBe('Airdrop');
    expect(dataset.rows[0].tasks.map(t => t.title)).toEqual(['Claim', 'Old']);
  });

  test('RISK items are excluded from catalog scopes but tracked ones stay', () => {
    const risky = card({ id: 'surf-9', n: 'Risky', b: ['risk'] });
    const without = buildDataset({ scope: 'all', entries: {}, cards: [card(), risky], now: NOW });
    expect(without.rows.map(r => r.project)).toEqual(['Alpha']);
    expect(without.hiddenRiskCount).toBe(1);

    const withRisk = buildDataset({ scope: 'all', entries: {}, cards: [card(), risky], includeRisk: true, now: NOW });
    expect(withRisk.rows.map(r => r.project)).toContain('Risky');
    expect(withRisk.hiddenRiskCount).toBe(0);

    const trackedRisky = {
      'airdrop:surf-9': emptyEntry('airdrop:surf-9', 'pending', snapshotFromCard(risky, NOW), NOW),
    };
    const tracked = buildDataset({ scope: 'tracked', entries: trackedRisky, cards: [risky], now: NOW });
    expect(tracked.rows).toHaveLength(1);
    expect(tracked.rows[0].risk).toBe('RISK');
  });

  test('filtered scope honors visible keys per source', () => {
    const dataset = buildDataset({
      scope: 'filtered',
      entries: {},
      cards: [card(), card({ id: 'surf-2', n: 'Gamma' })],
      drops: [drop(), drop({ id: 'd2', project: 'Delta' })],
      visibleCardKeys: new Set(['airdrop:surf-1']),
      visibleDropIds: new Set(['d2']),
      now: NOW,
    });
    expect(dataset.rows.map(r => r.project).sort()).toEqual(['Alpha', 'Delta']);
  });

  test('progress ignores closed tasks', () => {
    const entry = emptyEntry('airdrop:surf-1', 'pending', snapshotFromCard(card(), NOW), NOW);
    const dataset = buildDataset({ scope: 'tracked', entries: { 'airdrop:surf-1': entry }, now: NOW });
    expect(dataset.rows[0].tasksTotal).toBe(1);
    expect(dataset.rows[0].tasksDone).toBe(0);
    expect(dataset.rows[0].progress).toBe(0);
    expect(dataset.rows[0].tasks[0].closed).toBe(false);
    expect(dataset.rows[0].tasks[1].closed).toBe(true);
  });

  test('tasksDone and progress count only done open tasks', () => {
    const base = emptyEntry('airdrop:surf-1', 'pending', snapshotFromCard(card(), NOW), NOW);
    const [openTask, closedTask] = snapshotFromCard(card(), NOW).tasks ?? [];
    const entry = toggleTaskKey(toggleTaskKey(base, openTask!.key, NOW), closedTask!.key, NOW);
    const dataset = buildDataset({ scope: 'tracked', entries: { 'airdrop:surf-1': entry }, now: NOW });
    expect(dataset.rows[0].tasksDone).toBe(1);
    expect(dataset.rows[0].tasksTotal).toBe(1);
    expect(dataset.rows[0].progress).toBe(100);
  });

  test('drop rows carry step tasks and a resolved link', () => {
    const entry = emptyEntry('drop:d1', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const dataset = buildDataset({ scope: 'tracked', entries: { 'drop:d1': entry }, now: NOW });
    expect(dataset.rows[0].tasks).toHaveLength(1);
    expect(dataset.rows[0].tasks[0].kind).toBe('Drop Step');
    expect(dataset.rows[0].url).toBe('https://beta.test/q');
  });

  test('untracked rows count only open tasks, like tracked rows', () => {
    const dataset = buildDataset({ scope: 'all', entries: {}, cards: [card()], drops: [drop()], now: NOW });
    expect(dataset.rows.find(r => r.project === 'Alpha')?.tasksTotal).toBe(1);
    expect(dataset.rows.find(r => r.project === 'Beta')?.tasksTotal).toBe(1);
  });

  test('status is null and statusLabel is empty for untracked catalog rows', () => {
    const dataset = buildDataset({ scope: 'all', entries: {}, cards: [card()], drops: [drop()], now: NOW });
    const alpha = dataset.rows.find(r => r.project === 'Alpha');
    const beta = dataset.rows.find(r => r.project === 'Beta');
    expect(alpha?.status).toBeNull();
    expect(alpha?.statusLabel).toBe('');
    expect(alpha?.tracked).toBe(false);
    expect(beta?.status).toBeNull();
    expect(beta?.statusLabel).toBe('');
    expect(beta?.tracked).toBe(false);
  });
});

describe('naming helpers', () => {
  test('export stems carry the ISO date', () => {
    expect(exportStem('web3-radar-tracker', NOW)).toBe('web3-radar-tracker-2023-11-14');
  });

  test('slugs are safe, unique, and never reserved device names', () => {
    const used = new Set<string>();
    expect(safeSlug('Web3 Radar!', used)).toBe('web3-radar');
    expect(safeSlug('Web3 Radar!', used)).toBe('web3-radar-2');
    expect(safeSlug('CON', new Set())).toBe('con-project');
    expect(safeSlug('../../etc/passwd', new Set())).toBe('etc-passwd');
    expect(safeSlug('   ', new Set())).toBe('project');
  });
});

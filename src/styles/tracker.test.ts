import { createElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { TrackerPanel, type TrackerPanelProps } from '../components/TrackerPanel';
import { emptyEntry } from '../lib/trackerStorage';

const stylesheet = (name: string) => readFileSync(join(import.meta.dir, name), 'utf8');

/** Removes all top-level `@media (...) { ... }` blocks so base rules can be checked independently. */
function stripMediaBlocks(css: string): string {
  return css.replace(/@media\s*\([^)]*\)\s*\{[^]*?\n\}/g, '');
}

/** Body of the standalone rule for `selector`; a selector that shares its block with others returns undefined. */
function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1];
}

/** Every selector of a `display: none` rule that mentions `scope`. */
function hiddenSelectors(css: string, scope: string): string[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const [, selector, body] of clean.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (body.includes('{') || !body.includes('display: none')) continue;
    for (const part of selector.split(',')) {
      if (part.includes(scope)) out.push(part.trim());
    }
  }
  return out;
}

interface RenderedColumn {
  index: number;
  label: string;
  headerClasses: string[];
  bodyClasses: string[];
}

function classList(attrs: string): string[] {
  const raw = attrs.match(/\bclass="([^"]*)"/)?.[1] ?? '';
  return raw.split(/\s+/).filter(Boolean);
}

function renderTrackerColumns(): RenderedColumn[] {
  const noop = () => {};
  const sample = emptyEntry(
    'airdrop:a',
    'pending',
    { name: 'Alpha', ticker: 'ALP', chains: ['Base'], tier: 'A', capturedAt: 1_700_000_000_000, tasks: [] },
    1_700_000_000_000,
  );
  const props: TrackerPanelProps = {
    entries: [sample],
    searchRef: { current: null },
    onSetStatus: noop,
    onResetStatus: noop,
    onSetPriority: noop,
    onSetWalletTag: noop,
    onSetNotes: noop,
    onToggleTask: noop,
    onAddCustomTask: noop,
    onToggleCustomTask: noop,
    onRemoveCustomTask: noop,
    onRemoveEntry: noop,
    onOpenExport: noop,
    onBackup: noop,
    onRestore: noop,
    onGoAirdrops: noop,
    onGoDrops: noop,
  };
  const html = renderToStaticMarkup(createElement(TrackerPanel, props));
  const thead = html.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? '';
  const tbodyRow = html.match(/<tbody><tr[^>]*>([\s\S]*?)<\/tr>/)?.[1] ?? '';

  const headers = [...thead.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)].map(([, attrs, inner]) => ({
    label: inner.replace(/<[^>]+>/g, '').trim(),
    classes: classList(attrs),
  }));
  const cells = [...tbodyRow.matchAll(/<(?:td|th)\b([^>]*)>[\s\S]*?<\/(?:td|th)>/g)].map(([, attrs]) =>
    classList(attrs),
  );

  expect(headers.length).toBeGreaterThan(0);
  expect(cells.length).toBe(headers.length);

  return headers.map((header, i) => ({
    index: i + 1,
    label: header.label,
    headerClasses: header.classes,
    bodyClasses: cells[i],
  }));
}

/** Evaluates whether any `display: none` selector under `scope` hides a rendered header or body cell. */
function isHiddenBy(
  selectors: string[],
  scope: string,
  cell: { index: number; classes: string[]; inThead: boolean },
): boolean {
  return selectors.some(sel => {
    if (!sel.startsWith(scope)) return false;
    const tail = sel.slice(scope.length).trim();
    if (tail.startsWith('thead ') && !cell.inThead) return false;
    if (tail.startsWith('tbody ') && cell.inThead) return false;
    const nth = tail.match(/:nth-child\((\d+)\)/);
    if (nth) return Number(nth[1]) === cell.index;
    const cls = tail.match(/\.([a-zA-Z0-9_-]+)$/)?.[1];
    return cls ? cell.classes.includes(cls) : false;
  });
}

describe('tracker search focus', () => {
  const css = stylesheet('tracker.css');

  test('focus inside the search shows one outline, on the wrapper', () => {
    const wrapper = ruleBody(css, '.tracker-search:focus-within') ?? '';
    expect(wrapper).toContain('outline: var(--focus-outline-width) solid var(--color-accent)');
    expect(ruleBody(css, '.tracker-search input:focus-visible')).toContain('outline: none');
  });
});

describe('tracker table telemetry columns', () => {
  const css = stylesheet('tracker.css');
  const baseCss = stripMediaBlocks(css);
  const scope = '.tracker-table.hide-telemetry';
  const mobileBlocks = [...css.matchAll(/@media \(max-width: 720px\) \{([^]*?)\n\}/g)].map(m => m[1]);
  const baseHidden = hiddenSelectors(baseCss, scope);
  const mobileHidden = mobileBlocks.flatMap(block => hiddenSelectors(block, scope));
  const columns = renderTrackerColumns();
  const column = (label: string) => {
    const found = columns.find(c => c.label === label);
    if (!found) throw new Error(`missing rendered column ${label}`);
    return found;
  };

  test('uses semantic header classes instead of positional nth-child selectors', () => {
    const allHidden = [...baseHidden, ...mobileHidden];
    expect(allHidden.filter(s => s.includes('nth-child'))).toEqual([]);
  });

  test('hiding telemetry hides both header and body cells for Tier and Updated, while keeping Progress and Wallet visible', () => {
    for (const label of ['Tier', 'Updated']) {
      const col = column(label);
      expect(isHiddenBy(baseHidden, scope, { index: col.index, classes: col.headerClasses, inThead: true })).toBe(true);
      expect(isHiddenBy(baseHidden, scope, { index: col.index, classes: col.bodyClasses, inThead: false })).toBe(true);
    }
    for (const label of ['Progress', 'Wallet']) {
      const col = column(label);
      expect(isHiddenBy(baseHidden, scope, { index: col.index, classes: col.headerClasses, inThead: true })).toBe(false);
      expect(isHiddenBy(baseHidden, scope, { index: col.index, classes: col.bodyClasses, inThead: false })).toBe(false);
    }
  });

  test('hiding telemetry on mobile also hides both header and body cells for Progress, never Wallet', () => {
    const progress = column('Progress');
    expect(isHiddenBy(mobileHidden, scope, { index: progress.index, classes: progress.headerClasses, inThead: true })).toBe(true);
    expect(isHiddenBy(mobileHidden, scope, { index: progress.index, classes: progress.bodyClasses, inThead: false })).toBe(true);

    const wallet = column('Wallet');
    expect(isHiddenBy(mobileHidden, scope, { index: wallet.index, classes: wallet.headerClasses, inThead: true })).toBe(false);
    expect(isHiddenBy(mobileHidden, scope, { index: wallet.index, classes: wallet.bodyClasses, inThead: false })).toBe(false);
  });
});

describe('project card tracked header wrapping', () => {
  const css = stylesheet('feeds.css');
  const baseCss = stripMediaBlocks(css);
  const phoneBlocks = [...css.matchAll(/@media \(max-width: 640px\) \{([^]*?)\n\}/g)].map(m => m[1]).join('\n');
  const trackedRow = '.project-card .cardrow:has(.tracker-status-select)';

  test('a tracked card wraps at narrow card widths outside mobile breakpoints too', () => {
    expect(ruleBody(baseCss, trackedRow)).toContain('flex-wrap: wrap');
    const titleWrap = ruleBody(baseCss, `${trackedRow} .cardtitle-wrap`) ?? '';
    expect(titleWrap).toMatch(/flex:\s*1\s+1\s+\d+px/);
    expect(titleWrap).toContain('min-width: 0');
    expect(ruleBody(baseCss, `${trackedRow} .card-actions`)).toContain('margin-left: auto');
  });

  test('on phones a tracked card puts its action group on a full-width right-aligned row', () => {
    const actions = ruleBody(phoneBlocks, `${trackedRow} .card-actions`) ?? '';
    expect(actions).toContain('flex: 1 0 100%');
    expect(actions).toContain('justify-content: flex-end');
  });

  test('mobile drops header note reserves four line heights for async timestamp and X-unavailable copy', () => {
    const note = ruleBody(phoneBlocks, '#panel-drops .section-head .note') ?? '';
    expect(note).toContain('min-height: 4lh');
  });
});

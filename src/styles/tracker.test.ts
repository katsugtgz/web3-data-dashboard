import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const stylesheet = (name: string) => readFileSync(join(import.meta.dir, name), 'utf8');

/** Body of the standalone rule for `selector`; a selector that shares its block with others returns undefined. */
function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1];
}

/** Every selector of a `display: none` rule that mentions `scope`. */
function hiddenSelectors(css: string, scope: string): string[] {
  const out: string[] = [];
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (body.includes('{') || !body.includes('display: none')) continue;
    for (const part of selector.split(',')) {
      if (part.includes(scope)) out.push(part.trim());
    }
  }
  return out;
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
  const scope = '.tracker-table.hide-telemetry';
  const mobileBlocks = [...css.matchAll(/@media \(max-width: 720px\) \{([^]*?)\n\}/g)].map(m => m[1]);

  test('hiding telemetry also hides the Tier and Updated headers', () => {
    // Header order: Expand, Project, Status, Priority, Progress, Tier, Wallet, Notes, Updated, Actions.
    const hidden = hiddenSelectors(css, scope);
    expect(hidden).toContain(`${scope} .th-num`);
    expect(hidden).toContain(`${scope} thead th:nth-child(9)`);
  });

  test('hiding telemetry on mobile also hides the Progress header', () => {
    const hidden = mobileBlocks.flatMap(block => hiddenSelectors(block, scope));
    expect(hidden).toContain(`${scope} thead th:nth-child(5)`);
  });

  test('hiding telemetry never hides the Wallet column', () => {
    const hidden = [...hiddenSelectors(css, scope), ...mobileBlocks.flatMap(block => hiddenSelectors(block, scope))];
    expect(hidden.filter(s => s.includes('nth-child(7)'))).toEqual([]);
  });
});

describe('project card header on phones', () => {
  const css = stylesheet('feeds.css');
  const phoneBlocks = [...css.matchAll(/@media \(max-width: 640px\) \{([^]*?)\n\}/g)].map(m => m[1]).join('\n');
  const trackedRow = '.project-card .cardrow:has(.tracker-status-select)';

  test('a tracked card drops its action group below the title', () => {
    expect(ruleBody(phoneBlocks, trackedRow)).toContain('flex-wrap: wrap');
    expect(ruleBody(phoneBlocks, `${trackedRow} .card-actions`)).toContain('flex: 1 0 100%');
  });
});

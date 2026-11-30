import { describe, expect, test } from 'bun:test';
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ChainOption, DropsFiltersState } from '../hooks/useDropsFilters';
import { DropsFilterDock } from './DropsFilterDock';

const noop = () => {};
const GIWA = 'GIWA Sepolia';

/** Dock markup for `live` live chains plus the curated GIWA chain, which sorts last at one drop. */
function renderDock(live: number, chain = 'All'): string {
  const chainOptions: ChainOption[] = Array.from({ length: live }, (_, i) => [`Chain ${i}`, live - i]);
  chainOptions.push([GIWA, 1]);
  const filters = {
    chainOptions,
    curatedChains: new Set([GIWA]),
    chain,
    setChain: noop,
    query: '',
    setQuery: noop,
    sort: 'score',
    setSort: noop,
    hideRisk: true,
    toggleHideRisk: noop,
    minSources: 1,
    setMinSources: noop,
  } as unknown as DropsFiltersState;
  return renderToStaticMarkup(<DropsFilterDock filters={filters} searchRef={createRef<HTMLInputElement>()} />);
}

describe('DropsFilterDock chain strip', () => {
  test('keeps the curated chain one click away past the top window', () => {
    const html = renderDock(14);

    expect(html).toContain(GIWA);
    expect(html).toContain('+6 more');
    expect(html).not.toContain('Chain 9');
  });

  test('hides the toggle while every overflow chain is already shown', () => {
    const html = renderDock(8);

    expect(html).toContain(GIWA);
    expect(html).not.toContain('more');
  });

  test('also pins the active chain', () => {
    const html = renderDock(14, 'Chain 9');

    expect(html).toContain('Chain 9');
    expect(html).toContain(GIWA);
    expect(html).toContain('+5 more');
  });
});

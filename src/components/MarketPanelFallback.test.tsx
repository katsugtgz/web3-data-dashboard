import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MarketSection } from '../../shared/types';
import { MarketPanel } from './MarketPanel';
import { resolveMarketSort } from '../lib/marketSort';
import { createHookHarness } from './hookTestHarness';

const fallback: MarketSection = {
  id: 'trending', title: 'Trending Tokens', blurb: 'CoinGecko searches',
  cols: ['Token', 'Price', '24h'], rows: [], source: 'CoinGecko',
  sourceUrl: 'https://www.coingecko.com', fetchedAt: Date.now(), stale: false,
  fallbackFrom: 'DexScreener',
};

test('labels fallback separately from freshness, including legacy snapshots', () => {
  const html = renderToStaticMarkup(<MarketPanel section={fallback} />);
  expect(html).toContain('Fallback from DexScreener');
  expect(html).toContain('Updated');
  const { fallbackFrom: _ignored, ...legacy } = fallback;
  expect(renderToStaticMarkup(<MarketPanel section={legacy} />)).toContain('Fallback from DexScreener');
  const normal = { ...legacy, source: 'DexScreener', cols: ['Token', 'Chain', 'Boosts', 'Links'] };
  expect(renderToStaticMarkup(<MarketPanel section={normal} />)).not.toContain('Fallback from DexScreener');
});

test('sort remembers semantic column, never silently reuses its old index for a different provider', () => {
  const saved = { col: 2, dir: -1 as const, columnName: 'Boosts', schema: JSON.stringify(['Token', 'Chain', 'Boosts', 'Links']) };
  expect(resolveMarketSort(saved, ['Token', 'Price', '24h'], { col: -1, dir: 1 })).toEqual({col: -1, dir: 1});
  expect(resolveMarketSort(saved, ['Token', 'Boosts', 'Chain'], { col: -1, dir: 1 })).toEqual({col: 1, dir: -1});
  expect(resolveMarketSort(saved, ['Token', 'Chain', 'Boosts', 'Links'], { col: -1, dir: 1 })).toEqual({col: 2, dir: -1});
});


test('the live panel does not transfer Boosts or Links sort to CoinGecko and resets on reverse transition', () => {
  const dex: MarketSection = { ...fallback, source: 'DexScreener', fallbackFrom: undefined,
    cols: ['Token', 'Chain', 'Boosts', 'Links'],
    rows: [{ id: 'one', cells: ['One', 'Base', '10', 'https://example.com'], sortValues: ['One', 'Base', 10, 'https://example.com'] }] };
  const cg: MarketSection = { ...fallback,
    rows: [{ id: 'two', cells: ['Two', '$1', '3%'], sortValues: ['Two', 1, 3] }] };
  const h = createHookHarness();
  let tree = h.renderTree(MarketPanel, {section: dex});
  expect(tree.find(e => e.type === 'th' && e.text.includes('Boosts')).props['aria-sort']).toBe('descending');
  tree.find(e => e.type === 'button' && e.text.includes('Links')).props.onClick();
  tree = h.renderTree(MarketPanel, {section: dex});
  expect(tree.find(e => e.type === 'th' && e.text.includes('Links')).props['aria-sort']).toBe('ascending');
  tree = h.renderTree(MarketPanel, {section: cg});
  expect(tree.elements.filter(e => e.type === 'th' && e.props['aria-sort']).length).toBe(0);
  tree.find(e => e.type === 'button' && e.text.includes('24h')).props.onClick();
  tree = h.renderTree(MarketPanel, {section: cg});
  expect(tree.find(e => e.type === 'th' && e.text.includes('24h')).props['aria-sort']).toBe('descending');
  tree = h.renderTree(MarketPanel, {section: dex});
  expect(tree.find(e => e.type === 'th' && e.text.includes('Boosts')).props['aria-sort']).toBe('descending');
  expect(tree.find(e => e.type === 'th' && e.text.includes('Links')).props['aria-sort']).toBeUndefined();
  h.unmount();
});

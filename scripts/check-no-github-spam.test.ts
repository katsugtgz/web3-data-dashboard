import { expect, test } from 'bun:test';
import { findGithubSpam } from './check-no-github-spam.mts';
import type { MarketsResponse } from '../shared/types';

function marketsWithGithub(rows: MarketsResponse['sections'][number]['rows']): MarketsResponse {
  return {
    generatedAt: 0,
    sections: [
      { id: 'crypto', title: 'Crypto', blurb: '', cols: [], rows: [], source: 'test', sourceUrl: 'https://example.com', fetchedAt: 0, stale: false },
      { id: 'github', title: 'GitHub Radar', blurb: '', cols: ['Repo', 'Language', 'Stars', 'Updated'], rows, source: 'GitHub Search', sourceUrl: 'https://github.com/search', fetchedAt: 0, stale: false },
    ],
    sectors: [],
  };
}

test('flags high-confidence spam template repos', () => {
  const markets = marketsWithGithub([
    { id: 'Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics', cells: ['Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics', 'Solidity', '0', '2026-12-07'], sortValues: ['x', 'Solidity', 0, 0] },
    { id: 'decdn/decdn', cells: ['decdn/decdn', 'Rust', '53', '2026-12-07'], sortValues: ['decdn/decdn', 'Rust', 53, 0] },
  ]);
  expect(findGithubSpam(markets)).toEqual([
    'Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics',
  ]);
});

test('keeps clean repos and high-star legit bot tools', () => {
  const markets = marketsWithGithub([
    { id: 'binharold/strknftlaunch', cells: ['binharold/strknftlaunch', 'JavaScript', '0', '2026-12-07'], sortValues: ['x', 'JavaScript', 0, 0] },
    { id: 'example/real-arbitrage-bot', cells: ['example/real-arbitrage-bot', 'TypeScript', '500', '2026-12-07'], sortValues: ['x', 'TypeScript', 500, 0] },
  ]);
  expect(findGithubSpam(markets)).toEqual([]);
});

test('returns empty when github section missing', () => {
  const markets: MarketsResponse = { generatedAt: 0, sections: [], sectors: [] };
  expect(findGithubSpam(markets)).toEqual([]);
});

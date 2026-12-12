import { expect, test } from 'bun:test';
import { summarizeLighthouseRuns } from './report-lighthouse-outliers.mts';

test('reports individual performance outliers when the median is healthy', () => {
  const make = (score: number, tbt: number) => ({
    categories: { performance: { score } },
    audits: { 'total-blocking-time': { numericValue: tbt } },
  });
  const report = summarizeLighthouseRuns([make(.76, 1140), make(.99, 142.5), make(.98, 153.5)], .9);
  expect(report).toContain('| 1 | 76 | 1140 ms | Below 90 |');
  expect(report).toContain('| 2 | 99 | 142.5 ms | Within threshold |');
  expect(report).toContain('| 3 | 98 | 153.5 ms | Within threshold |');
});

test('reports missing metrics without manufacturing scores', () => {
  const report = summarizeLighthouseRuns([{}, {}], .9);
  expect(report).toContain('No Lighthouse runs with a performance score were available.');
});

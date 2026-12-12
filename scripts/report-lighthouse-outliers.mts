import { appendFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import config from '../lighthouserc.json';

interface LighthouseRun {
  categories?: { performance?: { score?: number | null } };
  audits?: { 'total-blocking-time'?: { numericValue?: number | null } };
}

export function summarizeLighthouseRuns(reports: (LighthouseRun | null)[], minScore: number): string {
  const rows = reports.flatMap((report, index) => {
    const score = report?.categories?.performance?.score;
    if (typeof score !== 'number' || !Number.isFinite(score)) return [];
    const tbt = report?.audits?.['total-blocking-time']?.numericValue;
    const blockingTime = typeof tbt === 'number' && Number.isFinite(tbt) ? `${tbt} ms` : 'Unavailable';
    const status = score < minScore ? `Below ${Math.round(minScore * 100)}` : 'Within threshold';
    return [`| ${index + 1} | ${Math.round(score * 100)} | ${blockingTime} | ${status} |`];
  });
  return [
    '### Lighthouse performance by run',
    '',
    ...(rows.length ? [
      '| Run | Performance | Total blocking time | Performance threshold |',
      '| --- | --- | --- | --- |',
      ...rows,
    ] : ['No Lighthouse runs with a performance score were available.']),
    '',
  ].join('\n');
}

if (import.meta.main) {
  const dir = process.argv[2] ?? '.lighthouseci';
  const files = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const reports = await Promise.all(files.filter(name => /^lhr-.*\.json$/.test(name)).sort()
    .map(name => Bun.file(join(dir, name)).json() as Promise<LighthouseRun>));
  const minScore = config.ci.assert.assertions['categories:performance'][1];
  if (typeof minScore !== 'object') throw new Error('Lighthouse performance threshold is missing');
  const report = summarizeLighthouseRuns(reports, minScore.minScore);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
  else console.log(report);
}

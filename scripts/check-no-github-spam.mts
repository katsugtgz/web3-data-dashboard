import { readFile } from 'node:fs/promises';
import { isSpamGithubRepo } from '../shared/publicMarkets';
import type { MarketsResponse } from '../shared/types';

/**
 * Release gate: fail if the published `github` market section still contains
 * spam arbitrage-bot / drainer template repos. Mirrors the read-time filter in
 * `filterPublicMarkets`, so a regression there fails the Pages build instead
 * of shipping silently.
 */
export function findGithubSpam(markets: MarketsResponse): string[] {
  const section = markets.sections?.find(s => s.id === 'github');
  if (!section || !Array.isArray(section.rows)) return [];
  const spam: string[] = [];
  for (const row of section.rows) {
    const fullName =
      typeof row.id === 'string' && row.id ? row.id : typeof row.cells?.[0] === 'string' ? row.cells[0] : '';
    const rawStars = row.sortValues?.[2];
    const stars =
      typeof rawStars === 'number' && Number.isFinite(rawStars)
        ? rawStars
        : Number(String(row.cells?.[2] ?? '0').replace(/,/g, '')) || 0;
    if (isSpamGithubRepo({ full_name: fullName, stargazers_count: stars })) spam.push(fullName || '(unnamed)');
  }
  return spam;
}

if (import.meta.main) {
  try {
    const path = process.argv[2];
    if (!path) throw new Error('Usage: bun scripts/check-no-github-spam.mts <markets.json>');
    const markets = JSON.parse(await readFile(path, 'utf8')) as MarketsResponse;
    const spam = findGithubSpam(markets);
    if (spam.length > 0) {
      console.error(`GitHub Radar spam gate: ${spam.length} spam repo(s) in ${path}:`);
      for (const name of spam) console.error(`- ${name}`);
      process.exitCode = 1;
    } else {
      console.log(`OK: no GitHub Radar spam rows in ${path}`);
    }
  } catch (error) {
    console.error('GitHub Radar spam gate unavailable:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  }
}

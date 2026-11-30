import { withOpportunities } from '../shared/opportunities';
import { isPublicDropNoise } from '../shared/dropNoise';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findGamblingAirdropViolations, findGamblingFeedViolations, isGamblingSourceHandle } from '../shared/gamblingFilter';
import { withOfficialTestnets } from '../shared/officialTestnets';
import { filterPublicMarkets } from '../shared/publicMarkets';
import type { AirdropFeed, FeedResponse, MarketsResponse, SourceHealth } from '../shared/types';
import { checkTaskRefs } from './check-task-refs.mts';

const REQUIRED_SNAPSHOT_VALIDATORS: readonly [string, (data: unknown) => boolean][] = [
  [
    'airdrops.json',
    data =>
      Boolean(data) &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Array.isArray((data as { cards?: unknown }).cards) &&
      ((data as { cards: unknown[] }).cards.length > 0),
  ],
  [
    'markets.json',
    data =>
      Boolean(data) &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Array.isArray((data as { sections?: unknown }).sections) &&
      ((data as { sections: unknown[] }).sections.length > 0),
  ],
  [
    'feed.json',
    data =>
      Boolean(data) &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Array.isArray((data as { items?: unknown }).items) &&
      ((data as { items: unknown[] }).items.length > 0),
  ],
  ['sources.json', data => Array.isArray(data) && data.length > 0],
];

export async function validatePagesDataDir(dataDir: string): Promise<void> {
  for (const [file, isValid] of REQUIRED_SNAPSHOT_VALIDATORS) {
    const filePath = join(dataDir, file);
    let raw: string;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (err) {
      throw new Error(`Missing required Pages snapshot ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in Pages snapshot ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!isValid(parsed)) {
      throw new Error(`Empty or malformed Pages snapshot ${file}`);
    }
    if (file === 'airdrops.json') {
      const violations = findGamblingAirdropViolations(parsed as AirdropFeed);
      if (violations.length > 0) {
        throw new Error(
          `Forbidden gambling/betting entries in Pages snapshot ${file}: ${violations.slice(0, 5).join('; ')}`,
        );
      }
    } else if (file === 'feed.json') {
      const violations = findGamblingFeedViolations(parsed as FeedResponse);
      if (violations.length > 0) {
        throw new Error(
          `Forbidden gambling/betting entries in Pages snapshot ${file}: ${violations.slice(0, 5).join('; ')}`,
        );
      }
    }
  }
}

async function copyJsonFiles(srcDir: string, destDir: string, label: string): Promise<string[]> {
  await mkdir(destDir, { recursive: true });
  const files = (await readdir(srcDir)).filter(file => file.endsWith('.json'));
  for (const file of files) {
    await copyFile(join(srcDir, file), join(destDir, file));
    console.log(`${label}: ${destDir}/${file} copied`);
  }
  return files;
}

export async function copyAndValidateSnapshots(srcDir: string, destDir: string, now=Date.now()): Promise<string[]> {
  const copied = await copyJsonFiles(srcDir, destDir, 'snapshot');
  await validatePagesDataDir(destDir);
  const airdropPath = join(destDir, 'airdrops.json');
  const marketPath = join(destDir, 'markets.json');
  const airdrops = JSON.parse(await readFile(airdropPath, 'utf8')) as AirdropFeed;
  const markets = filterPublicMarkets(JSON.parse(await readFile(marketPath, 'utf8')) as MarketsResponse);
  if (markets.sections.length === 0) throw new Error('No supported market sections in Pages snapshot');
  const feedPath = join(destDir, 'feed.json');
  const feed = JSON.parse(await readFile(feedPath, 'utf8')) as FeedResponse;
  const cleanItems = feed.items.filter(item => !isPublicDropNoise(item));
  if (!cleanItems.length) throw new Error('No public Drops after opportunity filtering; refusing empty Pages snapshot');
  const sourcesPath = join(destDir, 'sources.json');
  const sources = JSON.parse(await readFile(sourcesPath, 'utf8')) as SourceHealth[];
  const cleanSources = sources.filter(s => !isGamblingSourceHandle(s.handle));
  if (!cleanSources.length) throw new Error('No supported sources in Pages snapshot');
  await Promise.all([
    ...(cleanSources.length === sources.length ? [] : [writeFile(sourcesPath, JSON.stringify(cleanSources))]),
    writeFile(airdropPath, JSON.stringify(withOpportunities(withOfficialTestnets(airdrops), [], now))),
    writeFile(marketPath, JSON.stringify(markets)),
    ...(cleanItems.length === feed.items.length ? [] : [writeFile(feedPath, JSON.stringify({...feed, items: cleanItems}))]),
  ]);
  return copied;
}

/** Copies the task manifest and its references byte for byte: the manifest pins each reference by hash. */
export async function copyTaskRefs(srcDir: string, destDir: string): Promise<string[]> {
  return copyJsonFiles(srcDir, destDir, 'task-ref');
}

/** Throws unless the task manifest and every reference it pins pass the integrity gate under `rootDir`. */
export async function assertTaskRefsIntact(rootDir = '.'): Promise<void> {
  const result = await checkTaskRefs({ rootDir });
  if (!result.ok) {
    throw new Error(`Task reference check failed:\n${result.problems.map(problem => ` - ${problem}`).join('\n')}`);
  }
}

if (import.meta.main) {
  await Bun.$`vite build`;
  await copyAndValidateSnapshots('data/snapshot', 'dist/data');
  await assertTaskRefsIntact();
  await copyTaskRefs('data/tasks', 'dist/data/tasks');
}

import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createTestD1, MIGRATION_FILES } from './helpers';
import { dispatchHeavyIngestIfDue } from '../src/lib/heavyDispatch';
import { collectKnownDomainEntries } from '../src/safety';
import type { MarketSection } from '../../shared/types';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const MIN = 60_000;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function setup(ageMin: number | null, status = 204) {
  const { db, sqlite } = createTestD1();
  if (ageMin !== null) {
    sqlite.query(`INSERT INTO snapshots (key, body, etag, fetched_at) VALUES ('markets:defi', '{}', 'e', ?)`).run(NOW - ageMin * MIN);
  }
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { calls, env: { DB: db, HEAVY_DISPATCH_REPO: 'owner/repo', HEAVY_DISPATCH_TOKEN: 'test-token' } };
}

describe('heavy ingest trigger', () => {
  test('starts the workflow once when data is due', async () => {
    const { calls, env } = setup(31);
    expect(await dispatchHeavyIngestIfDue(env, NOW)).toBe(true);
    expect(await dispatchHeavyIngestIfDue(env, NOW + 5 * MIN)).toBe(false);
    expect(await dispatchHeavyIngestIfDue(env, NOW + 25 * MIN)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.github.com/repos/owner/repo/actions/workflows/ingest-heavy.yml/dispatches');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.body).toBe('{"ref":"master"}');
  });

  test('runs when no snapshot exists yet', async () => {
    expect(await dispatchHeavyIngestIfDue(setup(null).env, NOW)).toBe(true);
  });

  test('stays quiet while data is recent, or without a token or valid repo', async () => {
    const fresh = setup(29);
    expect(await dispatchHeavyIngestIfDue(fresh.env, NOW)).toBe(false);
    const due = setup(120);
    expect(await dispatchHeavyIngestIfDue({ ...due.env, HEAVY_DISPATCH_TOKEN: undefined }, NOW)).toBe(false);
    expect(await dispatchHeavyIngestIfDue({ ...due.env, HEAVY_DISPATCH_REPO: 'owner/repo/../x' }, NOW)).toBe(false);
    expect([...fresh.calls, ...due.calls]).toHaveLength(0);
  });

  test('a rejected request retries on the next tick and never logs the token', async () => {
    const { calls, env } = setup(120, 401);
    await expect(dispatchHeavyIngestIfDue(env, NOW)).rejects.toThrow('heavy dispatch HTTP 401');
    await expect(dispatchHeavyIngestIfDue(env, NOW + 5 * MIN)).rejects.toThrow(/^heavy dispatch HTTP 401$/);
    expect(calls).toHaveLength(2);
  });
});

describe('Jupiter brand name', () => {
  test('a DefiLlama product at jup.ag seeds the brand name; other protocols keep theirs', () => {
    const section = {
      rows: [
        { id: 'a', cells: ['Jupiter Lend'], href: 'https://jup.ag/' },
        { id: 'b', cells: ['Kamino Lend'], href: 'https://kamino.finance/' },
      ],
    } as unknown as MarketSection;
    const names = new Map(collectKnownDomainEntries(null, section).map(e => [e.domain, e.project]));
    expect(names.get('jup.ag')).toBe('Jupiter');
    expect(names.get('kamino.finance')).toBe('Kamino Lend');
  });

  test('the migration renames only the mislabelled jup.ag rows', () => {
    const { sqlite } = createTestD1(MIGRATION_FILES.slice(0, 12));
    const add = (id: string, project: string, domain: string) =>
      sqlite.query(
        `INSERT INTO clusters (id, project, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen)
         VALUES (?, ?, ?, '[]', '[]', 's', 'rule', 'ok', '[]', 0, 1, 0, 0)`,
      ).run(id, project, domain);
    add('jup', 'Jupiter Lend', 'jup.ag');
    add('other', 'Jupiter Lend', 'example.org');
    sqlite.query(`INSERT INTO known_domains (domain, project, origin) VALUES ('jup.ag', 'Jupiter Lend', 'defi')`).run();
    sqlite.exec(readFileSync(new URL('../migrations/0013_jupiter_brand_name.sql', import.meta.url), 'utf8'));
    expect(sqlite.query('SELECT id, project FROM clusters ORDER BY id').all()).toEqual([
      { id: 'jup', project: 'Jupiter' },
      { id: 'other', project: 'Jupiter Lend' },
    ]);
    expect(sqlite.query('SELECT project FROM known_domains').get()).toEqual({ project: 'Jupiter' });
  });
});

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createTestD1 } from '../worker/test/helpers';
import { runHeavyIngest } from './ingest-heavy.mts';

const SAMPLE_PROTOCOLS = [
  {
    name: 'Aave',
    symbol: 'AAVE',
    category: 'Lending',
    tvl: 12_000_000_000,
    change_1d: 2.5,
    change_7d: 5.1,
    chains: ['Ethereum', 'Arbitrum'],
    url: 'https://aave.com',
  },
];

const SAMPLE_YIELDS = {
  data: [
    {
      project: 'aave-v3',
      symbol: 'USDC',
      chain: 'Ethereum',
      tvlUsd: 500_000_000,
      apy: 5.4,
      apyBase: 5.4,
      apyReward: 0,
      stablecoin: true,
    },
  ],
};

describe('ingest-heavy independent settlement & D1 error telemetry', () => {
  test('writes both sections cleanly without BEGIN/COMMIT and cleans up mkdtemp dir', async () => {
    let executedSql = '';
    let capturedDir = '';
    const res = await runHeavyIngest({
      nowMs: 1_800_000_000_000,
      dryRun: false,
      fetchJson: async url => (url.includes('protocols') ? SAMPLE_PROTOCOLS : SAMPLE_YIELDS),
      executeSqlFile: async sqlPath => {
        capturedDir = dirname(sqlPath);
        executedSql += (executedSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
        expect(existsSync(sqlPath)).toBe(true);
      },
      log: () => {},
    });

    expect(res.okKeys).toEqual(['markets:defi', 'markets:yields']);
    expect(res.failedKeys).toEqual([]);
    expect(executedSql).not.toMatch(/\bBEGIN\b|\bCOMMIT\b/i);
    expect(capturedDir).toContain('web3-radar-heavy-');
    expect(existsSync(capturedDir)).toBe(false);

    const { sqlite } = createTestD1();
    sqlite.exec(executedSql);
    const rows = sqlite.query('SELECT key, ok, error, fetched_at FROM snapshots ORDER BY key').all() as {
      key: string;
      ok: number;
      error: string | null;
      fetched_at: number;
    }[];
    expect(rows).toEqual([
      { key: 'markets:defi', ok: 1, error: null, fetched_at: 1_800_000_000_000 },
      { key: 'markets:yields', ok: 1, error: null, fetched_at: 1_800_000_000_000 },
    ]);
  });

  test('retries a timed-out DefiLlama GET once, then writes normal success telemetry', async () => {
    const { sqlite } = createTestD1();
    const delays: number[] = [];
    let defiAttempts = 0;
    let yieldsAttempts = 0;

    const result = await runHeavyIngest({
      nowMs: 1_800_000_000_000,
      dryRun: false,
      fetchJson: async url => {
        if (url.includes('protocols')) {
          if (++defiAttempts === 1) throw new DOMException('The operation timed out.', 'TimeoutError');
          return SAMPLE_PROTOCOLS;
        }
        yieldsAttempts++;
        return SAMPLE_YIELDS;
      },
      sleep: async ms => { delays.push(ms); },
      executeSqlFile: async sqlPath => { sqlite.exec(await readFile(sqlPath, 'utf8')); },
      log: () => {},
    });

    expect(defiAttempts).toBe(2);
    expect(yieldsAttempts).toBe(1);
    expect(delays).toEqual([5_000]);
    expect(result.okKeys).toEqual(['markets:defi', 'markets:yields']);
    expect(sqlite.query('SELECT key, ok, error, fetched_at FROM snapshots ORDER BY key').all()).toEqual([
      { key: 'markets:defi', ok: 1, error: null, fetched_at: 1_800_000_000_000 },
      { key: 'markets:yields', ok: 1, error: null, fetched_at: 1_800_000_000_000 },
    ]);
  });

  test('exhausts the timeout retry, preserves the last good snapshot, and fails the run', async () => {
    const { sqlite } = createTestD1();
    sqlite.exec(`INSERT INTO snapshots (key, body, etag, fetched_at, ok, error)
      VALUES ('markets:defi', '{"rows":[{"id":"last-good"}]}', 'old-etag', 1700000000000, 1, NULL);`);
    const delays: number[] = [];
    let defiAttempts = 0;

    await expect(runHeavyIngest({
      nowMs: 1_800_000_000_000,
      dryRun: false,
      fetchJson: async url => {
        if (!url.includes('protocols')) return SAMPLE_YIELDS;
        defiAttempts++;
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
      sleep: async ms => { delays.push(ms); },
      executeSqlFile: async sqlPath => { sqlite.exec(await readFile(sqlPath, 'utf8')); },
      log: () => {},
    })).rejects.toThrow('markets:defi: The operation timed out.');

    expect(defiAttempts).toBe(2);
    expect(delays).toEqual([5_000]);
    expect(sqlite.query("SELECT body, etag, fetched_at, ok, error, last_attempt_at FROM snapshots WHERE key = 'markets:defi'").get()).toEqual({
      body: '{"rows":[{"id":"last-good"}]}',
      etag: "old-etag",
      fetched_at: 1_700_000_000_000,
      ok: 0,
      error: 'The operation timed out.',
      last_attempt_at: 1_800_000_000_000,
    });
    expect(sqlite.query("SELECT ok FROM snapshots WHERE key = 'markets:yields'").get()).toEqual({ ok: 1 });
  });

  test('when one upstream fails, still writes the healthy section + preserves last-good body/etag/fetched_at on the failed key, then throws', async () => {
    const { sqlite } = createTestD1();
    sqlite.exec(
      `INSERT INTO snapshots (key, body, etag, fetched_at, ok, error)
       VALUES ('markets:yields', '{"id":"yields","rows":[{"id":"old"}]}', '"old-etag"', 1700000000000, 1, NULL);`,
    );

    let executedSql = '';
    let yieldsAttempts = 0;
    await expect(
      runHeavyIngest({
        nowMs: 1_800_000_000_000,
        dryRun: false,
        fetchJson: async url => {
          if (url.includes('protocols')) return SAMPLE_PROTOCOLS;
          yieldsAttempts++;
          throw new Error("Upstream '502' gateway error");
        },
        executeSqlFile: async sqlPath => {
          executedSql += (executedSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
        },
        log: () => {},
      }),
    ).rejects.toThrow(/markets:yields/);

    expect(executedSql).not.toMatch(/\bBEGIN\b|\bCOMMIT\b/i);
    sqlite.exec(executedSql);

    const defiRow = sqlite
      .query("SELECT key, ok, error, fetched_at FROM snapshots WHERE key = 'markets:defi'")
      .get() as { key: string; ok: number; error: string | null; fetched_at: number };
    expect(defiRow).toEqual({
      key: 'markets:defi',
      ok: 1,
      error: null,
      fetched_at: 1_800_000_000_000,
    });

    const yieldsRow = sqlite
      .query("SELECT key, body, etag, fetched_at, ok, error FROM snapshots WHERE key = 'markets:yields'")
      .get() as { key: string; body: string; etag: string; fetched_at: number; ok: number; error: string | null };
    expect(yieldsRow.body).toBe('{"id":"yields","rows":[{"id":"old"}]}');
    expect(yieldsRow.etag).toBe('"old-etag"');
    expect(yieldsRow.fetched_at).toBe(1_700_000_000_000);
    expect(yieldsRow.ok).toBe(0);
    expect(yieldsRow.error).toContain("Upstream '502' gateway error");
    expect(yieldsAttempts).toBe(1);
  });

  test('when a section returns 0 rows, emits error telemetry instead of overwriting with empty rows', async () => {
    const { sqlite } = createTestD1();
    let executedSql = '';

    await expect(
      runHeavyIngest({
        nowMs: 1_800_000_000_000,
        dryRun: false,
        fetchJson: async url => (url.includes('protocols') ? [] : SAMPLE_YIELDS),
        executeSqlFile: async sqlPath => {
          executedSql += (executedSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
        },
        log: () => {},
      }),
    ).rejects.toThrow(/markets:defi/);

    sqlite.exec(executedSql);
    const defiRow = sqlite
      .query("SELECT body, etag, fetched_at, ok, error FROM snapshots WHERE key = 'markets:defi'")
      .get() as { body: string; etag: string; fetched_at: number; ok: number; error: string | null };
    expect(defiRow.body).toBe('{}');
    expect(defiRow.etag).toBe('"empty"');
    expect(defiRow.fetched_at).toBe(0);
    expect(defiRow.ok).toBe(0);
    expect(defiRow.error).toMatch(/0 rows|empty/i);
  });

  test('dry-run prints plan without executing D1 write and still fails when both sections fail', async () => {
    let executed = false;
    const logs: string[] = [];

    await expect(
      runHeavyIngest({
        nowMs: 1_800_000_000_000,
        dryRun: true,
        fetchJson: async () => {
          throw new Error('network down');
        },
        executeSqlFile: async () => {
          executed = true;
        },
        log: msg => logs.push(msg),
      }),
    ).rejects.toThrow(/markets:defi.*markets:yields/);

    expect(executed).toBe(false);
    expect(logs.some(l => /dry-run/i.test(l))).toBe(true);
  });

  test('cleans up the temporary directory without retrying ambiguous D1 execution failures', async () => {
    let capturedDir = '';
    let attempts = 0;
    await expect(
      runHeavyIngest({
        nowMs: 1_800_000_000_000,
        dryRun: false,
        fetchJson: async url => (url.includes('protocols') ? SAMPLE_PROTOCOLS : SAMPLE_YIELDS),
        executeSqlFile: async sqlPath => {
          capturedDir = dirname(sqlPath);
          attempts++;
          throw new Error('D1 execution failed (exit 1)');
        },
        log: () => {},
      }),
    ).rejects.toThrow('D1 execution failed (exit 1)');

    expect(attempts).toBe(2); // One attempt per required batch.

    expect(capturedDir).toContain('web3-radar-heavy-');
    expect(existsSync(capturedDir)).toBe(false);
  });

  test('extracts tokenless airdrops:defillama and ingests optional sheets non-fatally', async () => {
    const protocolsWithTokenless = [
      ...SAMPLE_PROTOCOLS,
      {
        name: 'TokenlessProto',
        symbol: '-',
        category: 'Dexes',
        tvl: 45_000_000,
        change_1d: 1.2,
        change_7d: 8.4,
        chains: ['Arbitrum'],
        url: 'https://tokenlessproto.xyz',
      },
    ];

    let executedSql = '';
    const res = await runHeavyIngest({
      nowMs: 1_800_000_000_000,
      dryRun: false,
      fetchJson: async url => (url.includes('protocols') ? protocolsWithTokenless : SAMPLE_YIELDS),
      fetchAsso7878: async (_url, ts) => ({
        cards: [
          {
            r: 1,
            n: 'AssoProto',
            t: null,
            g: 'A',
            b: ['live'],
            f: '$5M',
            tk: '1/1',
            h: 10,
            u: 'today',
            fit: ['zero'],
            best: { n: 'Quest', ty: 'quest', c: 'Free', m: '5m' },
            sc: 75,
            sub: [7, 7, null],
            url: 'https://assoproto.xyz',
            source: 'ASSO7878',
          },
        ],
        tge: [],
        counts: { active: 1, preToken: 1 },
        fetchedAt: ts,
      }),
      fetchArndxt: async () => {
        throw new Error('sheet 503');
      },
      executeSqlFile: async sqlPath => {
        executedSql += (executedSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
      },
      log: () => {},
    });

    expect(res.okKeys).toEqual(['markets:defi', 'airdrops:defillama', 'markets:yields', 'airdrops:asso7878']);
    expect(res.failedKeys).toEqual([]);

    const { sqlite } = createTestD1();
    sqlite.exec(executedSql);
    const keys = (sqlite.query('SELECT key FROM snapshots WHERE ok = 1 ORDER BY key').all() as { key: string }[]).map(
      r => r.key,
    );
    expect(keys).toEqual(['airdrops:asso7878', 'airdrops:defillama', 'markets:defi', 'markets:yields']);
  });

  test('older failed run cannot overwrite newer success telemetry while newer failure still marks older snapshot failed', async () => {
    const { sqlite } = createTestD1();
    sqlite.exec(
      `INSERT INTO snapshots (key, body, etag, fetched_at, ok, error)
       VALUES ('markets:yields', '{"id":"yields","rows":[{"id":"fresh"}]}', '"fresh-etag"', 1900000000000, 1, NULL);`,
    );

    // 1. Delayed older failure (nowMs = 1.8e12 < stored fetched_at = 1.9e12) must not clobber ok=1/error=NULL.
    let olderSql = '';
    await expect(
      runHeavyIngest({
        nowMs: 1_800_000_000_000,
        dryRun: false,
        fetchJson: async url => {
          if (url.includes('protocols')) return SAMPLE_PROTOCOLS;
          throw new Error('stale 503 failure');
        },
        executeSqlFile: async sqlPath => {
          olderSql += (olderSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
        },
        log: () => {},
      }),
    ).rejects.toThrow(/markets:yields/);

    sqlite.exec(olderSql);
    const afterOlderFail = sqlite
      .query("SELECT body, etag, fetched_at, ok, error FROM snapshots WHERE key = 'markets:yields'")
      .get() as { body: string; etag: string; fetched_at: number; ok: number; error: string | null };
    expect(afterOlderFail).toEqual({
      body: '{"id":"yields","rows":[{"id":"fresh"}]}',
      etag: '"fresh-etag"',
      fetched_at: 1_900_000_000_000,
      ok: 1,
      error: null,
    });

    // 2. Newer failure (nowMs = 2.0e12 >= stored fetched_at = 1.9e12) still updates ok=0 and error, preserving body/etag/fetched_at.
    let newerSql = '';
    await expect(
      runHeavyIngest({
        nowMs: 2_000_000_000_000,
        dryRun: false,
        fetchJson: async url => {
          if (url.includes('protocols')) return SAMPLE_PROTOCOLS;
          throw new Error('current 502 failure');
        },
        executeSqlFile: async sqlPath => {
          newerSql += (newerSql ? '\n' : '') + (await readFile(sqlPath, 'utf8'));
        },
        log: () => {},
      }),
    ).rejects.toThrow(/markets:yields/);

    sqlite.exec(newerSql);
    const afterNewerFail = sqlite
      .query("SELECT body, etag, fetched_at, ok, error FROM snapshots WHERE key = 'markets:yields'")
      .get() as { body: string; etag: string; fetched_at: number; ok: number; error: string | null };
    expect(afterNewerFail).toEqual({
      body: '{"id":"yields","rows":[{"id":"fresh"}]}',
      etag: '"fresh-etag"',
      fetched_at: 1_900_000_000_000,
      ok: 0,
      error: 'current 502 failure',
    });
  });
});

test('measures UTF-8 per complete SQL statement before execution, never logs payload', async () => {
  const logs: string[] = [];
  const hidden = 'SECRET_MARKER_☕';
  let beforeExecute: string[] = [];
  const result = await runHeavyIngest({
    nowMs: 1800000000000, dryRun: false,
    fetchJson: async url => url.includes('protocols') ? [{ ...SAMPLE_PROTOCOLS[0], name: hidden }] : SAMPLE_YIELDS,
    executeSqlFile: async () => { beforeExecute = logs.slice(); },
    log: s => logs.push(s),
  });
  expect(result.statements.some(s => Buffer.byteLength(s) > s.length)).toBe(true);
  expect(beforeExecute.filter(line => line.startsWith('D1 statement '))).toEqual(
    result.statements.map((s,i) => 'D1 statement ' + (i+1) + ': ' + Buffer.byteLength(s) + ' UTF-8 bytes'),
  );
  expect(logs.join(' ')).not.toContain(hidden);
});

test('splits oversized AirdropFeed (>95KB SQL) into chunked statements and isolates optional sheet write failures', async () => {
  const bigCards = Array.from({ length: 240 }, (_, idx) => ({
    r: idx + 1,
    n: `Project-${idx}`,
    id: `asso7878:project-${idx}`,
    t: null,
    g: 'B' as const,
    b: ['live'] as const,
    f: '$10M',
    tk: '2/2',
    h: 25,
    u: 'today',
    fit: ['zero'] as const,
    best: { n: `Complete Quest & Bridge Step ${idx}`, ty: 'quest' as const, c: 'Free', m: '10m' },
    sc: 70,
    sub: [7, 7, null] as [number, number, null],
    url: `https://project-${idx}.example.com/quest?ref=alpha`,
    source: 'ASSO7878',
    description: `Detailed campaign instructions for project '${idx}' with 'quotes' and long metadata padding ${'x'.repeat(240)}`,
  }));

  const executedFiles: { file: string; sql: string }[] = [];
  const res = await runHeavyIngest({
    nowMs: 1_800_000_000_000,
    dryRun: false,
    fetchJson: async url => (url.includes('protocols') ? SAMPLE_PROTOCOLS : SAMPLE_YIELDS),
    fetchAsso7878: async (_url, ts) => ({
      cards: bigCards as unknown as import('../shared/types').Card[],
      tge: [{ n: 'TGEProject', t: 'TGE', d: '2026-12-20', s: 'Upcoming', url: 'https://tge.example.com', source: 'ASSO7878' }],
      counts: { active: bigCards.length, preToken: bigCards.length },
      fetchedAt: ts,
    }),
    fetchArndxt: async (_url, ts) => ({
      cards: bigCards.slice(0, 5) as unknown as import('../shared/types').Card[],
      tge: [],
      counts: { active: 5, preToken: 5 },
      fetchedAt: ts,
    }),
    executeSqlFile: async sqlPath => {
      const sql = await readFile(sqlPath, 'utf8');
      if (sql.includes("'airdrops:arndxt'")) {
        throw new Error('simulated optional sheet failure');
      }
      executedFiles.push({ file: sqlPath, sql });
    },
    log: () => {},
  });

  // Every emitted SQL statement stays strictly below D1's 100 KB limit.
  for (const stmt of res.statements) {
    expect(Buffer.byteLength(stmt, 'utf8')).toBeLessThanOrEqual(95_000);
  }
  expect(res.okKeys).toEqual(['markets:defi', 'markets:yields', 'airdrops:asso7878']);
  expect(res.failedKeys).toEqual([]);

  const { sqlite, db } = createTestD1();
  for (const f of executedFiles) sqlite.exec(f.sql);
  const { readChunkedAirdropFeed } = await import('../worker/src/lib/snapshotChunks');
  const loaded = await readChunkedAirdropFeed(db, 'airdrops:asso7878', 6 * 3_600_000, 1_800_000_000_000, { requireOk: true });
  expect(loaded).not.toBeNull();
  expect(loaded!.feed.cards.length).toBe(240);
  expect(loaded!.feed.cards[0].n).toBe('Project-0');
  expect(loaded!.feed.cards[239].n).toBe('Project-239');
  expect(loaded!.feed.tge.length).toBe(1);

  // Shrinking back to a single-row unchunked feed cleans up stale :chunk:* rows.
  const shrinkSql: string[] = [];
  await runHeavyIngest({
    nowMs: 1_800_000_060_000,
    dryRun: false,
    fetchJson: async url => (url.includes('protocols') ? SAMPLE_PROTOCOLS : SAMPLE_YIELDS),
    fetchAsso7878: async (_url, ts) => ({
      cards: bigCards.slice(0, 2) as unknown as import('../shared/types').Card[],
      tge: [],
      counts: { active: 2, preToken: 2 },
      fetchedAt: ts,
    }),
    fetchArndxt: async () => {
      throw new Error('skip');
    },
    executeSqlFile: async sqlPath => {
      shrinkSql.push(await readFile(sqlPath, 'utf8'));
    },
    log: () => {},
  });
  for (const sql of shrinkSql) sqlite.exec(sql);
  const remainingChunks = sqlite
    .query("SELECT key FROM snapshots WHERE key LIKE 'airdrops:asso7878:chunk:%'")
    .all() as { key: string }[];
  expect(remainingChunks).toEqual([]);
});

test('skips optional feeds whose manifest exceeds D1 statement limit without aborting required snapshots', async () => {
  const giantTge = Array.from({ length: 1200 }, (_, i) => ({
    n: `GiantTgeProject-${i}`,
    t: 'TGE',
    d: '2026-12-30',
    s: 'Upcoming',
    url: `https://giant-${i}.example.com/${'x'.repeat(80)}`,
    source: 'ASSO7878',
  }));
  const executedSqls: string[] = [];
  const logs: string[] = [];
  const res = await runHeavyIngest({
    nowMs: 1_800_000_000_000,
    dryRun: false,
    fetchJson: async url => (url.includes('protocols') ? SAMPLE_PROTOCOLS : SAMPLE_YIELDS),
    fetchAsso7878: async (_url, ts) => ({
      cards: [],
      tge: giantTge as unknown as import('../shared/types').AirdropFeed['tge'],
      counts: { active: 0, preToken: 0 },
      fetchedAt: ts,
    }),
    fetchArndxt: async () => {
      throw new Error('skip');
    },
    executeSqlFile: async sqlPath => {
      executedSqls.push(await readFile(sqlPath, 'utf8'));
    },
    log: msg => logs.push(msg),
  });

  expect(res.okKeys).toEqual(['markets:defi', 'markets:yields']);
  expect(res.failedKeys).toEqual([]);
  expect(executedSqls.length).toBe(3);
  expect(logs.some(l => l.includes('ok=2, errorTelemetry=1'))).toBe(true);

  const { sqlite } = createTestD1();
  for (const sql of executedSqls) sqlite.exec(sql);
  const rows = sqlite
    .query('SELECT key, ok, error FROM snapshots ORDER BY key')
    .all() as { key: string; ok: number; error: string | null }[];
  expect(rows.map(r => ({ key: r.key, ok: r.ok }))).toEqual([
    { key: 'airdrops:asso7878', ok: 0 },
    { key: 'markets:defi', ok: 1 },
    { key: 'markets:yields', ok: 1 },
  ]);
  expect(rows[0].error).toMatch(/exceeds D1 statement limit/);
});

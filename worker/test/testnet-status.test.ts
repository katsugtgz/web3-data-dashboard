import { describe, expect, test } from 'bun:test';
import { ICEROOT_TESTNET_API_URL, ICEROOT_TESTNET_GENESIS_HASH } from '../../shared/iceRoot';
import { parseTestnetStatus, type TestnetStatus } from '../../shared/testnetStatus';
import { DAILY_SAMPLE_MS, parseZenithExplorer, parseZenithTestnetSnapshot, zenithSampleState } from '../../shared/zenith';
import worker from '../src/index';
import { sampleTestnetsIfDue } from '../src/sources/testnetStatus';
import { fetchZenithTestnet, ZENITH_BLOCKS_URL, ZENITH_CHAIN_URL } from '../src/sources/zenith';
import { createTestD1 } from './helpers';

const T0 = Date.UTC(2026, 11, 23, 12);
const hash = '0x' + 'f'.repeat(64);
const identity = { jsonrpc: '2.0', id: 1, result: '0xe4a26' };
const tip = { id: 21799, blockNumber: '21796', timestamp: new Date(T0 - 1_000).toISOString(), blockHash: hash };
const wireIce = (timestamp: number) => ({
  genesis_block_identifier: { index: 1, hash: ICEROOT_TESTNET_GENESIS_HASH },
  current_block_identifier: { index: 140, hash: 'a'.repeat(64) },
  current_block_timestamp: timestamp,
  sync_status: { current_index: 140, synced: true },
  metadata: { chain_id: 17668, protocol_version: 3, release: 'v0.2.2-testnet.1', finalized_height: 120 },
});
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const request = (db: D1Database, init?: RequestInit) => worker.fetch(new Request('https://radar.test/meta/testnet-status.json', init), { DB: db }, ctx);
const json = (res: Response) => res.json() as Promise<TestnetStatus>;

describe('Zenith official Canton TestNet', () => {
  test('samples chain and latest block, never the explorer row ID, preserving both timestamps', async () => {
    const seen: string[] = [];
    const get = (async (url: string, opts: RequestInit) => {
      seen.push(url);
      expect(opts.signal).toBeInstanceOf(AbortSignal);
      expect(opts.redirect).toBe('manual');
      expect(opts.method ?? 'GET').toBe('GET');
      expect(opts.headers).toEqual({ Accept: 'application/json' });
      return Response.json(url === ZENITH_CHAIN_URL ? identity : { data: [tip] });
    }) as unknown as typeof fetch;
    const parsed = await fetchZenithTestnet(T0, get);
    expect(seen.sort()).toEqual([ZENITH_CHAIN_URL, ZENITH_BLOCKS_URL].sort());
    expect(parsed).toEqual({ chainId: 936486, blockNumber: 21796, blockHash: hash, blockTimestamp: T0-1000, fetchedAt: T0 });
    expect(parsed).not.toHaveProperty('finalizedHeight');
  });
  test('never follows or accepts a Zenith explorer redirect, including a valid-looking JSON body', async () => {
    for (const status of [301, 302, 307, 308]) {
      const seen: string[] = [];
      const get = (async (url: string, opts: RequestInit) => {
        expect(opts.redirect).toBe('manual');
        seen.push(url);
        return url === ZENITH_CHAIN_URL ? Response.json(identity) :
          Response.json({data:[tip]}, {status,headers:{Location:'https://redirect.invalid/'}});
      }) as unknown as typeof fetch;
      await expect(fetchZenithTestnet(T0,get)).rejects.toThrow('HTTP '+status);
      expect(seen.sort()).toEqual([ZENITH_CHAIN_URL,ZENITH_BLOCKS_URL].sort());
    }
  });
  test('rejects old/wrong chain, missing identity, corrupt dates, overflowing numbers and error envelopes', () => {
    for (const bad of [null, {}, {...identity, result: '0xe4a25'}, {...identity, result: 936486}, {...identity, result: '0xe4a26z'}, {...identity, error:{}}]) {
      expect(parseZenithExplorer(bad, { data: [tip] }, T0)).toBeNull();
    }
    for (const val of [1.5, -1, '9007199254740993', '1e3', '0x42', '']) {
      expect(parseZenithExplorer(identity, {data:[{...tip, blockNumber:val}]}, T0)).toBeNull();
    }
    for (const val of [T0/1000, T0, '2026-12-20T00:00:00Z', '2026-12-32T00:00:00Z', '2026-12-25T00:00:00Z']) {
      expect(parseZenithExplorer(identity, {data:[{...tip, timestamp:val}]}, T0)).toBeNull();
    }
    for (const bad of [{}, {data:[]}, {data:[{...tip,blockHash:'invalid'}]}, {success:false,data:[tip]}, {error:'rate limited',data:[tip]}]) {
      expect(parseZenithExplorer(identity, bad, T0)).toBeNull();
    }
    expect(parseZenithExplorer(identity, {data:[{...tip,timestamp:new Date(T0).toISOString().replace('.000','')}]}, T0)?.blockTimestamp).toBe(T0);
    const valid = parseZenithExplorer(identity, {data:[tip]}, T0)!;
    expect(parseZenithTestnetSnapshot({...valid,fetchedAt:T0/1000}, T0)).toBeNull();
    expect(parseZenithTestnetSnapshot({...valid,blockTimestamp:T0/1000}, T0)).toBeNull();
    expect(parseZenithTestnetSnapshot({...valid,fetchedAt:T0+5*60_000}, T0)).toBeNull();
  });
  test('marks stale, lagging and failed observations without claiming network liveness', () => {
    const value = parseZenithExplorer(identity, {data:[tip]}, T0)!;
    expect(zenithSampleState(value,false,T0+2*3_600_000)).toBe('Daily sample');
    expect(zenithSampleState(value,false,T0+26*3_600_000)).toMatch(/Stale/);
    expect(zenithSampleState({...value,blockTimestamp:T0-3_600_001},false,T0)).toMatch(/lagged/);
    expect(zenithSampleState(value,true,T0)).toMatch(/Last good.*failed/);
    expect(zenithSampleState(null,true,T0)).toBe('Sample unavailable');
  });
});

describe('daily two-testnet cache and public worker route', () => {
  test('read-only cold/warm GET, dual-worker lease, separate clocks, conditional GET, partial failure, health isolation', async () => {
    const {db, queries} = createTestD1();
    const cold = await json(await request(db));
    expect(cold.zenith).toEqual({snapshot:null, refreshFailed:false, lastAttemptAt:null});
    expect(cold.iceroot).toEqual({snapshot:null, refreshFailed:false, lastAttemptAt:null});
    expect(queries).toHaveLength(1); // no gate claim/write/fill triggered
    let sampledAt = T0;
    let failed = false;
    let calls = 0;
    const fetchImpl = (async (url: string) => {
      calls++;
      if (url === ICEROOT_TESTNET_API_URL) return Response.json(wireIce(sampledAt));
      if (url === ZENITH_CHAIN_URL) return Response.json(identity);
      if (url === ZENITH_BLOCKS_URL) return failed ? new Response(null,{status:429}) : Response.json({data:[tip]});
      throw Error('unexpected fetch');
    }) as unknown as typeof fetch;
    const due = (tick: number) => sampleTestnetsIfDue(db,tick,fetchImpl,()=>sampledAt);
    const gateTime = T0 - 15*60_000;
    const first = await Promise.all([due(gateTime), due(gateTime)]);
    expect(first.sort()).toEqual([false,true]);
    expect(calls).toBe(3);
    const response = await request(db);
    const firstStatus = await json(response);
    expect(firstStatus.zenith.snapshot?.fetchedAt).toBe(T0);
    expect(firstStatus.zenith.snapshot?.blockNumber).toBe(21796);
    expect(firstStatus.iceroot.snapshot?.finalizedHeight).toBe(120);
    expect(firstStatus.zenith.lastAttemptAt).toBe(T0);
    expect(parseTestnetStatus(firstStatus)).toEqual(firstStatus);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toContain('s-maxage=120');
    expect(await (await request(db,{method:'HEAD'})).text()).toBe('');
    expect((await request(db,{headers:{'If-None-Match':response.headers.get('etag')!}})).status).toBe(304);
    expect(await due(gateTime+DAILY_SAMPLE_MS-1)).toBe(false);
    expect(calls).toBe(3);
    sampledAt += DAILY_SAMPLE_MS;
    failed = true;
    expect(await due(gateTime+DAILY_SAMPLE_MS)).toBe(true);
    const stale = await json(await request(db));
    expect(stale.zenith.snapshot).toEqual(firstStatus.zenith.snapshot);
    expect(stale.zenith.refreshFailed).toBe(true);
    expect(stale.zenith.lastAttemptAt).toBe(T0+DAILY_SAMPLE_MS);
    expect(stale.iceroot.refreshFailed).toBe(false);
    expect(stale.iceroot.snapshot?.fetchedAt).toBe(T0+DAILY_SAMPLE_MS);
    expect(await due(gateTime+DAILY_SAMPLE_MS+300_000)).toBe(false);
    expect(calls).toBe(6);
    expect(JSON.stringify(await (await worker.fetch(new Request('https://radar.test/health'),{DB:db},ctx)).json())).not.toMatch(/zenith|iceroot/);
  });
  test('corrupt D1 JSON and malformed frontend lane do not erase the other lane', async () => {
    const {db,sqlite} = createTestD1();
    sqlite.exec(`INSERT INTO snapshots (key,body,etag,fetched_at,ok,last_attempt_at) VALUES ('meta:zenith:canton-testnet','{bad','bad',${T0},1,${T0})`);
    const body = await json(await request(db));
    expect(body.zenith).toEqual({snapshot:null, refreshFailed:true, lastAttemptAt:T0});
    expect(body.iceroot).toEqual({snapshot:null, refreshFailed:false, lastAttemptAt:null});
    expect(parseTestnetStatus({zenith: {refreshFailed:false, snapshot:{chainId:936485}},iceroot:body.iceroot}).zenith)
      .toEqual({snapshot:null, refreshFailed:true, lastAttemptAt:null});
  });
  test('storage read outage degrades to 503 without caching a fabricated status', async () => {
    const {db,sqlite} = createTestD1();
    sqlite.exec('DROP TABLE snapshots');
    const res = await request(db);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  test('retired failed gate permits exactly one recovery attempt; v2 stays daily on failure', async () => {
    const {db,sqlite} = createTestD1();
    const oldAttempt = T0-300_000;
    await db.prepare('INSERT INTO cron_state (key,last_run_at) VALUES (?1,?2)').bind('meta_testnets',oldAttempt).run();
    let calls = 0;
    const badFetch = (async () => {calls++;return new Response(null,{status:429});}) as unknown as typeof fetch;
    const recover = (tick: number) => sampleTestnetsIfDue(db,tick,badFetch,()=>tick);
    expect((await Promise.all([recover(T0),recover(T0)])).sort()).toEqual([false,true]);
    expect(calls).toBe(3);
    expect(sqlite.query('SELECT key,last_run_at FROM cron_state ORDER BY key').all()).toEqual([
      {key:'meta_testnets',last_run_at:oldAttempt},
      {key:'meta_testnets_v2',last_run_at:T0},
    ]);
    expect(await recover(T0+DAILY_SAMPLE_MS-1)).toBe(false);
    expect(calls).toBe(3);
    expect(await recover(T0+DAILY_SAMPLE_MS)).toBe(true);
    expect(calls).toBe(6);
  });
  test('snapshot persistence failure is isolated and does not turn into five-minute source retries', async () => {
    const {db,sqlite} = createTestD1();
    sqlite.exec("CREATE TRIGGER fail_meta BEFORE INSERT ON snapshots WHEN NEW.key LIKE 'meta:%' BEGIN SELECT RAISE(FAIL, 'simulated storage failure'); END");
    let calls = 0;
    const badFetch = (async()=>{calls++;return new Response(null,{status:503});}) as unknown as typeof fetch;
    expect(await sampleTestnetsIfDue(db,T0,badFetch,()=>T0)).toBe(true);
    expect(await sampleTestnetsIfDue(db,T0+300_000,badFetch,()=>T0+300_000)).toBe(false);
    expect(calls).toBe(3);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  ETHBEAT_BASE_FALLBACK,
  ETHBEAT_BASE_SNAPSHOT_KEY,
  type EthbeatProjectSnapshot,
} from '../../shared/ethbeat';
import worker from '../src/index';
import { upsertSnapshot } from '../src/lib/db';
import { fetchEthbeatBase } from '../src/sources/ethbeat';
import { createTestD1 } from './helpers';

const EXEC_CTX = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

describe('ETHBEAT Base Worker pilot endpoint and daily cache', () => {
  test('fetchEthbeatBase parses keyless JSON response without API key', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          id: 'base',
          name: 'Base Chain',
          layer: 'layer2',
          type: 'Optimistic Rollup',
          hostChain: 'Ethereum',
          stage: 'Stage 1',
          isUnderReview: false,
          tvs: {
            timestamp: 1_797_850_800,
            breakdown: { total: 12_500_000_000 },
            change7d: 0.03,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as unknown as typeof fetch;

    const snap = await fetchEthbeatBase('https://api.ethbeat.org/v1/project/base', 1_797_854_400_000, fakeFetch);
    expect(snap.stage).toBe('Stage 1');
    expect(snap.isUnderReview).toBe(false);
    expect(snap.tvsUsd).toBe(12_500_000_000);
    expect(snap.dataTimestamp).toBe(1_797_850_800_000);
  });

  test('/meta/ethbeat-base.json serves daily-cached D1 snapshot and falls back cleanly when empty', async () => {
    const { db } = createTestD1();

    const fallbackRes = await worker.fetch(
      new Request('https://radar.test/meta/ethbeat-base.json'),
      { DB: db },
      EXEC_CTX,
    );
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers.get('Cache-Control')).toBe('public, max-age=3600, s-maxage=86400');
    const fallbackBody = (await fallbackRes.json()) as EthbeatProjectSnapshot;
    expect(fallbackBody.id).toBe('base');
    expect(fallbackBody.stage).toBe(ETHBEAT_BASE_FALLBACK.stage);

    const cached: EthbeatProjectSnapshot = {
      ...ETHBEAT_BASE_FALLBACK,
      stage: 'Stage 2',
      isUnderReview: true,
      tvsUsd: 15_000_000_000,
      dataTimestamp: 1_797_937_200_000,
    };
    await upsertSnapshot(db, ETHBEAT_BASE_SNAPSHOT_KEY, cached, 1_797_937_200_000);

    const cachedRes = await worker.fetch(
      new Request('https://radar.test/meta/ethbeat-base.json'),
      { DB: db },
      EXEC_CTX,
    );
    expect(cachedRes.status).toBe(200);
    const cachedBody = (await cachedRes.json()) as EthbeatProjectSnapshot;
    expect(cachedBody.stage).toBe('Stage 2');
    expect(cachedBody.isUnderReview).toBe(true);
    expect(cachedBody.tvsUsd).toBe(15_000_000_000);
  });
});

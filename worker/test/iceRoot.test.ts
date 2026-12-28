import { describe, expect, test } from 'bun:test';
import {
  ICEROOT_TESTNET_API_URL,
  ICEROOT_TESTNET_GENESIS_HASH,
  describeIceRootSample,
  parseIceRootNetworkStatus,
  parseIceRootTestnetSnapshot,
} from '../../shared/iceRoot';
import { fetchIceRootTestnet } from '../src/sources/iceRoot';

const NOW = 1_798_437_720_000;
// Representative projection of the read-only node response verified 2026-12-28.
function wire() {
  return {
    current_block_identifier: {
      index: 176_520,
      hash: '0b2ae1bcb14e906cb03e84f247ac8fbcaabb66efb7616bf8acaa9169dcd71674',
    },
    current_block_timestamp: 1_798_437_704_000,
    genesis_block_identifier: { index: 1, hash: ICEROOT_TESTNET_GENESIS_HASH as string },
    sync_status: { current_index: 176_520, target_index: 176_509, stage: 'idle', synced: true },
    metadata: {
      chain_id: 17_668, protocol_version: 3, release: 'v0.2.2-testnet.1',
      finalized_height: 176_442,
    },
  };
}

describe('IceRoot Node API status pilot', () => {
  test('makes one anonymous read-only POST to the documented route', async () => {
    const calls: Array<{ input: unknown; init?: RequestInit }> = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      calls.push({ input, init });
      return Response.json(wire());
    }) as typeof fetch;
    const snapshot = await fetchIceRootTestnet(NOW, fetchImpl);

    expect(calls).toHaveLength(1);
    const { input, init } = calls[0]!;
    expect(input).toBe(ICEROOT_TESTNET_API_URL);
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init?.body))).toEqual({
      network_identifier: { blockchain: 'iceroot', network: 'testnet' },
    });
    expect(snapshot).toMatchObject({
      genesisHeight: 1, genesisHash: ICEROOT_TESTNET_GENESIS_HASH,
      chainId: 17_668, protocolVersion: 3, release: 'v0.2.2-testnet.1',
      tipHeight: 176_520, finalizedHeight: 176_442,
      blockTimestamp: 1_798_437_704_000, fetchedAt: NOW, nodeSynced: true,
    });
    expect(snapshot.tipHash).not.toBe(snapshot.genesisHash);
    expect(snapshot).not.toHaveProperty('cursor');
    expect(snapshot).not.toHaveProperty('targetIndex');
  });

  test('an HTTP error is not retried or turned into a green sample', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response('', { status: 429 });
    }) as unknown as typeof fetch;
    await expect(fetchIceRootTestnet(NOW, fetchImpl)).rejects.toThrow('HTTP 429');
    expect(calls).toBe(1);
  });

  test('never follows or accepts an IceRoot Node API redirect', async () => {
    for (const status of [301,302,307,308]) {
      let calls = 0;
      const fetchImpl = (async (url: string, init: RequestInit) => {
        calls++;
        expect(url).toBe(ICEROOT_TESTNET_API_URL);
        expect(init.redirect).toBe('manual');
        return Response.json(wire(), {status,headers:{Location:'https://redirect.invalid/'}});
      }) as unknown as typeof fetch;
      await expect(fetchIceRootTestnet(NOW,fetchImpl)).rejects.toThrow('HTTP '+status);
      expect(calls).toBe(1);
    }
  });

  test('wrong chain or same chain with different genesis are rejected', () => {
    const wrongChain = wire();
    wrongChain.metadata.chain_id = 17_667;
    const wrongGenesis = wire();
    wrongGenesis.genesis_block_identifier.hash = 'e'.repeat(64);
    expect(parseIceRootNetworkStatus(wrongChain, NOW)).toBeNull();
    expect(parseIceRootNetworkStatus(wrongGenesis, NOW)).toBeNull();
  });

  test('rejects inconsistent blocks, nonintegers, out-of-range values, seconds, and future times', () => {
    const invalidCases: Array<(raw: ReturnType<typeof wire>) => void> = [
      raw => { raw.metadata.finalized_height = raw.current_block_identifier.index + 1; },
      raw => { raw.metadata.finalized_height = 0; },
      raw => { raw.metadata.finalized_height = 5.25; },
      raw => { raw.current_block_identifier.index = Number.MAX_SAFE_INTEGER + 1; },
      raw => { raw.current_block_identifier.hash = ICEROOT_TESTNET_GENESIS_HASH; },
      raw => { raw.current_block_identifier.hash = 'not-a-block-hash'; },
      raw => { raw.sync_status.current_index = 1; },
      raw => { raw.current_block_timestamp /= 1_000; },
      raw => { raw.current_block_timestamp = NOW + 6 * 60_000; },
      raw => { raw.metadata.protocol_version = 0; },
      raw => { raw.metadata.release = 'raw UI markup'; },
    ];
    for (const change of invalidCases) {
      const raw = wire();
      change(raw);
      expect(parseIceRootNetworkStatus(raw, NOW)).toBeNull();
    }
  });

  test('malformed node and cached records cannot leak other properties into public JSON', () => {
    expect(parseIceRootNetworkStatus(null, NOW)).toBeNull();
    expect(parseIceRootNetworkStatus({ metadata: {} }, NOW)).toBeNull();
    const normal = parseIceRootNetworkStatus(wire(), NOW)!;
    expect(parseIceRootTestnetSnapshot({ ...normal, unexpected: 'not served' })).toEqual(normal);
    expect(parseIceRootTestnetSnapshot({ ...normal, nodeSynced: null })).toBeNull();
    expect(parseIceRootTestnetSnapshot({ ...normal, fetchedAt: 0 })).toBeNull();
  });

  test('differentiates stale/failed/unsynced samples and old source blocks', () => {
    const normal = parseIceRootNetworkStatus(wire(), NOW)!;
    expect(describeIceRootSample(normal, false, NOW)).toBe('Daily sample');
    expect(describeIceRootSample(normal, true, NOW)).toBe('Refresh failed; last valid sample');
    expect(describeIceRootSample(normal, false, NOW + 27 * 3_600_000)).toBe('Stale sample');
    expect(describeIceRootSample(normal, false, NOW - 6 * 60_000)).toMatch(/ahead/);
    expect(describeIceRootSample({ ...normal, nodeSynced: false }, false, NOW)).toMatch(/not synced/);
    expect(describeIceRootSample({ ...normal, blockTimestamp: NOW - 2 * 3_600_000 }, false, NOW)).toMatch(/Tip was old/);
  });
});

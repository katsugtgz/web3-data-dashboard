import { describe, expect, test } from 'bun:test';
import {
  ETHBEAT_BASE_FALLBACK,
  formatEthbeatTimestamp,
  formatEthbeatTvs,
  parseEthbeatProjectPayload,
} from './ethbeat';
import { isPublicSnapshot } from './publicMarkets';

describe('ETHBEAT Base pilot schema and formatting', () => {
  test('parses valid ETHBEAT /v1/project/base JSON and normalizes unix seconds to ms', () => {
    const parsed = parseEthbeatProjectPayload(
      {
        id: 'base',
        name: 'Base Chain',
        layer: 'layer2',
        type: 'Optimistic Rollup',
        hostChain: 'Ethereum',
        stage: 'Stage 1',
        isUnderReview: false,
        tvs: {
          timestamp: 1_797_850_800,
          breakdown: { total: 12_721_946_331.2 },
          change7d: 0.04516,
        },
      },
      1_797_854_400_000,
    );

    expect(parsed).toMatchObject({
      id: 'base',
      name: 'Base Chain',
      layer: 'layer2',
      type: 'Optimistic Rollup',
      hostChain: 'Ethereum',
      stage: 'Stage 1',
      isUnderReview: false,
      tvsUsd: 12_721_946_331.2,
      tvsChange7d: 0.04516,
      dataTimestamp: 1_797_850_800_000,
      fetchedAt: 1_797_854_400_000,
    });
  });

  test('rejects malformed payloads missing stage, review status, or timestamp', () => {
    expect(parseEthbeatProjectPayload(null, 1000)).toBeNull();
    expect(parseEthbeatProjectPayload({ id: 'base', name: 'Base', isUnderReview: false }, 1000)).toBeNull();
    expect(parseEthbeatProjectPayload({ id: 'base', name: 'Base', stage: 'Stage 1' }, 1000)).toBeNull();
    expect(
      parseEthbeatProjectPayload({ id: 'base', name: 'Base', stage: 'Stage 1', isUnderReview: false }, 1000),
    ).toBeNull();
  });

  test('formats TVS and UTC data timestamps cleanly and keeps meta:* snapshots out of core /health', () => {
    expect(formatEthbeatTvs(12_721_946_331.2)).toBe('$12.72B');
    expect(formatEthbeatTvs(450_000_000)).toBe('$450.00M');
    expect(formatEthbeatTvs(null)).toBe('N/A');
    expect(formatEthbeatTimestamp(ETHBEAT_BASE_FALLBACK.dataTimestamp)).toBe('2026-12-21 11:00 UTC');
    expect(isPublicSnapshot('meta:ethbeat:base')).toBe(false);
  });
});

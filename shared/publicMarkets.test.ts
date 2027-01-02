import { describe, expect, test } from 'bun:test';
import { filterPublicMarkets, isPublicSnapshot } from './publicMarkets';
import type { MarketSection, MarketsResponse } from './types';

const crypto: MarketSection = {
  id: 'crypto', title: 'Crypto', blurb: '', cols: ['Project'], rows: [{ cells: ['Bitcoin'] }],
  source: 'CoinGecko', sourceUrl: 'https://www.coingecko.com/', stale: false, fetchedAt: 17,
};

describe('public market content policy', () => {
  test('filters the retired section, gambling destinations/rows and sectors from legacy payloads', () => {
    const old: MarketsResponse = {
      generatedAt: 17,
      sections: [
        { ...crypto, id: 'predictions', source: 'Polymarket', sourceUrl: 'https://polymarket.com/' },
        { ...crypto, rows: [...crypto.rows,
          { cells: ['Event platform'], href: 'https://competition.delphi.fyi/' },
          { cells: ['Online casino for crypto users'] },
          { cells: ['Prediction arena', 'https://coinbase.com/predictions'] },
        ] },
      ],
      sectors: [{ name: 'Prediction Markets', change24h: '0%', marketCap: '$0' }],
    };
    expect(filterPublicMarkets(old)).toEqual({ generatedAt: 17, sections: [crypto], sectors: [] });
    expect(old.sections[1].rows.length).toBe(4);
  });

  test('filters non-ASCII gambling labels without discarding non-gambling CJK or numeric values', () => {
    const casino = String.fromCharCode(0x8d4c, 0x573a);
    const chain = String.fromCharCode(0x4ee5, 0x592a, 0x574a);
    const safeRow = { cells: [chain, '82.5%', '$12.8M', '0'] };
    const payload = { generatedAt: 17, sections: [{ ...crypto, rows: [safeRow, { cells: [casino] }] }] };
    expect(filterPublicMarkets(payload).sections[0].rows).toEqual([safeRow]);
  });

  test('filters the verified off-topic remote-job directory from legacy Github rows', () => {
    const noise = { id: 'BoerJi/awesome-remote-job-scan', cells: ['BoerJi/awesome-remote-job-scan', 'Unknown', '8', '2027-01-01'] };
    const keep = { id: 'example/web3-testnet-sdk', cells: ['example/web3-testnet-sdk', 'TypeScript', '8', '2027-01-01'] };
    const payload = { generatedAt: 17, sections: [{ ...crypto, id: 'github' as const, rows: [noise, keep] }] };
    expect(filterPublicMarkets(payload).sections[0].rows).toEqual([keep]);
  });

  test('preserves safe payload identity and hides retired storage keys from health', () => {
    const safe = { generatedAt: 17, sections: [crypto] };
    expect(filterPublicMarkets(safe)).toBe(safe);
    expect(isPublicSnapshot('markets:crypto')).toBe(true);
    expect(isPublicSnapshot('markets:predictions')).toBe(false);
    expect(isPublicSnapshot('airdrops')).toBe(true);
    expect(isPublicSnapshot('airdrops:asso7878:chunk:0')).toBe(false);
  });
});

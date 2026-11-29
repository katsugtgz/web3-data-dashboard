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

  test('preserves safe payload identity and hides retired storage keys from health', () => {
    const safe = { generatedAt: 17, sections: [crypto] };
    expect(filterPublicMarkets(safe)).toBe(safe);
    expect(isPublicSnapshot('markets:crypto')).toBe(true);
    expect(isPublicSnapshot('markets:predictions')).toBe(false);
    expect(isPublicSnapshot('airdrops')).toBe(true);
  });
});

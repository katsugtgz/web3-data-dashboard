import { describe, expect, test } from 'bun:test';
import { fmtIsoDate, fmtPct, fmtPrice, fmtUsd } from '../src/lib/format';
import { HAN_RE } from '../src/normalize/i18n';
import {
  enrichYieldRowIcons,
  fetchCryptoSection,
  fetchGithubSection,
  fetchTrendingSection,
  isSpamGithubRepo,
  normalizeDefiProtocols,
  normalizeDefiYields,
  normalizeTrendingRows,
} from '../src/sources/markets';
import { FORBIDDEN_CJK_RE } from './helpers';

describe('market formatters and normalizers', () => {
  test('formats numbers strictly in English without CJK or arrows', () => {
    expect(fmtUsd(1_234_000_000)).toBe('$1.23B');
    expect(fmtUsd(45_200_000)).toBe('$45.20M');
    expect(fmtUsd(12_400)).toBe('$12K');
    expect(fmtPrice(0.0042)).toBe('$0.0042');
    expect(fmtPct(4.216)).toBe('+4.22%');
    expect(fmtPct(-1.8)).toBe('-1.80%');
    expect(fmtIsoDate('2026-11-21T00:00:00Z')).toBe('2026-11-21');
  });

  test('normalizes DefiLlama protocols excluding CEX and sorting by TVL', () => {
    const raw = [
      { name: 'Binance CEX', category: 'CEX', tvl: 1e11, chains: ['Ethereum'] },
      { name: 'Lido', category: 'Liquid Staking', tvl: 20_000_000_000, chains: ['Ethereum'], change_1d: 1.5, change_7d: -2.1, url: 'https://lido.fi' },
      // Han-character name exercises stripOrTranslateCjk (Latin remainder kept).
      { name: 'Aave 借贷', category: 'Lending', tvl: 25_000_000_000, chains: ['Ethereum', 'Arbitrum', 'Base'], change_1d: 2.3, change_7d: 5.0, url: 'https://aave.com' },
    ];
    const sec = normalizeDefiProtocols(raw, 1_700_000_000_000);
    expect(sec.id).toBe('defi');
    expect(sec.rows.length).toBe(2);
    expect(sec.rows[0].cells[0]).toBe('Aave'); // Han stripped, Latin remainder kept
    expect(sec.rows[0].cells[3]).toBe('$25.00B');
    expect(sec.rows[1].cells[0]).toBe('Lido');
    expect(HAN_RE.test(JSON.stringify(sec))).toBe(false);
  });

  test('normalizes DefiLlama yields filtering TVL > $1M', () => {
    const raw = {
      data: [
        { symbol: 'TINY', project: 'tiny', chain: 'Base', tvlUsd: 500_000, apy: 99, ilRisk: 'yes' },
        { symbol: 'USDC', project: 'aave-v3', chain: 'Arbitrum', tvlUsd: 120_000_000, apy: 6.5, ilRisk: 'no' },
      ],
    };
    const sec = normalizeDefiYields(raw, 1_700_000_000_000);
    expect(sec.rows.length).toBe(1);
    expect(sec.rows[0].cells).toEqual(['USDC', 'aave-v3', 'Arbitrum', '$120.00M', '6.50%', 'No']);
  });
});

describe('market row sort contract', () => {
  test('yields rows carry raw anchors and stable ids including IL-risk transition', () => {
    const sec = normalizeDefiYields(
      {
        data: [
          { pool: 'uuid-c', symbol: 'USDC', project: 'aave-v3', chain: 'Arbitrum', tvlUsd: 120_000_000, apy: 6.5, ilRisk: 'no' },
          { pool: 'uuid-s', symbol: 'STETH', project: 'lido', chain: 'Ethereum', tvlUsd: 15_240_000_000, apy: null, ilRisk: 'yes' },
        ],
      },
      1_700_000_000_000,
    );
    const steth = sec.rows[0];
    expect(steth.id).toBe('uuid-s');
    expect(steth.cells[4]).toBe('—');
    expect(steth.cells[5]).toBe('Yes');
    expect(steth.sortValues).toEqual(['STETH', 'lido', 'Ethereum', 15_240_000_000, null, 1]);
    const usdc = sec.rows[1];
    expect(usdc.id).toBe('uuid-c');
    expect(usdc.sortValues).toEqual(['USDC', 'aave-v3', 'Arbitrum', 120_000_000, 6.5, 0]);
  });

  test('DeFi rows carry exact signed 1d/7d percentages and raw TVL', () => {
    const sec = normalizeDefiProtocols(
      [{ id: 42, slug: 'lido', name: 'Lido', category: 'Liquid Staking', tvl: 15_260_000_000, chains: ['Ethereum'], change_1d: -9.03125, change_7d: -17.75, url: 'https://lido.fi/' }],
      1_700_000_000_000,
    );
    expect(sec.rows[0].id).toBe('lido');
    expect(sec.rows[0].cells[4]).toBe('-9.03%');
    expect(sec.rows[0].sortValues).toEqual(['Lido', 'Liquid Staking', 'Ethereum', 15_260_000_000, -9.03125, -17.75]);
  });

  test('trending rows key on chain:address and null out absent boosts/links', () => {
    const rows = normalizeTrendingRows([
      { chainId: 'ethereum', tokenAddress: '0xABC', totalAmount: 42, url: 'https://dexscreener.com/x' },
      { chainId: 'solana', tokenAddress: 'So1', description: '超 tokens', links: [] },
    ]);
    expect(rows).toHaveLength(2);
    const boosted = rows[0]!;
    const bare = rows[1]!;
    // 9-char address stays un-ellipsized (slice threshold is >10).
    expect(boosted.cells).toEqual(['0xABC', 'Ethereum', '42', 'https://dexscreener.com/x']);
    expect(boosted.sortValues).toEqual(['0xABC', 'Ethereum', 42, 'https://dexscreener.com/x']);
    expect(bare.cells[0]).toBe('So1 · tokens'); // Han stripped from description
    const bareAnchors = bare.sortValues ?? [];
    expect(bareAnchors[2]).toBeNull(); // no boosts
    expect(bareAnchors[3]).toBeNull(); // no link
  });

  test('defi protocols expose deduplicated chains[], yields expose pool hrefs, and unsafe URLs/CJK are sanitized', async () => {
    const defi = normalizeDefiProtocols(
      [
        {
          id: '协议1',
          name: 'ProtoX',
          category: 'DEX',
          tvl: 50_000_000,
          chains: ['Ethereum', 'Base 链', 'Ethereum', 'Arbitrum'],
          url: 'https://good.com@evil.com/phish',
        },
        {
          slug: 'safe-proto',
          name: 'SafeProto',
          category: 'Lending',
          tvl: 10_000_000,
          chain: 'Solana 链',
          url: 'https://safe.example.com/app',
        },
      ],
      1_700_000_000_000,
    );
    expect(defi.rows[0].chains).toEqual(['Ethereum', 'Base', 'Arbitrum']);
    expect(defi.rows[0].chain).toBe('Ethereum');
    expect(defi.rows[0].href).toBeUndefined();
    expect(defi.rows[1].chains).toEqual(['Solana']);
    expect(defi.rows[1].href).toBe('https://safe.example.com/app');
    expect(FORBIDDEN_CJK_RE.test(JSON.stringify(defi))).toBe(false);

    const yields = normalizeDefiYields(
      {
        data: [
          { pool: 'pool/123 abc', symbol: 'ETH', project: 'lido', chain: 'Arbitrum 链', tvlUsd: 5_000_000, apy: 4.1, ilRisk: 'no' },
          { symbol: 'DAI', project: 'maker', chain: 'Base', tvlUsd: 2_000_000, apy: 3.0, ilRisk: 'no' },
        ],
      },
      1_700_000_000_000,
    );
    expect(yields.rows[0].href).toBe('https://defillama.com/yields/pool/pool%2F123%20abc');
    expect(yields.rows[0].chain).toBe('Arbitrum');
    expect(yields.rows[1].href).toBeUndefined();
    expect(FORBIDDEN_CJK_RE.test(JSON.stringify(yields))).toBe(false);

    const trending = normalizeTrendingRows([
      {
        chainId: 'solana 链',
        tokenAddress: '0x1234567890abcdef',
        totalAmount: 10,
        description: 'Line1\n\tLine2   extra   spaces   that   push   past   42 chars',
        url: 'javascript:alert(1)',
        links: [
          { url: 'https://good.com@evil.com/x' },
          { url: 'https://valid.example.com /badspace' },
          { url: 'https://project.example.com/info' },
        ],
      },
    ]);
    expect(trending[0].cells[0]).not.toMatch(/[\n\t]/);
    expect(trending[0].cells[0]).toBe('0x1234…cdef · Line1 Line2 extra spaces that push past 42 chars');
    expect(trending[0].href).toBeUndefined();
    expect(trending[0].cells[3]).toBe('https://project.example.com/info');
    expect(FORBIDDEN_CJK_RE.test(JSON.stringify(trending))).toBe(false);

  });

  test('keeps fresh DexScreener profiles when boosts are rate limited', async () => {
    const prevFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/boosts')) return new Response('', { status: 429 });
      return Response.json([{ chainId: 'solana', tokenAddress: 'test-token' }]);
    }) as typeof fetch;

    try {
      const now = 1_700_000_000_000;
      const section = await fetchTrendingSection(now, {
        dexBoosts: 'https://mock.test/boosts',
        dexProfiles: 'https://mock.test/profiles',
      });
      expect(section).toMatchObject({ source: 'DexScreener', fetchedAt: now, stale: false });
      expect(section.rows.map(row => row.cells)).toEqual([['test-token', 'Solana', 'Profile', '—']]);
      expect(calls).toEqual(['https://mock.test/boosts', 'https://mock.test/profiles']);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('uses real CoinGecko trending rows when both DexScreener endpoints are limited', async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (!String(input).endsWith('/search/trending')) return new Response('', { status: 429 });
      return Response.json({ coins: [
        { item: { id: 'solana', name: 'Solana', symbol: 'SOL', data: { price: 123.45, price_change_percentage_24h: { usd: -2.5 } } } },
        { item: { name: 'Missing id' } },
      ] });
    }) as typeof fetch;

    try {
      const now = 1_700_000_000_000;
      const section = await fetchTrendingSection(now);
      expect(section).toMatchObject({
        id: 'trending', source: 'CoinGecko', fallbackFrom: 'DexScreener', fetchedAt: now, stale: false,
        cols: ['Token', 'Price', '24h'],
      });
      expect(section.rows).toEqual([{
        id: 'solana',
        cells: ['Solana (SOL)', '$123.45', '-2.50%'],
        sortValues: ['Solana (SOL)', 123.45, -2.5],
        href: 'https://www.coingecko.com/en/coins/solana',
      }]);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('reports the upstream failure when trending has no usable data from either provider', async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      String(input).endsWith('/search/trending')
        ? Response.json({ coins: [] })
        : new Response('', { status: 429 })) as typeof fetch;

    try {
      await expect(fetchTrendingSection()).rejects.toThrow(/HTTP 429.*Empty CoinGecko trending feed/);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('fetchCryptoSection uses CoinGecko -> CoinLore -> OKX -> CoinPaprika -> Binance fallback chain, usdSort anchors, CJK strip, and body cancel', async () => {
    const prevFetch = globalThis.fetch;
    const prevWarn = console.warn;
    const warns: unknown[][] = [];
    console.warn = (...args: unknown[]) => warns.push(args);

    const makeCancelledResp = (status: number) => {
      let cancelled = false;
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('err'));
          c.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      return { res: new Response(stream, { status }), wasCancelled: () => cancelled };
    };

    try {
      // 1. Primary CoinGecko: zero volume/price/mcap becomes null sort anchor (mirroring em dash) & CJK stripped.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cg-markets')) {
          return new Response(
            JSON.stringify([
              {
                id: 'btc-币',
                symbol: 'btc币',
                name: 'Bitcoin 比特',
                current_price: 0,
                market_cap: 1_000_000_000,
                total_volume: 0,
                price_change_percentage_24h: 2.5,
              },
            ]),
            { status: 200 },
          );
        }
        if (u.includes('cg-cats')) {
          return new Response(
            JSON.stringify([{ id: 'cat-分类', name: '分类', market_cap: 50_000_000, market_cap_change_24h: 1.2 }]),
            { status: 200 },
          );
        }
        return new Response('[]', { status: 404 });
      }) as unknown as typeof fetch;

      const cgRes = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coingeckoCategories: 'https://mock.test/cg-cats',
      });
      expect(cgRes.section.source).toBe('CoinGecko');
      expect(cgRes.section.rows[0].sortValues).toEqual(['Bitcoin (BTC)', null, 2.5, null, 1_000_000_000]);
      expect(FORBIDDEN_CJK_RE.test(JSON.stringify(cgRes))).toBe(false);

      // 2. CoinGecko fails -> logs warning and falls back to CoinLore sorted by market cap DESC.
      const cgFail = makeCancelledResp(429);
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cg-markets')) return cgFail.res;
        if (u.includes('coinlore')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '80',
                  symbol: 'ETH',
                  name: 'Ethereum',
                  nameid: 'ethereum',
                  rank: 2,
                  price_usd: '3000',
                  percent_change_24h: '-1.5',
                  volume24: 0,
                  market_cap_usd: '360000000000',
                },
                {
                  id: '90',
                  symbol: 'BTC',
                  name: 'Bitcoin 币',
                  nameid: 'bitcoin',
                  rank: 1,
                  price_usd: '90000',
                  percent_change_24h: '3.2',
                  volume24: 25_000_000_000,
                  market_cap_usd: '1800000000000',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('nope', { status: 500 });
      }) as unknown as typeof fetch;

      const clRes = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coinloreTickers: 'https://mock.test/coinlore',
        okxTickers: 'https://mock.test/okx',
        coinpaprikaTickers: 'https://mock.test/paprika',
        binanceTickers: 'https://mock.test/binance',
      });
      expect(cgFail.wasCancelled()).toBe(true);
      expect(warns.some(w => String(w[0]).includes('markets:crypto primary failed'))).toBe(true);
      expect(clRes.section.source).toBe('CoinLore');
      expect(clRes.section.rows.map(r => r.id)).toEqual(['bitcoin', 'ethereum']);
      expect(clRes.section.rows[1].sortValues).toEqual(['Ethereum (ETH)', 3000, -1.5, null, 360_000_000_000]);
      expect(FORBIDDEN_CJK_RE.test(JSON.stringify(clRes))).toBe(false);

      // 3. CoinGecko + CoinLore fail -> falls back to OKX spot USDT pairs sorted by 24h quote volume.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('okx')) {
          return new Response(
            JSON.stringify({
              code: '0',
              data: [
                { instType: 'SPOT', instId: 'SUI-USDT', last: '3.0', open24h: '2.5', volCcy24h: '120000000' },
                { instType: 'SPOT', instId: 'JUP-USDT', last: '1.2', open24h: '1.0', volCcy24h: '90000000' },
                { instType: 'SPOT', instId: 'BTC3L-USDT', last: '5.0', open24h: '4.5', volCcy24h: '500000000' },
                { instType: 'SPOT', instId: 'BTC-USDT', last: '90000', open24h: '90000', volCcy24h: '800000000' },
                { instType: 'SPOT', instId: 'ETH-EUR', last: '2800', open24h: '2700', volCcy24h: '900000000' },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('down', { status: 402 });
      }) as unknown as typeof fetch;

      const okxRes = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coinloreTickers: 'https://mock.test/coinlore',
        okxTickers: 'https://mock.test/okx',
        coinpaprikaTickers: 'https://mock.test/paprika',
        binanceTickers: 'https://mock.test/binance',
      });
      expect(okxRes.section.source).toBe('OKX');
      expect(okxRes.section.rows.map(r => r.id)).toEqual(['BTCUSDT', 'SUIUSDT', 'JUPUSDT']);
      expect(okxRes.section.rows[1].sortValues).toEqual(['SUI', 3, 20, 120_000_000, 'SUI/USDT']);

      // 4. CoinGecko + CoinLore + OKX fail -> falls back to CoinPaprika sorted by market cap DESC.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('paprika')) {
          return new Response(
            JSON.stringify([
              {
                id: 'eth-ethereum',
                name: 'Ethereum',
                symbol: 'ETH',
                rank: 2,
                quotes: { USD: { price: 3000, volume_24h: 0, market_cap: 360_000_000_000, percent_change_24h: -1.5 } },
              },
              {
                id: 'btc-bitcoin',
                name: 'Bitcoin 币',
                symbol: 'BTC',
                rank: 1,
                quotes: { USD: { price: 90000, volume_24h: 25_000_000_000, market_cap: 1_800_000_000_000, percent_change_24h: 3.2 } },
              },
            ]),
            { status: 200 },
          );
        }
        return new Response('nope', { status: 500 });
      }) as unknown as typeof fetch;

      const cpRes = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coinloreTickers: 'https://mock.test/coinlore',
        okxTickers: 'https://mock.test/okx',
        coinpaprikaTickers: 'https://mock.test/paprika',
        binanceTickers: 'https://mock.test/binance',
      });
      expect(cpRes.section.source).toBe('CoinPaprika');
      expect(cpRes.section.rows.map(r => r.id)).toEqual(['btc-bitcoin', 'eth-ethereum']);
      expect(cpRes.section.rows[1].sortValues).toEqual(['Ethereum (ETH)', 3000, -1.5, null, 360_000_000_000]);
      expect(FORBIDDEN_CJK_RE.test(JSON.stringify(cpRes))).toBe(false);

      // 5. CoinGecko + CoinLore + OKX + CoinPaprika fail -> falls back to Binance Vision.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('binance')) {
          return new Response(
            JSON.stringify([
              { symbol: 'SOLUSDT', lastPrice: '0', priceChangePercent: '4.2', quoteVolume: '500000000' },
            ]),
            { status: 200 },
          );
        }
        return new Response('down', { status: 503 });
      }) as unknown as typeof fetch;

      const binRes = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coinloreTickers: 'https://mock.test/coinlore',
        okxTickers: 'https://mock.test/okx',
        coinpaprikaTickers: 'https://mock.test/paprika',
        binanceTickers: 'https://mock.test/binance',
      });
      expect(binRes.section.source).toBe('Binance Vision');
      expect(binRes.section.rows[0].sortValues).toEqual(['SOL', null, 4.2, 500_000_000, 'SOL/USDT']);

      // 6. All 5 fail -> error summarizes all providers.
      globalThis.fetch = (async () => new Response('blocked', { status: 403 })) as unknown as typeof fetch;
      await expect(
        fetchCryptoSection(1_700_000_000_000, {
          coingeckoMarkets: 'https://mock.test/cg-markets',
          coinloreTickers: 'https://mock.test/coinlore',
          okxTickers: 'https://mock.test/okx',
          coinpaprikaTickers: 'https://mock.test/paprika',
          binanceTickers: 'https://mock.test/binance',
        }),
      ).rejects.toThrow(/CoinGecko.*CoinLore.*OKX.*CoinPaprika.*Binance/);

      // 5. GitHub section strips CJK from id/full_name and rejects unsafe html_url.
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                full_name: 'user/空投-tool',
                language: 'TypeScript',
                stargazers_count: 15,
                pushed_at: '2026-11-20T00:00:00Z',
                html_url: 'https://good.com@evil.com/repo',
              },
            ],
          }),
          { status: 200 },
        )) as unknown as typeof fetch;
      const gh = await fetchGithubSection(1_700_000_000_000, { github: 'https://mock.test/gh' });
      expect(gh.rows[0].href).toBeUndefined();
      expect(FORBIDDEN_CJK_RE.test(JSON.stringify(gh))).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
      console.warn = prevWarn;
    }
  });

  test('captures sanitized https:// icons across crypto, defi, yields, trending, and github, and avoids mid-word trending cuts', async () => {
    const prevFetch = globalThis.fetch;
    try {
      // 1. CoinGecko crypto primary captures https image and drops http/unsafe URLs.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cg-markets')) {
          return new Response(
            JSON.stringify([
              {
                id: 'bitcoin',
                symbol: 'btc',
                name: 'Bitcoin',
                image: 'https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png',
                current_price: 90000,
                market_cap: 1_800_000_000_000,
                total_volume: 40_000_000_000,
                price_change_percentage_24h: 2.1,
              },
              {
                id: 'unsafe',
                symbol: 'uns',
                name: 'UnsafeCoin',
                image: 'http://insecure.example.com/coin.png',
                current_price: 1,
                market_cap: 1_000_000,
                total_volume: 100_000,
                price_change_percentage_24h: 0,
              },
            ]),
            { status: 200 },
          );
        }
        return new Response('[]', { status: 200 });
      }) as unknown as typeof fetch;

      const cg = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-markets',
        coingeckoCategories: 'https://mock.test/cg-cats',
      });
      expect(cg.section.rows[0].icon).toBe('https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png');
      expect(cg.section.rows[1].icon).toBeUndefined();

      // 2. DefiLlama protocols capture https logo and enrich yields rows by protocol slug/name.
      const defi = normalizeDefiProtocols(
        [
          {
            slug: 'lido',
            name: 'Lido',
            category: 'Liquid Staking',
            tvl: 20_000_000_000,
            chains: ['Ethereum'],
            url: 'https://lido.fi',
            logo: 'https://icons.llama.fi/lido.png',
          },
          {
            slug: 'aave-v3',
            name: 'Aave V3',
            category: 'Lending',
            tvl: 18_000_000_000,
            chains: ['Ethereum'],
            url: 'https://aave.com',
            logo: 'https://icons.llama.fi/aave-v3.png',
          },
          {
            slug: 'bad-logo',
            name: 'BadLogo',
            category: 'DEX',
            tvl: 5_000_000,
            chains: ['Base'],
            url: 'https://badlogo.xyz',
            logo: 'https://127.0.0.1/logo.png',
          },
        ],
        1_700_000_000_000,
      );
      expect(defi.rows[0].icon).toBe('https://icons.llama.fi/lido.png');
      expect(defi.rows[1].icon).toBe('https://icons.llama.fi/aave-v3.png');
      expect(defi.rows[2].icon).toBeUndefined();

      const rawYields = normalizeDefiYields(
        {
          data: [
            { pool: 'p-lido', symbol: 'STETH', project: 'lido', chain: 'Ethereum', tvlUsd: 16_000_000_000, apy: 3.1, ilRisk: 'no' },
            { pool: 'p-aave', symbol: 'USDC', project: 'aave-v3', chain: 'Arbitrum', tvlUsd: 200_000_000, apy: 5.2, ilRisk: 'no' },
            { pool: 'p-direct', symbol: 'ETH', project: 'custom', chain: 'Base', tvlUsd: 50_000_000, apy: 4.0, ilRisk: 'no', logo: 'https://cdn.custom.fi/icon.png' },
          ],
        },
        1_700_000_000_000,
      );
      expect(rawYields.rows[2].icon).toBe('https://cdn.custom.fi/icon.png');
      const enrichedYields = enrichYieldRowIcons(rawYields, defi);
      expect(enrichedYields.rows[0].icon).toBe('https://icons.llama.fi/lido.png');
      expect(enrichedYields.rows[1].icon).toBe('https://icons.llama.fi/aave-v3.png');
      expect(enrichedYields.rows[2].icon).toBe('https://cdn.custom.fi/icon.png');

      // 3. DexScreener captures https icon, ignores bare hash/non-https, preserves icon across boost+profile merge,
      //    and truncates long descriptions cleanly at word boundaries (~96 char budget, never mid-word).
      const longDesc =
        "The meme comes from Block's Dessa announcement celebrating community builders across Solana and Ethereum liquidity pools today";
      const trendingRows = normalizeTrendingRows([
        {
          chainId: 'solana',
          tokenAddress: 'npz2fhoufq7pkqhgpaipywacrakidyw2ydpvwsvpump',
          icon: 'https://dd.dexscreener.com/ds-data/tokens/solana/abc.png',
          description: longDesc,
          totalAmount: 100,
        },
        {
          chainId: 'base',
          tokenAddress: '0xabcdef1234567890',
          icon: 'raw-hash-not-a-url',
          description: 'Short token summary',
        },
      ]);
      expect(trendingRows[0].icon).toBe('https://dd.dexscreener.com/ds-data/tokens/solana/abc.png');
      expect(trendingRows[1].icon).toBeUndefined();
      const renderedDesc = trendingRows[0].cells[0].split(' · ')[1] ?? '';
      expect(renderedDesc.length).toBeLessThanOrEqual(96);
      expect(renderedDesc).toContain('announcement');
      expect(renderedDesc).not.toMatch(/\bannounce\b/);
      expect(renderedDesc.endsWith('…')).toBe(true);
      expect(renderedDesc).not.toMatch(/\b(?:and|or|across|for|of|the|with)\u2026$/i);

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('boosts')) {
          return new Response(
            JSON.stringify([{ chainId: 'solana', tokenAddress: 'So111111111111', totalAmount: 50 }]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify([
            {
              chainId: 'solana',
              tokenAddress: 'So111111111111',
              icon: 'https://dd.dexscreener.com/ds-data/tokens/solana/merged.png',
              description: 'Merged profile description',
            },
          ]),
          { status: 200 },
        );
      }) as unknown as typeof fetch;
      const mergedTrending = await fetchTrendingSection(1_700_000_000_000, {
        dexBoosts: 'https://mock.test/boosts',
        dexProfiles: 'https://mock.test/profiles',
      });
      expect(mergedTrending.rows[0].icon).toBe('https://dd.dexscreener.com/ds-data/tokens/solana/merged.png');
      expect(mergedTrending.rows[0].cells[0]).toContain('Merged profile description');

      // 5. GitHub captures owner.avatar_url (https only).
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                full_name: 'ethereum/EIPs',
                language: 'Solidity',
                stargazers_count: 12000,
                pushed_at: '2026-11-22T00:00:00Z',
                html_url: 'https://github.com/ethereum/EIPs',
                owner: { avatar_url: 'https://avatars.githubusercontent.com/u/6250754?v=4' },
              },
              {
                full_name: 'bad/avatar',
                language: 'TypeScript',
                stargazers_count: 5,
                pushed_at: '2026-11-22T00:00:00Z',
                html_url: 'https://github.com/bad/avatar',
                owner: { avatar_url: 'http://insecure.example.com/a.png' },
              },
            ],
          }),
          { status: 200 },
        )) as unknown as typeof fetch;
      const ghIcons = await fetchGithubSection(1_700_000_000_000, { github: 'https://mock.test/gh' });
      expect(ghIcons.rows[0].icon).toBe('https://avatars.githubusercontent.com/u/6250754?v=4');
      expect(ghIcons.rows[1].icon).toBeUndefined();

      // 6. Verified CDN fallbacks (from Phase 1 CDN Verification Matrix):
      //    - CoinPaprika compound IDs (<sym>-<slug>) -> static.coinpaprika.com; non-compound -> undefined
      //    - DefiLlama protocol/yields without explicit logo -> icons.llamao.fi/icons/protocols/<slug>?w=48&h=48
      //    - GitHub repo without owner.avatar_url -> github.com/<owner>.png?size=64
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('paprika')) {
          return new Response(
            JSON.stringify([
              {
                id: 'btc-bitcoin',
                name: 'Bitcoin',
                symbol: 'BTC',
                rank: 1,
                quotes: { USD: { price: 90000, volume_24h: 25e9, market_cap: 1.8e12, percent_change_24h: -0.002 } },
              },
              {
                id: 'bitcoin',
                name: 'BadId',
                symbol: 'BAD',
                rank: 2,
                quotes: { USD: { price: 1, volume_24h: 1e6, market_cap: 1e7, percent_change_24h: 0 } },
              },
            ]),
            { status: 200 },
          );
        }
        if (u.includes('gh-fallback')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  full_name: 'LayerZero-Labs/LayerZero-v2',
                  language: 'Solidity',
                  stargazers_count: 500,
                  pushed_at: '2026-11-22T00:00:00Z',
                  html_url: 'https://github.com/LayerZero-Labs/LayerZero-v2',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('down', { status: 503 });
      }) as unknown as typeof fetch;

      const cpFallback = await fetchCryptoSection(1_700_000_000_000, {
        coingeckoMarkets: 'https://mock.test/cg-down',
        coinpaprikaTickers: 'https://mock.test/paprika',
      });
      expect(cpFallback.section.rows[0].icon).toBe('https://static.coinpaprika.com/coin/btc-bitcoin/logo.png');
      expect(cpFallback.section.rows[0].cells[2]).toBe('0.00%');
      expect(cpFallback.section.rows[1].icon).toBeUndefined();

      const defiSlugFallback = normalizeDefiProtocols(
        [{ slug: 'ether.fi-stake', name: 'ether.fi Stake', category: 'Liquid Restaking', tvl: 8e9, chains: ['Ethereum'] }],
        1_700_000_000_000,
      );
      expect(defiSlugFallback.rows[0].icon).toBe('https://icons.llamao.fi/icons/protocols/ether.fi-stake?w=48&h=48');

      const yieldsSlugFallback = normalizeDefiYields(
        {
          data: [
            { pool: 'p-spark', symbol: 'USDS', project: 'sparklend', chain: 'Ethereum', tvlUsd: 5e8, apy: 4.5, ilRisk: 'no' },
          ],
        },
        1_700_000_000_000,
      );
      expect(yieldsSlugFallback.rows[0].icon).toBe('https://icons.llamao.fi/icons/protocols/sparklend?w=48&h=48');

      const ghFallback = await fetchGithubSection(1_700_000_000_000, { github: 'https://mock.test/gh-fallback' });
      expect(ghFallback.rows[0].icon).toBe('https://github.com/LayerZero-Labs.png?size=64');
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});

describe('fetchGithubSection anti-spam filter', () => {
  test('filters arbitrage/sniper/drainer spam farms, forks, and archived repos while keeping legitimate tools', async () => {
    expect(
      isSpamGithubRepo({
        full_name: 'Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics',
        stargazers_count: 1,
      }),
    ).toBe(true);
    expect(
      isSpamGithubRepo({
        full_name: 'Harbor-ville677323/defi-trade-automation',
        stargazers_count: 1,
      }),
    ).toBe(true);
    expect(
      isSpamGithubRepo({
        full_name: 'Vectorwolframaw72/compile-and-deploy-arbitrage-bot',
        stargazers_count: 15,
      }),
    ).toBe(true);
    expect(
      isSpamGithubRepo({
        full_name: 'example/forked-sdk',
        fork: true,
        stargazers_count: 25,
      }),
    ).toBe(true);
    expect(
      isSpamGithubRepo({
        full_name: 'example/old-sdk',
        archived: true,
        stargazers_count: 25,
      }),
    ).toBe(true);
    expect(
      isSpamGithubRepo({
        full_name: 'decdn/decdn',
        stargazers_count: 53,
      }),
    ).toBe(false);
    // Established high-star MEV research repos stay exempt from low-star bot heuristics.
    expect(
      isSpamGithubRepo({
        full_name: 'flashbots/mev-bot-research',
        stargazers_count: 120,
      }),
    ).toBe(false);

    const prevFetch = globalThis.fetch;
    let requestedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return Response.json({
        items: [
          {
            full_name: 'Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics',
            language: 'Solidity',
            stargazers_count: 1,
            pushed_at: '2026-12-07T00:00:00Z',
            html_url: 'https://github.com/Rustypinoyra7251/how-to-build-solidity-arbitrage-bot-contract-basics',
          },
          {
            full_name: 'Harbor-ville677323/defi-trade-automation',
            language: 'JavaScript',
            stargazers_count: 1,
            pushed_at: '2026-12-07T00:00:00Z',
            html_url: 'https://github.com/Harbor-ville677323/defi-trade-automation',
          },
          {
            full_name: 'decdn/decdn',
            language: 'Rust',
            stargazers_count: 53,
            pushed_at: '2026-12-07T00:00:00Z',
            html_url: 'https://github.com/decdn/decdn',
          },
          {
            full_name: 'w3arise/blockchain-rpc-nodes',
            language: 'Shell',
            stargazers_count: 3,
            pushed_at: '2026-12-07T00:00:00Z',
            html_url: 'https://github.com/w3arise/blockchain-rpc-nodes',
          },
        ],
      });
    }) as unknown as typeof fetch;

    try {
      const section = await fetchGithubSection(Date.UTC(2026, 11, 8));
      const decodedUrl = decodeURIComponent(requestedUrl);
      expect(decodedUrl).toContain('fork:false');
      expect(decodedUrl).toContain('archived:false');
      expect(decodedUrl).toContain('stars:>=2');
      expect(requestedUrl).toContain('per_page=60');
      expect(section.rows.map(r => r.id)).toEqual(['decdn/decdn', 'w3arise/blockchain-rpc-nodes']);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('throws Empty GitHub search feed when all returned repos are filtered as spam', async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({
        items: [
          {
            full_name: 'tundracruise5rg1xq/how-to-launch-aave-arbitrage-bot-loan-execution',
            language: 'Solidity',
            stargazers_count: 1,
            pushed_at: '2026-12-07T00:00:00Z',
            html_url: 'https://github.com/tundracruise5rg1xq/how-to-launch-aave-arbitrage-bot-loan-execution',
          },
        ],
      })) as unknown as typeof fetch;

    try {
      await expect(fetchGithubSection(Date.UTC(2026, 11, 8), { github: 'https://mock.test/gh-spam' })).rejects.toThrow(
        'Empty GitHub search feed',
      );
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});



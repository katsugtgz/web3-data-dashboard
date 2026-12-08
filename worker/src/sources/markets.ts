import type { MarketRow, MarketSection, MarketSector } from '../../../shared/types';
import { FETCH_TIMEOUT_MS, USER_AGENT, fmtInt, fmtIsoDate, fmtPct, fmtPrice, fmtUsd } from '../lib/format';
import { safeHttpUrl, safeHttpsUrl } from '../lib/url';
import { stripOrTranslateCjk } from '../normalize/i18n';
import { truncateAtWordBoundary } from '../normalize/text';

export interface CryptoFetchResult {
  section: MarketSection;
  sectors: MarketSector[];
}

export interface MarketUrls {
  coingeckoMarkets?: string;
  coingeckoCategories?: string;
  coinloreTickers?: string;
  okxTickers?: string;
  coinpaprikaTickers?: string;
  binanceTickers?: string;
  dexBoosts?: string;
  dexProfiles?: string;
  github?: string;
}

const DEFAULT_URLS = {
  coingeckoMarkets:
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=false&price_change_percentage=24h',
  coingeckoCategories:
    'https://api.coingecko.com/api/v3/coins/categories?order=market_cap_change_24h_desc',
  coingeckoTrending: 'https://api.coingecko.com/api/v3/search/trending',
  coinloreTickers: 'https://api.coinlore.net/api/tickers/?start=0&limit=50',
  okxTickers: 'https://www.okx.com/api/v5/market/tickers?instType=SPOT',
  coinpaprikaTickers: 'https://api.coinpaprika.com/v1/tickers?quotes=USD',
  binanceTickers: 'https://data-api.binance.vision/api/v3/ticker/24hr',
  dexBoosts: 'https://api.dexscreener.com/token-boosts/latest/v1',
  dexProfiles: 'https://api.dexscreener.com/token-profiles/latest/v1',
};

function stableFallbackId(prefix: string, seed: string): string {
  const hash = Array.from(seed)
    .reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
    .toString(36);
  return `${prefix}-${hash}`;
}

function errorSummary(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new Error(`Invalid JSON from ${url}: ${String(e)}`);
  }
}

interface CgCoin {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  current_price: number;
  market_cap: number;
  total_volume: number;
  price_change_percentage_24h: number | null;
}

interface CgCategory {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
}

interface CoinLoreTicker {
  id?: string;
  symbol?: string;
  name?: string;
  nameid?: string;
  rank?: number;
  price_usd?: string | number;
  percent_change_24h?: string | number;
  volume24?: string | number;
  market_cap_usd?: string | number;
}

interface OkxTicker {
  instType?: string;
  instId?: string;
  last?: string;
  open24h?: string;
  volCcy24h?: string;
}

interface CoinPaprikaTicker {
  id?: string;
  name?: string;
  symbol?: string;
  rank?: number;
  quotes?: {
    USD?: {
      price?: number | null;
      volume_24h?: number | null;
      market_cap?: number | null;
      percent_change_24h?: number | null;
    };
  };
}

interface BinanceTicker {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
}

const SAFE_COINPAPRIKA_ID_RE = /^[a-z0-9]{2,12}-[a-z0-9][a-z0-9-]{1,60}$/i;
const SAFE_COINLORE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const SAFE_LLAMA_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/i;
const SAFE_GH_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const LLAMA_ICON_FALLBACK_PREFIX = 'https://icons.llamao.fi/icons/protocols/';

function llamaSlugIconUrl(slug: string): string | undefined {
  const clean = slug.trim().toLowerCase();
  if (!clean || !SAFE_LLAMA_SLUG_RE.test(clean)) return undefined;
  return `${LLAMA_ICON_FALLBACK_PREFIX}${encodeURIComponent(clean)}?w=48&h=48`;
}

function finiteOrNull(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function fetchCryptoSection(nowMs = Date.now(), urls: MarketUrls = {}): Promise<CryptoFetchResult> {
  const cgUrl = urls.coingeckoMarkets ?? DEFAULT_URLS.coingeckoMarkets;
  const catUrl = urls.coingeckoCategories ?? DEFAULT_URLS.coingeckoCategories;
  const coinloreUrl = urls.coinloreTickers ?? DEFAULT_URLS.coinloreTickers;
  const okxUrl = urls.okxTickers ?? DEFAULT_URLS.okxTickers;
  const paprikaUrl = urls.coinpaprikaTickers ?? DEFAULT_URLS.coinpaprikaTickers;
  const binUrl = urls.binanceTickers ?? DEFAULT_URLS.binanceTickers;

  let cgErr: unknown;
  try {
    const coins = await fetchJson<CgCoin[]>(cgUrl);
    if (!Array.isArray(coins) || coins.length === 0) throw new Error('Empty CoinGecko markets');
    const rows: MarketRow[] = coins.slice(0, 50).map(c => {
      const sym = (stripOrTranslateCjk(c.symbol ?? '') || 'COIN').toUpperCase();
      const name = stripOrTranslateCjk(c.name ?? '') || sym;
      const label = `${name} (${sym})`;
      const id = stripOrTranslateCjk(c.id ?? '') || stableFallbackId('coin', c.id || sym);
      const change24h = finiteOrNull(c.price_change_percentage_24h);
      const icon = safeHttpsUrl(c.image) ?? undefined;
      return {
        id,
        cells: [
          label,
          fmtPrice(c.current_price),
          fmtPct(change24h),
          fmtUsd(c.total_volume),
          fmtUsd(c.market_cap),
        ],
        sortValues: [
          label,
          usdSort(c.current_price),
          change24h,
          usdSort(c.total_volume),
          usdSort(c.market_cap),
        ],
        href: c.id ? `https://www.coingecko.com/en/coins/${encodeURIComponent(c.id)}` : undefined,
        ...(icon ? { icon } : {}),
      };
    });

    let sectors: MarketSector[] = [];
    try {
      const cats = await fetchJson<CgCategory[]>(catUrl);
      if (Array.isArray(cats)) {
        sectors = cats
          .filter(c => typeof c.market_cap === 'number' && c.market_cap > 10_000_000 && typeof c.market_cap_change_24h === 'number')
          .slice(0, 6)
          .map(c => ({
            name: stripOrTranslateCjk(c.name ?? '') || stripOrTranslateCjk(c.id ?? '') || 'Sector',
            change24h: fmtPct(c.market_cap_change_24h),
            marketCap: fmtUsd(c.market_cap ?? 0),
          }));
      }
    } catch {
      sectors = [];
    }

    return {
      section: {
        id: 'crypto',
        title: 'Crypto Market',
        blurb: 'Top 50 cryptocurrencies by market cap plus top 24h sector movers.',
        cols: ['Coin', 'Price', '24h', '24h volume', 'Market cap'],
        rows,
        source: 'CoinGecko',
        sourceUrl: 'https://www.coingecko.com',
        fetchedAt: nowMs,
        stale: false,
      },
      sectors,
    };
  } catch (err) {
    cgErr = err;
    console.warn('markets:crypto primary failed', err);
  }

  let clErr: unknown;
  try {
    const payload = await fetchJson<{ data?: CoinLoreTicker[] }>(coinloreUrl);
    const tickers = Array.isArray(payload?.data) ? payload.data : [];
    if (tickers.length === 0) throw new Error('Empty CoinLore tickers');
    const ranked = tickers
      .map(t => ({ t, mcap: Number(t.market_cap_usd ?? NaN) }))
      .filter(entry => Number.isFinite(entry.mcap) && entry.mcap > 0)
      .sort((a, b) => b.mcap - a.mcap || (a.t.rank ?? 9999) - (b.t.rank ?? 9999))
      .slice(0, 50);
    if (ranked.length === 0) throw new Error('No ranked CoinLore USD tickers');

    const rows: MarketRow[] = ranked.map(({ t, mcap }) => {
      const sym = (stripOrTranslateCjk(t.symbol ?? '') || 'COIN').toUpperCase();
      const name = stripOrTranslateCjk(t.name ?? '') || sym;
      const label = `${name} (${sym})`;
      const slug = (t.nameid ?? '').trim().toLowerCase();
      const id = stripOrTranslateCjk(slug || t.id || '') || stableFallbackId('coin', t.id || sym);
      const price = Number(t.price_usd ?? NaN);
      const change24h = finiteOrNull(Number(t.percent_change_24h ?? NaN));
      const volume = Number(t.volume24 ?? NaN);
      return {
        id,
        cells: [label, fmtPrice(price), fmtPct(change24h), fmtUsd(volume), fmtUsd(mcap)],
        sortValues: [label, usdSort(price), change24h, usdSort(volume), usdSort(mcap)],
        href: slug && SAFE_COINLORE_SLUG_RE.test(slug) ? `https://www.coinlore.com/coin/${encodeURIComponent(slug)}` : undefined,
      };
    });

    return {
      section: {
        id: 'crypto',
        title: 'Crypto Market',
        blurb: 'Top 50 cryptocurrencies by market cap (CoinLore fallback).',
        cols: ['Coin', 'Price', '24h', '24h volume', 'Market cap'],
        rows,
        source: 'CoinLore',
        sourceUrl: 'https://www.coinlore.com',
        fetchedAt: nowMs,
        stale: false,
      },
      sectors: [],
    };
  } catch (err) {
    clErr = err;
    console.warn('markets:crypto coinlore fallback failed', err);
  }

  let okxErr: unknown;
  try {
    const payload = await fetchJson<{ code?: string; data?: OkxTicker[] }>(okxUrl);
    const tickers = Array.isArray(payload?.data) ? payload.data : [];
    if (tickers.length === 0) throw new Error('Empty OKX tickers');
    const usdt = tickers
      .filter(
        t =>
          typeof t.instId === 'string' &&
          t.instId.endsWith('-USDT') &&
          !/(?:3L|3S|5L|5S)-USDT$/i.test(t.instId),
      )
      .map(t => {
        const rawBase = t.instId!.slice(0, -5);
        const base = stripOrTranslateCjk(rawBase) || 'TOKEN';
        const price = Number(t.last ?? NaN);
        const open = Number(t.open24h ?? NaN);
        const vol = Number(t.volCcy24h ?? NaN);
        const change =
          Number.isFinite(price) && Number.isFinite(open) && open > 0 ? ((price - open) / open) * 100 : null;
        return { rawBase, base, price, change, vol };
      })
      .filter(t => Number.isFinite(t.vol) && t.vol > 0)
      .sort((a, b) => b.vol - a.vol)
      .slice(0, 50);
    if (usdt.length === 0) throw new Error('No ranked OKX USDT tickers');

    return {
      section: {
        id: 'crypto',
        title: 'Crypto Market',
        blurb: 'Top 50 USDT spot pairs by 24h quote volume (OKX public fallback).',
        cols: ['Coin', 'Price', '24h', '24h volume', 'Pair'],
        rows: usdt.map(t => ({
          id: `${t.base}USDT`,
          cells: [t.base, fmtPrice(t.price), fmtPct(t.change), fmtUsd(t.vol), `${t.base}/USDT`],
          sortValues: [t.base, usdSort(t.price), t.change, usdSort(t.vol), `${t.base}/USDT`],
          href: `https://www.okx.com/trade-spot/${encodeURIComponent(t.rawBase.toLowerCase())}-usdt`,
        })),
        source: 'OKX',
        sourceUrl: 'https://www.okx.com',
        fetchedAt: nowMs,
        stale: false,
      },
      sectors: [],
    };
  } catch (err) {
    okxErr = err;
    console.warn('markets:crypto okx fallback failed', err);
  }

  let cpErr: unknown;
  try {
    const tickers = await fetchJson<CoinPaprikaTicker[]>(paprikaUrl);
    if (!Array.isArray(tickers) || tickers.length === 0) throw new Error('Empty CoinPaprika tickers');
    const ranked = tickers
      .filter(t => typeof t.quotes?.USD?.market_cap === 'number' && t.quotes.USD.market_cap > 0)
      .sort((a, b) => (b.quotes?.USD?.market_cap ?? 0) - (a.quotes?.USD?.market_cap ?? 0) || (a.rank ?? 9999) - (b.rank ?? 9999))
      .slice(0, 50);
    if (ranked.length === 0) throw new Error('No ranked CoinPaprika USD tickers');

    const rows: MarketRow[] = ranked.map(t => {
      const usd = t.quotes?.USD;
      const sym = (stripOrTranslateCjk(t.symbol ?? '') || 'COIN').toUpperCase();
      const name = stripOrTranslateCjk(t.name ?? '') || sym;
      const label = `${name} (${sym})`;
      const id = stripOrTranslateCjk(t.id ?? '') || stableFallbackId('coin', t.id || sym);
      const price = usd?.price ?? NaN;
      const change24h = finiteOrNull(usd?.percent_change_24h);
      const volume = usd?.volume_24h ?? NaN;
      const marketCap = usd?.market_cap ?? NaN;
      const rawId = (t.id ?? '').trim();
      const icon =
        rawId && SAFE_COINPAPRIKA_ID_RE.test(rawId)
          ? `https://static.coinpaprika.com/coin/${encodeURIComponent(rawId)}/logo.png`
          : undefined;
      return {
        id,
        cells: [label, fmtPrice(price), fmtPct(change24h), fmtUsd(volume), fmtUsd(marketCap)],
        sortValues: [label, usdSort(price), change24h, usdSort(volume), usdSort(marketCap)],
        href: t.id ? `https://coinpaprika.com/coin/${encodeURIComponent(t.id)}` : undefined,
        ...(icon ? { icon } : {}),
      };
    });

    return {
      section: {
        id: 'crypto',
        title: 'Crypto Market',
        blurb: 'Top 50 cryptocurrencies by market cap (CoinPaprika fallback).',
        cols: ['Coin', 'Price', '24h', '24h volume', 'Market cap'],
        rows,
        source: 'CoinPaprika',
        sourceUrl: 'https://coinpaprika.com',
        fetchedAt: nowMs,
        stale: false,
      },
      sectors: [],
    };
  } catch (err) {
    cpErr = err;
    console.warn('markets:crypto coinpaprika fallback failed', err);
  }

  try {
    const tickers = await fetchJson<BinanceTicker[]>(binUrl);
    if (!Array.isArray(tickers) || tickers.length === 0) throw new Error('Empty Binance tickers');
    const usdt = tickers
      .filter(t => t.symbol.endsWith('USDT') && !t.symbol.endsWith('DOWNUSDT') && !t.symbol.endsWith('UPUSDT'))
      .map(t => ({
        rawBase: t.symbol.slice(0, -4),
        base: stripOrTranslateCjk(t.symbol.slice(0, -4)) || 'TOKEN',
        price: Number(t.lastPrice),
        change: Number(t.priceChangePercent),
        vol: Number(t.quoteVolume),
      }))
      .filter(t => Number.isFinite(t.vol) && t.vol > 0)
      .sort((a, b) => b.vol - a.vol)
      .slice(0, 50);

    return {
      section: {
        id: 'crypto',
        title: 'Crypto Market',
        blurb: 'Top 50 USDT spot pairs by 24h quote volume (Binance public fallback).',
        cols: ['Coin', 'Price', '24h', '24h volume', 'Pair'],
        rows: usdt.map(t => {
          const change = Number.isFinite(t.change) ? t.change : null;
          return {
            id: `${t.base}USDT`,
            cells: [t.base, fmtPrice(t.price), fmtPct(change), fmtUsd(t.vol), `${t.base}/USDT`],
            sortValues: [t.base, usdSort(t.price), change, usdSort(t.vol), `${t.base}/USDT`],
            href: `https://www.binance.com/en/trade/${encodeURIComponent(t.rawBase)}_USDT`,
          };
        }),
        source: 'Binance Vision',
        sourceUrl: 'https://data-api.binance.vision',
        fetchedAt: nowMs,
        stale: false,
      },
      sectors: [],
    };
  } catch (binErr) {
    throw new Error(
      `Crypto market fetch failed — CoinGecko: ${errorSummary(cgErr)}; CoinLore: ${errorSummary(clErr)}; OKX: ${errorSummary(okxErr)}; CoinPaprika: ${errorSummary(cpErr)}; Binance: ${errorSummary(binErr)}`,
    );
  }
}

/** Numeric sort anchor for USD-formatted cells; null mirrors fmtUsd's absent value. */
function usdSort(amount: number | string | null | undefined): number | null {
  const n = Number(amount ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Unix-ms anchor for an ISO date cell; null mirrors fmtIsoDate's "TBA". */
function isoDateSort(input?: string | null): number | null {
  if (!input) return null;
  const t = Date.parse(input);
  return Number.isNaN(t) ? null : t;
}

interface DexTokenEntry {
  url?: string;
  chainId?: string;
  tokenAddress?: string;
  icon?: string;
  description?: string;
  totalAmount?: number;
  amount?: number;
  links?: { type?: string; label?: string; url?: string }[];
}

function normalizeChainLabel(chainId?: string): string {
  if (!chainId) return 'Unknown';
  const cleaned = stripOrTranslateCjk(chainId);
  if (!cleaned) return 'Unknown';
  const map: Record<string, string> = {
    solana: 'Solana',
    ethereum: 'Ethereum',
    base: 'Base',
    bsc: 'BNB',
    arbitrum: 'Arbitrum',
    optimism: 'Optimism',
    polygon: 'Polygon',
    avalanche: 'Avalanche',
    sui: 'Sui',
    ton: 'TON',
    abstract: 'Abstract',
    sonic: 'Sonic',
  };
  return map[cleaned.toLowerCase()] ?? cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/** Pure row mapping for the DexScreener payload: the sort contract's seam. */
export function normalizeTrendingRows(items: DexTokenEntry[]): MarketRow[] {
  return items.map(it => {
    const chain = normalizeChainLabel(it.chainId);
    const cleanChainId = stripOrTranslateCjk(it.chainId ?? '') || chain.toLowerCase();
    const addr = stripOrTranslateCjk(it.tokenAddress ?? '');
    const shortAddr = addr.length > 10 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
    const boostCount = it.totalAmount ?? it.amount ?? 0;
    const extLink = it.links?.map(l => safeHttpUrl(l.url)).find((u): u is string => u !== null);
    const safeUrl = safeHttpUrl(it.url) ?? undefined;
    const icon = safeHttpsUrl(it.icon) ?? undefined;
    const cleanDesc = it.description ? stripOrTranslateCjk(it.description).replace(/\s+/g, ' ').trim() : '';
    const desc = cleanDesc ? truncateAtWordBoundary(cleanDesc, 96) : '';
    const tokenLabel = desc ? `${shortAddr} · ${desc}` : shortAddr;
    const links = extLink ?? safeUrl ?? '—';
    return {
      id: `${cleanChainId}:${addr.toLowerCase()}`,
      cells: [tokenLabel, chain, boostCount > 0 ? fmtInt(boostCount) : 'Profile', links],
      sortValues: [
        tokenLabel,
        chain,
        boostCount > 0 ? boostCount : null,
        links === '—' ? null : links,
      ],
      chain,
      href: safeUrl,
      ...(icon ? { icon } : {}),
    };
  });
}

interface CgTrendingCoin {
  id?: string;
  name?: string;
  symbol?: string;
  thumb?: string;
  data?: { price?: number; price_change_percentage_24h?: { usd?: number } };
}

async function fetchCoinGeckoTrendingSection(nowMs: number): Promise<MarketSection> {
  const payload = await fetchJson<{ coins?: { item?: CgTrendingCoin }[] }>(DEFAULT_URLS.coingeckoTrending);
  const rows: MarketRow[] = [];
  const entries = Array.isArray(payload?.coins) ? payload.coins : [];
  for (const entry of entries) {
    const coin = entry?.item;
    if (typeof coin?.id !== 'string' || !coin.id.trim()) continue;
    const name = typeof coin.name === 'string' ? stripOrTranslateCjk(coin.name) : '';
    const symbol = typeof coin.symbol === 'string' ? stripOrTranslateCjk(coin.symbol).toUpperCase() : '';
    if (!name && !symbol) continue;
    const label = name && symbol ? `${name} (${symbol})` : name || symbol;
    const price = usdSort(finiteOrNull(coin.data?.price));
    const change = finiteOrNull(coin.data?.price_change_percentage_24h?.usd);
    const icon = safeHttpsUrl(coin.thumb);
    rows.push({
      id: coin.id,
      cells: [label, fmtPrice(price ?? 0), fmtPct(change)],
      sortValues: [label, price, change],
      href: `https://www.coingecko.com/en/coins/${encodeURIComponent(coin.id)}`,
      ...(icon ? { icon } : {}),
    });
  }
  if (!rows.length) throw new Error('Empty CoinGecko trending feed');
  return {
    id: 'trending',
    title: 'Trending Tokens',
    blurb: 'Coins with the most CoinGecko searches in the last 24 hours.',
    cols: ['Token', 'Price', '24h'],
    rows,
    source: 'CoinGecko',
    sourceUrl: 'https://www.coingecko.com',
    fetchedAt: nowMs,
    stale: false,
  };
}

export async function fetchTrendingSection(nowMs = Date.now(), urls: MarketUrls = {}): Promise<MarketSection> {
  // Either DexScreener endpoint can supply rows for the current refresh.
  const results = await Promise.allSettled([
    fetchJson<DexTokenEntry[]>(urls.dexBoosts ?? DEFAULT_URLS.dexBoosts),
    fetchJson<DexTokenEntry[]>(urls.dexProfiles ?? DEFAULT_URLS.dexProfiles),
  ]);
  const entries = results.flatMap(result =>
    result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : [],
  );
  const merged = new Map<string, DexTokenEntry>();
  for (const entry of entries) {
    if (typeof entry?.chainId !== 'string' || !entry.chainId.trim() ||
        typeof entry.tokenAddress !== 'string' || !entry.tokenAddress.trim()) continue;
    const key = `${entry.chainId}:${entry.tokenAddress.toLowerCase()}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, entry);
    } else if ((entry.totalAmount ?? 0) > (prev.totalAmount ?? 0)) {
      merged.set(key, {
        ...entry,
        icon: entry.icon || prev.icon,
        description: entry.description || prev.description,
        links: entry.links?.length ? entry.links : prev.links,
        url: entry.url || prev.url,
      });
    } else if (
      (!prev.icon && entry.icon) ||
      (!prev.description && entry.description) ||
      (!prev.links?.length && entry.links?.length) ||
      (!prev.url && entry.url)
    ) {
      merged.set(key, {
        ...prev,
        icon: prev.icon || entry.icon,
        description: prev.description || entry.description,
        links: prev.links?.length ? prev.links : entry.links,
        url: prev.url || entry.url,
      });
    }
  }
  const items = [...merged.values()].slice(0, 30);
  if (items.length === 0) {
    try {
      return await fetchCoinGeckoTrendingSection(nowMs);
    } catch (err) {
      const dexErrors = results
        .filter(result => result.status === 'rejected')
        .map(result => errorSummary(result.reason));
      const dexFailure = dexErrors.join('; ') || 'Empty DexScreener feed';
      throw new Error(`${dexFailure}; ${errorSummary(err)}`);
    }
  }

  return {
    id: 'trending',
    title: 'Trending Tokens',
    blurb: 'Recently boosted and updated tokens across on-chain DEX pairs.',
    cols: ['Token', 'Chain', 'Boosts', 'Links'],
    rows: normalizeTrendingRows(items),
    source: 'DexScreener',
    sourceUrl: 'https://dexscreener.com',
    fetchedAt: nowMs,
    stale: false,
  };
}

export interface GithubSearchItem {
  full_name: string;
  description?: string | null;
  fork?: boolean;
  archived?: boolean;
  language: string | null;
  stargazers_count: number;
  pushed_at: string;
  html_url: string;
  owner?: {
    avatar_url?: string;
  };
}

interface GithubSearchResult {
  items?: GithubSearchItem[];
}

const GITHUB_SPAM_HIGH_CONFIDENCE_RE =
  /\b(?:how-to-(?:build|launch|start|create|configure|understand|prepare|get-started-with)-[a-z0-9-]*(?:arbitrage|mev|sniper|flash-?loan|trading|trade|defi)[a-z0-9-]*(?:bot|automation)|compile-and-deploy-arbitrage-bot|wallet-drainer|crypto-drainer|seed-phrase-(?:finder|generator|cracker)|private-key-(?:finder|cracker)|brute-force-wallet)\b/i;

const GITHUB_SPAM_LOW_STAR_BOT_RE =
  /\b(?:arbitrage[-_\s]*bot|mev[-_\s]*bot|sniper[-_\s]*bot|front-?run(?:ning)?[-_\s]*bot|sandwich[-_\s]*bot|flash-?loan[-_\s]*bot|volume[-_\s]*bot|copy[-_\s]*trading[-_\s]*bot|defi[-_\s]*trade[-_\s]*automation)\b/i;

const GITHUB_SPAM_BOT_STAR_EXEMPT = 10;

/** Filters out forks, archived repos, and spam/scam arbitrage-bot template farms. */
export function isSpamGithubRepo(repo: Pick<GithubSearchItem, 'full_name' | 'description' | 'fork' | 'archived' | 'stargazers_count'>): boolean {
  if (repo.fork || repo.archived) return true;
  const fullName = repo.full_name ?? '';
  const repoSlug = fullName.includes('/') ? fullName.slice(fullName.indexOf('/') + 1) : fullName;
  const text = repo.description ? `${repoSlug} ${repo.description}` : repoSlug;
  if (GITHUB_SPAM_HIGH_CONFIDENCE_RE.test(repoSlug) || GITHUB_SPAM_HIGH_CONFIDENCE_RE.test(text)) {
    return true;
  }
  const stars = typeof repo.stargazers_count === 'number' && Number.isFinite(repo.stargazers_count) ? repo.stargazers_count : 0;
  return stars < GITHUB_SPAM_BOT_STAR_EXEMPT && GITHUB_SPAM_LOW_STAR_BOT_RE.test(text);
}

export async function fetchGithubSection(nowMs = Date.now(), urls: MarketUrls = {}): Promise<MarketSection> {
  const since = new Date(nowMs - 30 * 86400_000).toISOString().slice(0, 10);
  const url =
    urls.github ??
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`(airdrop OR testnet OR sybil OR claimer) web3 fork:false archived:false stars:>=2 pushed:>${since}`)}&sort=updated&order=desc&per_page=60`;
  const body = await fetchJson<GithubSearchResult>(url);
  const items = (body.items ?? []).filter(repo => !isSpamGithubRepo(repo));
  if (items.length === 0) throw new Error('Empty GitHub search feed');

  const rows: MarketRow[] = items.slice(0, 30).map(repo => {
    const cleanName = stripOrTranslateCjk(repo.full_name ?? '') || stableFallbackId('repo', repo.full_name ?? '');
    const language = stripOrTranslateCjk(repo.language ?? '') || 'Unknown';
    const rawAvatar = repo.owner?.avatar_url;
    let icon: string | undefined;
    if (rawAvatar != null && rawAvatar !== '') {
      icon = safeHttpsUrl(rawAvatar) ?? undefined;
    } else {
      const owner = cleanName.split('/')[0]?.trim() ?? '';
      if (owner && SAFE_GH_OWNER_RE.test(owner)) {
        icon = `https://github.com/${encodeURIComponent(owner)}.png?size=64`;
      }
    }
    return {
      id: cleanName,
      cells: [
        cleanName,
        language,
        fmtInt(repo.stargazers_count),
        fmtIsoDate(repo.pushed_at),
      ],
      sortValues: [
        cleanName,
        language,
        repo.stargazers_count,
        isoDateSort(repo.pushed_at),
      ],
      href: safeHttpUrl(repo.html_url) ?? undefined,
      ...(icon ? { icon } : {}),
    };
  });

  return {
    id: 'github',
    title: 'GitHub Radar',
    blurb: 'Recently pushed public airdrop, testnet, and tooling repositories.',
    cols: ['Repo', 'Language', 'Stars', 'Updated'],
    rows,
    source: 'GitHub Search',
    sourceUrl: 'https://github.com/search',
    fetchedAt: nowMs,
    stale: false,
  };
}

interface LlamaProtocol {
  id?: number | string;
  slug?: string;
  name?: string;
  logo?: string;
  category?: string;
  chain?: string;
  chains?: string[];
  tvl?: number;
  change_1d?: number | null;
  change_7d?: number | null;
  url?: string;
}

export function normalizeDefiProtocols(raw: unknown, nowMs = Date.now()): MarketSection {
  if (!Array.isArray(raw)) throw new Error('Expected DefiLlama protocols array');
  const rows: MarketRow[] = (raw as LlamaProtocol[])
    .filter(p => p.name && p.category !== 'CEX' && typeof p.tvl === 'number' && p.tvl > 0)
    .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))
    .slice(0, 50)
    .map(p => {
      const rawChains = Array.isArray(p.chains) && p.chains.length > 0 ? p.chains : p.chain ? [p.chain] : [];
      const cleanedChains = [...new Set(rawChains.map(c => stripOrTranslateCjk(c)).filter(Boolean))];
      const chains = cleanedChains.length > 0 ? cleanedChains : ['Multi-Chain'];
      const chainLabel = chains.length > 2 ? `${chains[0]}, ${chains[1]} +${chains.length - 2}` : chains.join(', ');
      const cleanName = stripOrTranslateCjk(p.name ?? '') || 'Protocol';
      const cleanCategory = stripOrTranslateCjk(p.category ?? 'DeFi') || 'DeFi';
      const cleanSlug = p.slug ? stripOrTranslateCjk(p.slug) : '';
      const cleanId = p.id != null ? stripOrTranslateCjk(String(p.id)) : '';
      const icon =
        p.logo != null && p.logo !== ''
          ? safeHttpsUrl(p.logo) ?? undefined
          : cleanSlug
            ? llamaSlugIconUrl(cleanSlug)
            : undefined;
      return {
        // id must stay zero-CJK too: the p.name fallback can carry Han
        // (slug/id absent on some payloads) and then leaks into snapshots.
        id: cleanSlug || cleanId || stripOrTranslateCjk(p.name ?? '') || stableFallbackId('protocol', p.name ?? ''),
        cells: [
          cleanName,
          cleanCategory,
          chainLabel,
          fmtUsd(p.tvl ?? 0),
          fmtPct(p.change_1d),
          fmtPct(p.change_7d),
        ],
        sortValues: [
          cleanName,
          cleanCategory,
          chainLabel,
          p.tvl ?? null,
          p.change_1d ?? null,
          p.change_7d ?? null,
        ],
        chain: chains[0],
        chains,
        href: safeHttpUrl(p.url) ?? undefined,
        ...(icon ? { icon } : {}),
      };
    });

  return {
    id: 'defi',
    title: 'DeFi TVL',
    blurb: 'Top 50 decentralized protocols ranked by total value locked.',
    cols: ['Protocol', 'Category', 'Chains', 'TVL', '1d', '7d'],
    rows,
    source: 'DefiLlama',
    sourceUrl: 'https://defillama.com',
    fetchedAt: nowMs,
    stale: false,
  };
}

interface LlamaPool {
  pool?: string;
  symbol?: string;
  project?: string;
  chain?: string;
  tvlUsd?: number;
  apy?: number | null;
  ilRisk?: string | null;
  logo?: string;
  icon?: string;
}

interface LlamaPoolsPayload {
  data?: LlamaPool[];
}

function normalizeProtocolSlugKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const YIELD_SLUG_SUFFIX_RE = /-(?:v[1-9]|stake|staking|lending|finance|protocol|swap|dex|earn|vaults?|pools?)$/i;

/**
 * Cross-populates missing `MarketRow.icon` on DefiLlama yields rows from the
 * DeFi TVL protocols section by exact slug, normalized key, or base slug.
 */
export function enrichYieldRowIcons(
  yields: MarketSection,
  defi?: MarketSection | null,
): MarketSection {
  if (!defi?.rows?.length || !yields.rows?.length) return yields;

  const bySlug = new Map<string, string>();
  const byNorm = new Map<string, string>();
  for (const row of defi.rows) {
    const icon = safeHttpsUrl(row.icon);
    if (!icon) continue;
    if (row.id) {
      const slugLower = row.id.trim().toLowerCase();
      if (slugLower && !bySlug.has(slugLower)) bySlug.set(slugLower, icon);
      const normId = normalizeProtocolSlugKey(row.id);
      if (normId.length >= 2 && !byNorm.has(normId)) byNorm.set(normId, icon);
    }
    const name = row.cells?.[0];
    if (name) {
      const normName = normalizeProtocolSlugKey(name);
      if (normName.length >= 2 && !byNorm.has(normName)) byNorm.set(normName, icon);
    }
  }
  if (bySlug.size === 0 && byNorm.size === 0) return yields;

  let changed = false;
  const rows = yields.rows.map(row => {
    const existingIcon = safeHttpsUrl(row.icon);
    const existingIsFallback = Boolean(existingIcon && existingIcon.startsWith(LLAMA_ICON_FALLBACK_PREFIX));
    if (existingIcon && !existingIsFallback) return row;
    const project = (row.cells?.[1] ?? '').trim();
    if (!project) return row;
    const lower = project.toLowerCase();
    const norm = normalizeProtocolSlugKey(project);
    const baseSlug = lower.replace(YIELD_SLUG_SUFFIX_RE, '');
    const icon =
      bySlug.get(lower) ??
      byNorm.get(norm) ??
      (baseSlug.length >= 3 ? bySlug.get(baseSlug) ?? byNorm.get(normalizeProtocolSlugKey(baseSlug)) : undefined);
    if (!icon || icon === existingIcon) return row;
    if (existingIsFallback && icon.startsWith(LLAMA_ICON_FALLBACK_PREFIX)) return row;
    changed = true;
    return { ...row, icon };
  });

  return changed ? { ...yields, rows } : yields;
}

export function normalizeDefiYields(
  raw: unknown,
  nowMs = Date.now(),
  protocolIcons?: ReadonlyMap<string, string>,
): MarketSection {
  const payload = raw as LlamaPoolsPayload | null;
  const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(raw) ? (raw as LlamaPool[]) : null;
  if (!list) throw new Error('Expected DefiLlama yields payload');

  const rows: MarketRow[] = list
    .filter(p => p.symbol && p.project && typeof p.tvlUsd === 'number' && p.tvlUsd > 1_000_000)
    .sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))
    .slice(0, 50)
    .map(p => {
      const cleanSymbol = stripOrTranslateCjk(p.symbol ?? '') || 'Pool';
      const cleanProject = stripOrTranslateCjk(p.project ?? '') || 'Protocol';
      const chain = stripOrTranslateCjk(p.chain ?? '') || 'Multi-Chain';
      const cleanPool = p.pool ? stripOrTranslateCjk(p.pool) : '';
      const mappedIcon =
        protocolIcons?.get(cleanProject.toLowerCase()) ??
        protocolIcons?.get(normalizeProtocolSlugKey(cleanProject));
      const explicitLogo = p.logo ?? p.icon;
      const icon =
        explicitLogo != null && explicitLogo !== ''
          ? safeHttpsUrl(explicitLogo) ?? undefined
          : safeHttpsUrl(mappedIcon) ?? llamaSlugIconUrl(cleanProject);
      return {
        // DefiLlama's stable pool UUID; distinct pools of one protocol get
        // distinct ids. Fallback is a lossy slug only when the upstream omits
        // `pool` (should not happen on current API).
        id:
          cleanPool ||
          `${cleanProject.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${cleanSymbol}`,
        cells: [
          cleanSymbol,
          cleanProject,
          chain,
          fmtUsd(p.tvlUsd ?? 0),
          fmtPct(p.apy).replace(/^\+/, ''),
          p.ilRisk === 'yes' ? 'Yes' : p.ilRisk === 'no' ? 'No' : '—',
        ],
        sortValues: [
          cleanSymbol,
          cleanProject,
          chain,
          p.tvlUsd ?? null,
          p.apy ?? null,
          p.ilRisk === 'yes' ? 1 : p.ilRisk === 'no' ? 0 : null,
        ],
        chain,
        href: p.pool ? `https://defillama.com/yields/pool/${encodeURIComponent(p.pool)}` : undefined,
        ...(icon ? { icon } : {}),
      };
    });

  return {
    id: 'yields',
    title: 'Yields & Liquidity',
    blurb: 'Top 50 liquidity pools with > $1M TVL ranked by depth.',
    cols: ['Pool', 'Project', 'Chain', 'TVL', 'APY', 'IL risk'],
    rows,
    source: 'DefiLlama Yields',
    sourceUrl: 'https://defillama.com/yields',
    fetchedAt: nowMs,
    stale: false,
  };
}

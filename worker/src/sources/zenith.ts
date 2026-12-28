import { parseZenithExplorer, type ZenithTestnetSnapshot } from '../../../shared/zenith';
export const ZENITH_CHAIN_URL = 'https://explorer.testnet.zenith.network/api?module=proxy&action=eth_chainId';
export const ZENITH_BLOCKS_URL = 'https://explorer.testnet.zenith.network/api/blocks?chain=evm&page=1&pageSize=1';

/** Two fixed, keyless GETs per scheduled sample. Never invoked by public GETs. */
export async function fetchZenithTestnet(now: number, fetchImpl: typeof fetch = fetch): Promise<ZenithTestnetSnapshot> {
  const signal = AbortSignal.timeout(10_000);
  const get = async (url: string) => {
    // Do not follow redirects; manual mode is supported at our Worker compatibility date.
    const res = await fetchImpl(url, { signal, redirect: 'manual', headers: { Accept: 'application/json' } });
    if (res.redirected || !res.ok) throw new Error('Zenith explorer HTTP ' + res.status);
    return res.json();
  };
  const [chain, blocks] = await Promise.all([get(ZENITH_CHAIN_URL), get(ZENITH_BLOCKS_URL)]);
  const snapshot = parseZenithExplorer(chain, blocks, now);
  if (!snapshot) throw new Error('Zenith testnet identity or block payload invalid');
  return snapshot;
}

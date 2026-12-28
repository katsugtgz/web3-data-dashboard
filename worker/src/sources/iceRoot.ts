import {
  ICEROOT_TESTNET_API_URL,
  parseIceRootNetworkStatus,
  type IceRootTestnetSnapshot,
} from '../../../shared/iceRoot';

export async function fetchIceRootTestnet(
  nowMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<IceRootTestnetSnapshot> {
  // This documented Node API route is a query despite its POST HTTP method.
  const res = await fetchImpl(ICEROOT_TESTNET_API_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ network_identifier: { blockchain: 'iceroot', network: 'testnet' } }),
    // Do not follow redirects; the Worker runtime requires manual mode at our compatibility date.
    redirect: 'manual',
    signal: AbortSignal.timeout(8_000),
  });
  if (res.redirected || !res.ok) {
    throw new Error(`IceRoot testnet status fetch failed: HTTP ${res.status}`);
  }
  const snapshot = parseIceRootNetworkStatus(await res.json(), nowMs);
  if (snapshot === null) throw new Error('IceRoot testnet status failed schema or chain identity validation');
  return snapshot;
}

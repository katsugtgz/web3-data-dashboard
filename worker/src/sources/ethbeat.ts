import {
  ETHBEAT_BASE_API_URL,
  parseEthbeatProjectPayload,
  type EthbeatProjectSnapshot,
} from '../../../shared/ethbeat';

export async function fetchEthbeatBase(
  url = ETHBEAT_BASE_API_URL,
  nowMs = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<EthbeatProjectSnapshot> {
  const res = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'web3-radar-worker/1.0',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`ETHBEAT Base fetch failed: HTTP ${res.status}`);
  }
  const raw = await res.json();
  const parsed = parseEthbeatProjectPayload(raw, nowMs, url);
  if (!parsed) {
    throw new Error('ETHBEAT Base payload missing required stage/review/timestamp fields');
  }
  return parsed;
}

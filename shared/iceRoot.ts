/** Keyless, read-only Heartwood node status, independent of indexer event cursors. */
export const ICEROOT_TESTNET_API_URL = 'https://api-testnet.iceroot.com/api/network/status';
export const ICEROOT_TESTNET_SOURCE_URL = 'https://docs.iceroot.com/network/status/';
export const ICEROOT_TESTNET_SNAPSHOT_KEY = 'meta:iceroot:testnet';
export const ICEROOT_TESTNET_CHAIN_ID = 17_668;
export const ICEROOT_TESTNET_GENESIS_HASH = '355df584875be7a1f2d5c581afc3e6cb161e70fc9ea114922336139c16a9f454';
export const ICEROOT_DAILY_REFRESH_MS = 24 * 3_600_000;
const CLOCK_TOLERANCE_MS = 5 * 60_000;
const CHECK_STALE_AFTER_MS = ICEROOT_DAILY_REFRESH_MS + 2 * 3_600_000;
const MAX_TIP_AGE_AT_CHECK_MS = 3_600_000;
const TESTNET_LAUNCH_MS = Date.UTC(2026, 11, 11, 18);

export interface IceRootTestnetSnapshot {
  chainId: typeof ICEROOT_TESTNET_CHAIN_ID;
  protocolVersion: number;
  /** The responding public node's release, not an assertion about other nodes. */
  release: string;
  genesisHeight: 1;
  genesisHash: typeof ICEROOT_TESTNET_GENESIS_HASH;
  tipHeight: number;
  tipHash: string;
  finalizedHeight: number;
  blockTimestamp: number;
  fetchedAt: number;
  /** Reported by the sampled node; not evidence of current network health. */
  nodeSynced: boolean;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function timestamp(value: unknown): value is number {
  return natural(value) && value >= TESTNET_LAUNCH_MS && value <= 8_640_000_000_000_000;
}

function hash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

/** Validate and project cached/served JSON too; do not forward unspecified fields. */
export function parseIceRootTestnetSnapshot(raw: unknown): IceRootTestnetSnapshot | null {
  const row = object(raw);
  if (!row) return null;
  const {
    chainId, protocolVersion, release, genesisHeight, genesisHash, tipHeight,
    tipHash, finalizedHeight, blockTimestamp, fetchedAt, nodeSynced,
  } = row;
  if (
    chainId !== ICEROOT_TESTNET_CHAIN_ID || genesisHeight !== 1 || genesisHash !== ICEROOT_TESTNET_GENESIS_HASH
    || !natural(protocolVersion) || protocolVersion === 0
    || typeof release !== 'string' || !/^v\d{1,5}\.\d{1,5}\.\d{1,5}-testnet\.\d{1,5}$/.test(release)
    || !natural(tipHeight) || tipHeight < genesisHeight || !hash(tipHash)
    || (tipHeight === genesisHeight) !== (tipHash === genesisHash)
    || !natural(finalizedHeight) || finalizedHeight < genesisHeight || finalizedHeight > tipHeight
    || !timestamp(blockTimestamp) || !timestamp(fetchedAt) || blockTimestamp - fetchedAt > CLOCK_TOLERANCE_MS
    || typeof nodeSynced !== 'boolean'
  ) {
    return null;
  }
  return {
    chainId, protocolVersion, release, genesisHeight, genesisHash, tipHeight, tipHash,
    finalizedHeight, blockTimestamp, fetchedAt, nodeSynced,
  };
}

/** Parse the node's /network/status wire shape, not the explorer's indexer cursor schema. */
export function parseIceRootNetworkStatus(raw: unknown, fetchedAt: number): IceRootTestnetSnapshot | null {
  const data = object(raw);
  const tip = object(data?.current_block_identifier);
  const genesis = object(data?.genesis_block_identifier);
  const metadata = object(data?.metadata);
  const sync = object(data?.sync_status);
  if (!tip || !genesis || !metadata || !sync || sync.current_index !== tip.index) return null;
  return parseIceRootTestnetSnapshot({
    chainId: metadata.chain_id,
    protocolVersion: metadata.protocol_version,
    release: metadata.release,
    genesisHeight: genesis.index,
    genesisHash: genesis.hash,
    tipHeight: tip.index,
    tipHash: tip.hash,
    finalizedHeight: metadata.finalized_height,
    blockTimestamp: data?.current_block_timestamp,
    fetchedAt,
    nodeSynced: sync.synced,
  });
}

export function describeIceRootSample(
  sample: IceRootTestnetSnapshot,
  refreshFailed: boolean,
  nowMs: number,
): string {
  if (refreshFailed) return 'Refresh failed; last valid sample';
  if (sample.fetchedAt - nowMs > CLOCK_TOLERANCE_MS) return 'Sample time is ahead of this clock';
  if (nowMs - sample.fetchedAt > CHECK_STALE_AFTER_MS) return 'Stale sample';
  if (!sample.nodeSynced) return 'Node reported it was not synced';
  if (sample.fetchedAt - sample.blockTimestamp > MAX_TIP_AGE_AT_CHECK_MS) return 'Tip was old when sampled';
  return 'Daily sample';
}

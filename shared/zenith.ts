/** Heights and observation clocks refer ONLY to the post-migration Canton testnet. */
export const ZENITH_TESTNET_CHAIN_ID = 936486;
export const ZENITH_TESTNET_SNAPSHOT_KEY = 'meta:zenith:canton-testnet';
export const ZENITH_MIGRATION_DAY = Date.UTC(2026, 11, 21);
export const DAILY_SAMPLE_MS = 86_400_000;

export interface ZenithTestnetSnapshot {
  chainId: typeof ZENITH_TESTNET_CHAIN_ID;
  blockNumber: number;
  blockHash: string;
  blockTimestamp: number; // Unix ms from the explorer, not the time of our GET.
  fetchedAt: number;      // Unix ms when the Worker sampled the explorer.
}
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export function parseZenithTestnetSnapshot(v: unknown, now = Date.now()): ZenithTestnetSnapshot | null {
  if (!plain(v) || v.chainId !== ZENITH_TESTNET_CHAIN_ID || !int(v.blockNumber) || v.blockNumber < 0 ||
      typeof v.blockHash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(v.blockHash) ||
      !int(v.fetchedAt) || v.fetchedAt < ZENITH_MIGRATION_DAY || v.fetchedAt > now + 60_000 ||
      !int(v.blockTimestamp) || v.blockTimestamp < ZENITH_MIGRATION_DAY || v.blockTimestamp > v.fetchedAt + 60_000) return null;
  return {chainId: ZENITH_TESTNET_CHAIN_ID, blockNumber: v.blockNumber, blockHash: v.blockHash,
    blockTimestamp: v.blockTimestamp, fetchedAt: v.fetchedAt};
}
export function parseZenithExplorer(chain: unknown, blocks: unknown, now: number): ZenithTestnetSnapshot | null {
  if (!plain(chain) || chain.jsonrpc !== '2.0' || chain.error != null || typeof chain.result !== 'string' ||
      !/^0x[0-9a-f]{1,12}$/i.test(chain.result) || parseInt(chain.result, 16) !== ZENITH_TESTNET_CHAIN_ID ||
      !plain(blocks) || blocks.error != null || blocks.success === false || !Array.isArray(blocks.data) || blocks.data.length !== 1) return null;
  const block: unknown = blocks.data[0];
  if (!plain(block) || typeof block.blockNumber !== 'string' || !/^(0|[1-9][0-9]{0,15})$/.test(block.blockNumber) ||
      typeof block.timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(block.timestamp)) return null;
  const ms = Date.parse(block.timestamp);
  const canonical = block.timestamp.includes('.') ? block.timestamp : block.timestamp.replace('Z', '.000Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== canonical) return null;
  return parseZenithTestnetSnapshot({chainId: ZENITH_TESTNET_CHAIN_ID, blockNumber: Number(block.blockNumber),
    blockHash: block.blockHash, blockTimestamp: ms, fetchedAt: now}, now);
}
export function zenithSampleState(snapshot: ZenithTestnetSnapshot | null, refreshFailed: boolean, now = Date.now()): string {
  if (!snapshot) return refreshFailed ? 'Sample unavailable' : 'No sample yet';
  if (refreshFailed) return 'Last good sample · refresh failed';
  if (now - snapshot.fetchedAt >= DAILY_SAMPLE_MS + 2 * 3_600_000) return 'Stale daily sample';
  if (snapshot.fetchedAt - snapshot.blockTimestamp >= 3_600_000) return 'Explorer tip lagged at sampling';
  return 'Daily sample';
}

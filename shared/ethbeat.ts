/**
 * ETHBEAT L2 project metadata pilot (Base).
 *
 * Keeps ETHBEAT TVS (Total Value Secured) explicitly separate from DefiLlama
 * TVL shown in Markets. All upstream fields are validated and normalized before
 * reaching the Worker cache or UI.
 */

export const ETHBEAT_BASE_API_URL = 'https://api.ethbeat.org/v1/project/base';
export const ETHBEAT_DOCS_URL = 'https://api.ethbeat.org/docs/';
export const ETHBEAT_BASE_SNAPSHOT_KEY = 'meta:ethbeat:base';
export const ETHBEAT_DAILY_REFRESH_MS = 24 * 3_600_000;

export interface EthbeatProjectSnapshot {
  id: string;
  name: string;
  layer: string;
  type: string;
  hostChain: string;
  stage: string;
  isUnderReview: boolean;
  /** ETHBEAT Total Value Secured (USD), distinct from DefiLlama TVL. */
  tvsUsd: number | null;
  tvsChange7d: number | null;
  /** Unix timestamp (ms) of the ETHBEAT data snapshot. */
  dataTimestamp: number;
  /** Unix timestamp (ms) when the snapshot was fetched/cached. */
  fetchedAt: number;
  sourceUrl: string;
  docsUrl: string;
}

/**
 * Reviewed static fallback for offline/GitHub Pages mode and before the first
 * daily Worker cache fill. Verified against api.ethbeat.org/v1/project/base on 2026-12-21.
 */
export const ETHBEAT_BASE_FALLBACK: EthbeatProjectSnapshot = {
  id: 'base',
  name: 'Base Chain',
  layer: 'layer2',
  type: 'Optimistic Rollup',
  hostChain: 'Ethereum',
  stage: 'Stage 1',
  isUnderReview: false,
  tvsUsd: 12_721_946_331.2,
  tvsChange7d: 0.0452,
  dataTimestamp: 1_797_850_800_000,
  fetchedAt: Date.UTC(2026, 11, 21, 11, 0, 0),
  sourceUrl: ETHBEAT_BASE_API_URL,
  docsUrl: ETHBEAT_DOCS_URL,
};

function asTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeTimestampMs(raw: unknown): number | null {
  const num = asFiniteNumber(raw);
  if (num === null || num <= 0) return null;
  // ETHBEAT returns Unix seconds (e.g. 1797850800); normalize to ms.
  return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
}

/**
 * Parses and validates an upstream `/v1/project/:id` JSON payload from ETHBEAT.
 * Returns `null` when required fields (id, name, stage, isUnderReview, data timestamp) are missing.
 */
export function parseEthbeatProjectPayload(
  raw: unknown,
  fetchedAt: number,
  sourceUrl = ETHBEAT_BASE_API_URL,
): EthbeatProjectSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id = asTrimmedString(obj.id);
  const name = asTrimmedString(obj.name);
  const stage = asTrimmedString(obj.stage);
  if (!id || !name || !stage || typeof obj.isUnderReview !== 'boolean') return null;

  const tvsObj = obj.tvs && typeof obj.tvs === 'object' && !Array.isArray(obj.tvs)
    ? (obj.tvs as Record<string, unknown>)
    : null;
  const breakdown = tvsObj?.breakdown && typeof tvsObj.breakdown === 'object' && !Array.isArray(tvsObj.breakdown)
    ? (tvsObj.breakdown as Record<string, unknown>)
    : null;

  const dataTimestamp = normalizeTimestampMs(tvsObj?.timestamp ?? obj.timestamp);
  if (dataTimestamp === null) return null;

  const tvsUsd = asFiniteNumber(breakdown?.total);
  const tvsChange7d = asFiniteNumber(tvsObj?.change7d);

  return {
    id,
    name,
    layer: asTrimmedString(obj.layer) ?? 'layer2',
    type: asTrimmedString(obj.type) ?? 'Rollup',
    hostChain: asTrimmedString(obj.hostChain) ?? 'Ethereum',
    stage,
    isUnderReview: obj.isUnderReview,
    tvsUsd: tvsUsd !== null && tvsUsd >= 0 ? tvsUsd : null,
    tvsChange7d,
    dataTimestamp,
    fetchedAt,
    sourceUrl,
    docsUrl: ETHBEAT_DOCS_URL,
  };
}

/** Formats ETHBEAT Total Value Secured (TVS) in compact USD without conflating it with DefiLlama TVL. */
export function formatEthbeatTvs(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd) || usd < 0) return 'N/A';
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`;
  if (usd >= 1e3) return `$${(usd / 1e3).toFixed(1)}K`;
  return `$${Math.round(usd)}`;
}

/** Formats an ETHBEAT snapshot timestamp in UTC ISO date-time (`YYYY-MM-DD HH:MM UTC`). */
export function formatEthbeatTimestamp(tsMs: number): string {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return 'Unknown';
  const iso = new Date(tsMs).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

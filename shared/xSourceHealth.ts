// Stable bit positions persisted on the existing sources row. Append only; never reorder.
export const X_FAILURE_REASONS = [
  'empty', 'stale', 'stale_evidence', 'rate_limited', 'upstream_http', 'timeout',
  'transport', 'processing', 'http_401', 'http_403', 'upstream_5xx', 'invalid_payload',
  'parser_rejected',
] as const;

export type XFailureReason = (typeof X_FAILURE_REASONS)[number];

export function encodeXFailureMask(reasons: readonly XFailureReason[]): number {
  let mask = 0;
  for (const reason of reasons) {
    const index = X_FAILURE_REASONS.indexOf(reason);
    if (index >= 0) mask |= 1 << index;
  }
  return mask;
}

/** Null means unknown/unrecorded. No arbitrary database strings can enter the public response. */
export function decodeXFailureMask(mask: unknown): XFailureReason[] | null {
  if (typeof mask !== 'number' || !Number.isInteger(mask) || mask < 0 ||
      mask >= 2 ** X_FAILURE_REASONS.length) return null;
  return X_FAILURE_REASONS.filter((_, index) => Boolean(mask & (1 << index)));
}

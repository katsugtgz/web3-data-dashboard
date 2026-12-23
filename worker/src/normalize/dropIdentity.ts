// Reviewed public announcement: https://x.com/variational_io/status/2127836109665353740
// SHA-1 of event:variational:genesis-airdrop-registration:2026-12-01 (existing public ID format).
export const VAR_REGISTRATION_ID = '968572fb5a3ad80481e64f9ee45339e3154c7c80';
// Reviewed co-hosted event: https://t.me/infomindao/42475 (rally.fun/leaderboards/events/genlayer-4w).
// Rally only hosts it; the GEN reward is GenLayer's, so it must not fold into Rally's own card.
// SHA-1 of event:genlayer:rally-leaderboard:2026-12-22.
export const GENLAYER_RALLY_ID = '7ea263a0b22c8061f49a75a6b04a14f4b1837ce4';
const START = Date.parse('2026-12-01T00:00:00Z');
const END = Date.parse('2027-02-27T00:00:00Z');

export function observedDropIdentity(text: string, postedAt?: number, projectDomain?: string): { project: string; eventId?: string } | undefined {
  if (!projectDomain && /\bqyro\s*labs(?:ofc)?\b/i.test(text) && /\$QYRO\b/i.test(text)) return { project: 'Qyro Labs' };
  if (projectDomain === 'rally.fun' && /^\W*GenLayer\s+x\s+Rally\b[^\n]*\bleaderboard\b/iu.test(text)) {
    return { project: 'GenLayer', eventId: GENLAYER_RALLY_ID };
  }
  // Quest hosts are never the project: "Arkada Quest - X1 EcoChain: ..." belongs to X1 EcoChain.
  const hosted = !projectDomain && /^\W*Arkada\s+Quest\s*[-\u2013\u2014|]\s*([A-Za-z0-9][A-Za-z0-9 .&'-]{1,38}):/u.exec(text);
  if (hosted) return { project: hosted[1].trim() };
  if (postedAt === undefined || !(postedAt >= START && postedAt < END)) return;
  // Never attach an unrelated destination to the reviewed event, even if
  // the source repeats the official copy verbatim. No URL or an opaque social
  // link may corroborate wording but never becomes a trusted destination.
  if (projectDomain && projectDomain !== 'variational.io') return;
  // Require an issuer performing the action, a source describing the act of
  // signing this issuer's terms, or the issuer's distinctive program phrase.
  const variational = /\bvariational(?:_io)?\b\s*(?:has\s+)?(?:officially\s+)?(?:opened|published|launched)\b/i.test(text)
    || /\bsign\s+variational(?:'s)?\s+terms\b/i.test(text)
    || /(?:^|[.!?\n]\s*)the\s+VAR\s+airdrop\s+program\s+terms\b/i.test(text);
  if (/\b(?:unlike|compared (?:with|to)|not|never|denies|denied|fake|hoax)\b[^.!?\n]{0,60}\b(?:variational|registration|terms|airdrop|open(?:ed)?)\b/i.test(text)) return;
  const terms = /\b(?:terms\s*(?:and|&)\s*conditions|t\s*&\s*c)\b/i.test(text);
  // Both issuer/product and registration semantics required; a ticker, Omni,
  // or unrelated terms notice alone must never pin a post to this campaign.
  if (/\b(?:season|epoch|series|round)\s*#?\d+\b/i.test(text)) return;
  if (terms && /\bairdrop\b/i.test(text) && /\b(?:omni\s+app|airdrop\s+registration)\b/i.test(text)
      && variational) {
    return { project: 'Variational', eventId: VAR_REGISTRATION_ID };
  }
}

// Reviewed public announcement: https://x.com/variational_io/status/2127836109665353740
// SHA-1 of event:variational:genesis-airdrop-registration:2026-12-01 (existing public ID format).
export const VAR_REGISTRATION_ID = '968572fb5a3ad80481e64f9ee45339e3154c7c80';
const START = Date.parse('2026-12-01T00:00:00Z');
const END = Date.parse('2027-02-27T00:00:00Z');

export function observedDropIdentity(text: string, postedAt?: number, projectDomain?: string): { project: string; eventId?: string } | undefined {
  if (/\bqyro\s*labs(?:ofc)?\b/i.test(text) && /\$QYRO\b/i.test(text)) return { project: 'Qyro Labs' };
  if (postedAt === undefined || !(postedAt >= START && postedAt < END)) return;
  // Never attach an unrelated destination to the reviewed event, even if
  // the source repeats the official copy verbatim. No URL or an opaque social
  // link may corroborate wording but never becomes a trusted destination.
  if (projectDomain && projectDomain !== 'variational.io') return;
  const variational = /\bvariational(?:_io)?\b/i.test(text);
  const terms = /\b(?:terms\s*(?:and|&)\s*conditions|t\s*&\s*c)\b/i.test(text);
  // Both issuer/product and registration semantics required; a ticker, Omni,
  // or unrelated terms notice alone must never pin a post to this campaign.
  if (/\b(?:season|epoch|series|round)\s*#?\d+\b/i.test(text)) return;
  if (terms && /\bairdrop\b/i.test(text) && /\b(?:omni\s+app|airdrop\s+registration)\b/i.test(text)
      && (variational || /\bVAR\s+airdrop\s+program\s+terms\b/i.test(text))) {
    return { project: 'Variational', eventId: VAR_REGISTRATION_ID };
  }
}

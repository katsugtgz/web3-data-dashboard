import type { FeedItem } from './types';

/** A quantity is not a project name unless a separate explicit title proves it. */
export function isNumericQuantityLabel(name: string): boolean {
  return /^\d+(?:[.,]\d+)?(?:\s+(?:thousand|million|billion|trillion|percent|tokens?|points?))?$/i.test(name.trim());
}

export type TokenomicsAllocationEvidence = { issuer: string; ticker: string; allocation: string };

/**
 * Narrow, literal source evidence, not entity inference. The headline must
 * identify the issuer AND a matching ticker before "Tokenomics & TGE Schedule",
 * and state a single affirmative labeled airdrop percentage. Bounded to the
 * opening 2 KiB; no lookups/links, no name guesses from unrelated token mentions.
 */
export function tokenomicsAllocationEvidence(raw: string): TokenomicsAllocationEvidence | undefined {
  const text = raw.slice(0, 2048);
  const title = /^[^A-Za-z0-9]{0,12}([A-Z][A-Za-z0-9.-]{2,30})\s+\$?([A-Z][A-Z0-9]{2,9})\s+[Tt]okenomics\s+(?:&|[Aa][Nn][Dd])\s+TGE\s+[Ss]chedule\b/u.exec(text);
  if (!title) return undefined;
  const issuer = title[1]!, ticker = title[2]!;
  // Require visibly matching prefix evidence (e.g. Variational / VAR).
  if (!issuer.toUpperCase().startsWith(ticker)) return undefined;
  const allocations = [...text.matchAll(/\bAirdrop\s*:\s*(\d{1,3})\s*%/gi)];
  if (allocations.length !== 1 || Number(allocations[0]![1]) > 100) return undefined;
  return { issuer, ticker, allocation: allocations[0]![1]! };
}

/** A bounded, idempotent presentation-only repair for previously materialized
 * rows. Never overwrite a domain, ticker, actionable link or model-authored
 * summary, mutate original evidence, change identity/score, or merge rows.
 */
export function repairLegacyNumericProjectTitle(item: FeedItem): FeedItem {
  if (item.summarySource !== 'rule' || item.domain || item.ticker || !Array.isArray(item.links) || item.links.length !== 0 ||
      !item.sources?.length || typeof item.summary !== 'string' || item.summary.length > 1200 || !/^\d{1,3}$/.test(item.project)) return item;
  const evidence = tokenomicsAllocationEvidence(item.summary);
  if (!evidence || evidence.allocation !== item.project) return item;
  return {...item, project:evidence.issuer};
}

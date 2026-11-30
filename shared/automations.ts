/**
 * Editorial directory of agent automations that pair with curated airdrop cards.
 * Read-only facts: what the automation does, what it needs, where its SKILL.md lives.
 * Not a task contract: these skills run real (testnet) transactions, so they are
 * deliberately outside data/tasks/* whose contract is live-read-only.
 */

export const GIWA_LOOP_SKILL_URL =
  'https://github.com/katsugtgz/web3-data-dashboard/blob/master/skills/giwater-loop/SKILL.md';

export interface Automation {
  id: string;
  name: string;
  summary: string;
  caveat: string;
  skillUrl: string;
  /** Curated card ids this automation covers. */
  cardIds: readonly string[];
}

export const AUTOMATIONS: readonly Automation[] = [
  {
    id: 'giwater-loop',
    name: 'giwater-loop',
    summary:
      'Deterministic agent skill for the GIWA Sepolia routine: random-token swap, earn-vault deposit, LP fee claim and withdraw, gacha pack, daily faucet, with an on-chain check (RPC nonce + explorer counts) every run.',
    caveat:
      'Runs real transactions on a logged-in browser profile using testnet assets only. Needs a one-time Google login for the UP.ID wallet; the site AI assistant is never used.',
    skillUrl: GIWA_LOOP_SKILL_URL,
    cardIds: ['asso7878:giwa~5e528b9d'],
  },
];

/** The automation bound to a curated card id, or null. */
export function automationForCard(cardId?: string | null): Automation | null {
  if (!cardId) return null;
  return AUTOMATIONS.find(a => a.cardIds.includes(cardId)) ?? null;
}

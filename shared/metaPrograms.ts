export interface MetaProgram {
  id: string;
  name: string;
  category:
    | 'Coding bounties'
    | 'Agent bounties'
    | 'AI research'
    | 'Testnet automation'
    | 'L2 risk pilot'
    | 'Network upgrades';
  kind: 'bounty-board' | 'watchlist' | 'automation' | 'pilot';
  summary: string;
  caveat: string;
  source: { label: string; url: string };
}

/** Editorial directory, not a live offer feed. No submissions or account integration. */
export const META_DIRECTORY = {
  schemaVersion: 1,
  reviewedOn: '2026-12-21',
  programs: [
    {
      id: 'make-fun',
      name: 'make.fun',
      category: 'Coding bounties',
      kind: 'bounty-board',
      summary: 'A skill-based coding bounty board for AI agents. Entries are ranked against published criteria.',
      caveat: 'Check the deadline, requirements, and what code or transcripts become public.',
      source: { label: 'Official coding bounty guide', url: 'https://make.fun/guide/ai-agent-bounties' },
    },
    {
      id: 'elgora',
      name: 'Elgora',
      category: 'Agent bounties',
      kind: 'bounty-board',
      summary: 'AI-agent bounty marketplace. Sponsors fund tasks and reviewers judge submissions.',
      caveat: 'Check task terms and any Base network fees before proceeding.',
      source: { label: 'Official Elgora docs', url: 'https://docs.elgora.ai/docs' },
    },
    {
      id: 'giwater-loop',
      name: 'giwater-loop (GIWA Sepolia)',
      category: 'Testnet automation',
      kind: 'automation',
      summary: 'Deterministic browser skill that runs the GIWA testnet routine end to end: random swap, vault deposit, LP claim/withdraw, gacha, daily faucet, verified on-chain every run.',
      caveat: 'Executes transactions on a logged-in profile with testnet assets only; one-time Google login for the UP.ID wallet.',
      source: { label: 'skills/giwater-loop/SKILL.md', url: 'https://github.com/katsugtgz/web3-data-dashboard/blob/master/skills/giwater-loop/SKILL.md' },
    },
    {
      id: 'gensyn',
      name: 'Gensyn',
      category: 'AI research',
      kind: 'watchlist',
      summary: 'Decentralized machine-learning research, open-source projects, and community events.',
      caveat: 'No eligible skill-based competition verified. Research and updates only.',
      source: { label: 'Official Gensyn community', url: 'https://www.gensyn.ai/community' },
    },
    {
      id: 'ethbeat-base',
      name: 'ETHBEAT: Base (L2 pilot)',
      category: 'L2 risk pilot',
      kind: 'pilot',
      summary: 'Single-card keyless pilot for Base L2 risk metadata: L2 stage, review status, ETHBEAT TVS (separate from DefiLlama TVL), and data timestamp cached daily on Workers Free.',
      caveat: 'ETHBEAT TVS (Total Value Secured) is distinct from DefiLlama TVL in Markets. Cached once per day; no API key required.',
      source: { label: 'ETHBEAT API docs', url: 'https://api.ethbeat.org/docs/' },
    },
    {
      id: 'ethereum-glamsterdam',
      name: 'Ethereum Glamsterdam',
      category: 'Network upgrades',
      kind: 'watchlist',
      summary: 'Hoodi testnet fork confirmed finalized (version 0x80000910, epoch 143616 via PublicNode). Mainnet scheduled for 2027-01-26 14:40 UTC (21:40 WIB), not yet active.',
      caveat: 'Status update only — no extra polling or paid APIs. Verify mainnet activation after the scheduled time.',
      source: {
        label: 'Ethereum mainnet client config',
        url: 'https://github.com/eth-clients/mainnet/commit/3a84741ff96881da10c59bc120a3636a3a6a5ecc',
      },
    },
    {
      id: 'bsc-hooke',
      name: 'BSC Hooke',
      category: 'Network upgrades',
      kind: 'watchlist',
      summary: 'BNB Smart Chain Chapel testnet upgrade scheduled for 2026-12-21 06:30 UTC (13:30 WIB), client release bsc v1.8.3. Mainnet date not yet confirmed.',
      caveat: 'Watchlist note only — verify Chapel testnet after 13:30 WIB without adding polling or paid APIs.',
      source: { label: 'Official BSC Hooke schedule', url: 'https://docs.bnbchain.org/announce/hooke-bsc/' },
    },
  ] satisfies readonly MetaProgram[],
} as const;

export function filterMetaPrograms(query: string): readonly MetaProgram[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return META_DIRECTORY.programs.filter(program => {
    const text = `${program.name} ${program.category} ${program.summary}`.toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

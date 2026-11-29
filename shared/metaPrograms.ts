export interface MetaProgram {
  id: string;
  name: string;
  category: 'Coding bounties' | 'Agent bounties' | 'AI research';
  kind: 'bounty-board' | 'watchlist';
  summary: string;
  caveat: string;
  source: { label: string; url: string };
}

/** Editorial directory, not a live offer feed. No submissions or account integration. */
export const META_DIRECTORY = {
  schemaVersion: 1,
  reviewedOn: '2026-11-29',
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
      id: 'gensyn',
      name: 'Gensyn',
      category: 'AI research',
      kind: 'watchlist',
      summary: 'Decentralized machine-learning research, open-source projects, and community events.',
      caveat: 'No eligible skill-based competition verified. Research and updates only.',
      source: { label: 'Official Gensyn community', url: 'https://www.gensyn.ai/community' },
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

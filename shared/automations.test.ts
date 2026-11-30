import { describe, expect, it } from 'bun:test';
import { AUTOMATIONS, automationForCard, GIWA_LOOP_SKILL_URL } from './automations';
import { META_DIRECTORY } from './metaPrograms';

describe('automation directory', () => {
  it('binds giwater-loop to the curated GIWA card id', () => {
    expect(automationForCard('asso7878:giwa~5e528b9d')?.id).toBe('giwater-loop');
    expect(automationForCard('unknown-card')).toBeNull();
    expect(automationForCard(null)).toBeNull();
  });

  it('points every automation at a committed SKILL.md in this repo', () => {
    for (const a of AUTOMATIONS) {
      expect(a.skillUrl).toMatch(/^https:\/\/github\.com\/katsugtgz\/web3-data-dashboard\/blob\/.+\/SKILL\.md$/);
      expect(a.caveat.length).toBeGreaterThan(0);
    }
    expect(GIWA_LOOP_SKILL_URL).toContain('giwater-loop');
  });

  it('is mirrored in the Meta directory', () => {
    const entry = META_DIRECTORY.programs.find(p => p.id === 'giwater-loop');
    expect(entry?.category).toBe('Testnet automation');
    expect(entry?.source.url).toBe(GIWA_LOOP_SKILL_URL);
  });
});

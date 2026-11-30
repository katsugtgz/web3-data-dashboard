import { describe, expect, test } from 'bun:test';
import { isGamblingTaskUrl } from './gamblingFilter';
import { filterMetaPrograms, META_DIRECTORY } from './metaPrograms';

describe('Meta directory', () => {
  test('contains the editorial entries with unique IDs and HTTPS sources', () => {
    const { programs, schemaVersion } = META_DIRECTORY;
    expect(schemaVersion).toBe(1);
    expect(programs.map(program => program.id)).toEqual(['make-fun', 'elgora', 'giwater-loop', 'gensyn']);
    for (const { source } of programs) {
      expect(new URL(source.url).protocol).toBe('https:');
      expect(isGamblingTaskUrl(source.url)).toBe(false);
    }
  });

  test('filters case-insensitively and by all terms', () => {
    expect(filterMetaPrograms('  MAKE.FUN  ').map(program => program.id)).toEqual(['make-fun']);
    expect(filterMetaPrograms('coding bounty').map(program => program.id)).toEqual(['make-fun']);
    expect(filterMetaPrograms('agent research').map(program => program.id)).toEqual([]);
    expect(filterMetaPrograms('ai research').map(program => program.id)).toEqual(['gensyn']);
    expect(filterMetaPrograms(' ')).toHaveLength(4);
  });

  test('Gensyn is research-only, not an actionable competition', () => {
    const research = META_DIRECTORY.programs.find(program => program.id === 'gensyn');
    expect(research?.kind).toBe('watchlist');
    expect(research?.source.url).toBe('https://www.gensyn.ai/community');
    expect(research?.caveat).toMatch(/No eligible skill-based competition verified/);
  });
});

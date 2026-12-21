import { describe, expect, test } from 'bun:test';
import { isGamblingTaskUrl } from './gamblingFilter';
import { filterMetaPrograms, META_DIRECTORY } from './metaPrograms';

describe('Meta directory', () => {
  test('contains the editorial entries with unique IDs and HTTPS sources', () => {
    const { programs, schemaVersion } = META_DIRECTORY;
    expect(schemaVersion).toBe(1);
    expect(programs.map(program => program.id)).toEqual([
      'make-fun',
      'elgora',
      'giwater-loop',
      'gensyn',
      'ethbeat-base',
      'ethereum-glamsterdam',
      'bsc-hooke',
    ]);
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
    expect(filterMetaPrograms('ethbeat base').map(program => program.id)).toEqual(['ethbeat-base']);
    expect(filterMetaPrograms('glamsterdam hoodi').map(program => program.id)).toEqual(['ethereum-glamsterdam']);
    expect(filterMetaPrograms('hooke chapel').map(program => program.id)).toEqual(['bsc-hooke']);
    expect(filterMetaPrograms(' ')).toHaveLength(7);
  });

  test('Gensyn is research-only, not an actionable competition', () => {
    const research = META_DIRECTORY.programs.find(program => program.id === 'gensyn');
    expect(research?.kind).toBe('watchlist');
    expect(research?.source.url).toBe('https://www.gensyn.ai/community');
    expect(research?.caveat).toMatch(/No eligible skill-based competition verified/);
  });

  test('ETHBEAT Base pilot separates TVS from DefiLlama TVL and upgrade notes stay watchlist-only', () => {
    const ethbeat = META_DIRECTORY.programs.find(program => program.id === 'ethbeat-base');
    expect(ethbeat?.kind).toBe('pilot');
    expect(ethbeat?.source.url).toBe('https://api.ethbeat.org/docs/');
    expect(ethbeat?.caveat).toMatch(/distinct from DefiLlama TVL/i);

    const glamsterdam = META_DIRECTORY.programs.find(program => program.id === 'ethereum-glamsterdam');
    expect(glamsterdam?.kind).toBe('watchlist');
    expect(glamsterdam?.summary).toMatch(/Hoodi.*finalized/i);
    expect(glamsterdam?.summary).toMatch(/2027-01-26/);

    const hooke = META_DIRECTORY.programs.find(program => program.id === 'bsc-hooke');
    expect(hooke?.kind).toBe('watchlist');
    expect(hooke?.summary).toMatch(/Chapel/i);
    expect(hooke?.summary).toMatch(/13:30 WIB/);
  });
});

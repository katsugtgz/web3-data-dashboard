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
      'zenith-evm',
      'iceroot-testnet',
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
    expect(filterMetaPrograms('zenith canton').map(p => p.id)).toEqual(['zenith-evm']);
    expect(filterMetaPrograms('iceroot heartwood').map(p => p.id)).toEqual(['iceroot-testnet']);
    expect(filterMetaPrograms(' ')).toHaveLength(9);
  });

  test('individual editorial reviews do not imply an entire directory re-review', () => {
    expect(META_DIRECTORY.reviewedOn).toBe('2026-12-21');
    expect(META_DIRECTORY.updatedOn).toBe('2026-12-28');
    for (const id of ['zenith-evm', 'iceroot-testnet', 'bsc-hooke']) {
      expect(filterMetaPrograms('').find(program => program.id === id)?.reviewedOn).toBe('2026-12-28');
    }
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
    expect(hooke?.summary).toMatch(/active.*Chapel testnet/i);
    expect(hooke?.summary).toContain('2026-12-21');
    expect(hooke?.summary).toContain('2026-12-24');
    expect(hooke?.summary).toMatch(/Mainnet date not yet confirmed/);
    expect(hooke?.summary).not.toMatch(/upgrade scheduled|mainnet (?:active|live)|13:30 WIB/i);
    expect(hooke?.caveat).toMatch(/not a live health check or mainnet activation/i);
    expect(hooke?.source.url).toBe('https://www.bnbchain.org/en/blog/building-post-quantum-security-on-bsc-what-weve-learned-on-testnet');
  });
});

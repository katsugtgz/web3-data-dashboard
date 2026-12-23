import { describe, expect, test } from 'bun:test';
import { computeClusterId } from '../src/normalize/cluster';
import { chainNamed, parseDropPost } from '../src/normalize/parse';
import { isSharedLabel, isWeakProjectName, projectNameFromProse } from '../src/normalize/projectName';

const name = (text: string, extra: Partial<Parameters<typeof projectNameFromProse>[1]> = {}) =>
  projectNameFromProse(text, { chainOf: chainNamed, ...extra });

describe('project names from prose', () => {
  // Every text is a live post that used to be named after one of its ordinary words.
  test.each([
    ['Please get ready to claim the Binance Alpha airdrop and trade today at 10:00 (UTC).', 'Binance Alpha'],
    ["Binance Alpha's third wave of Unibase (UB) airdrop rewards are here!", 'Unibase'],
    ['Check Result Moss 👋 Here: Winners must DM on Telegram', 'Moss'],
    ['Added to the Coinbase roadmap, so TGE and the airdrop should be coming soon', 'Coinbase'],
    ['Recap Airdrop 17 · 22 December 2026 · Bronker · GCSA', 'Airdrop Roundup'],
    ['LIST AIRDROP PEGASUS ECOSYSTEM 📆 ▶ KACHI WAITLIST', 'Airdrop Roundup'],
    ['AXIS ROBOTICS AIRDROP ALERT 📣 Get paid for training robots', 'AXIS ROBOTICS'],
    ['MEXC AIRDROP ALERT 📣 MEXC is running weekly crypto airdrops', 'MEXC'],
    ["Don't just mint and hold. @FeedTheFireRH Mint Guide", 'FeedTheFireRH'],
    ['2025: Run a verifier to get $NIL', 'NIL'],
    ['Update BitForge GTD Free Mint Is Live', 'BitForge'],
  ])('%s', (text, expected) => {
    expect(name(text)).toBe(expected);
  });

  test('keeps real projects whose name is a dictionary word', () => {
    for (const project of ['Extended', 'Eclipse', 'Grass', 'River', 'Variational', 'Polyester', 'Syndicate', 'Rally', 'Ink', 'Spark']) {
      expect(isWeakProjectName(project)).toBe(false);
      expect(parseDropPost(`Update ${project} testnet is live, claim your points`).project).toBe(project);
    }
    // A cashtag proves the word is a name.
    expect(name('Now you can check your $AGE Eligibility')).toBe('AGE');
    expect(isWeakProjectName('AGE', 'AGE')).toBe(false);
  });

  test('uses links and accounts when the text names nothing', () => {
    expect(name('Claim', { urls: ['https://app.galxe.com/sunset?project=smart-balance'] })).toBe('Smart Balance');
    expect(name('Earn 10$ for using @getdovo')).toBe('@getdovo');
    expect(name('claim is open', { linkedHandles: ['someproject'] })).toBe('@someproject');
    expect(name('claim is open', { linkedHandles: ['channel'], sourceHandles: new Set(['channel']) })).toBeUndefined();
    expect(name('I think every airdrop farmer will agree on this')).toBeUndefined();
  });

  test('a shared label never groups unrelated posts', async () => {
    for (const label of ['Please', 'Binance Alpha', 'Airdrop Roundup', 'Web3 Project']) {
      expect(isSharedLabel(label)).toBe(true);
      expect(await computeClusterId(undefined, undefined, label, 'post-a')).not.toBe(
        await computeClusterId(undefined, undefined, label, 'post-b'),
      );
    }
    expect(await computeClusterId(undefined, undefined, 'Eclipse', 'post-a')).toBe(
      await computeClusterId(undefined, undefined, 'Eclipse', 'post-b'),
    );
  });
});

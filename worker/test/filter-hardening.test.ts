import { describe, expect, test } from 'bun:test';
import { parseDropPost } from '../src/normalize/parse';
import { classifyDropRelevance } from '../src/normalize/text';
import {
  countGamblingTextLines,
  isGamblingPost,
  isGamblingText,
} from '../../shared/gamblingFilter';
import { createTestD1 } from './helpers';
import { queryFeed } from '../src/normalize/cluster';

const NOW = 1_796_000_000_000;

describe('filter hardening (audit 2026-11-30)', () => {
  test('freebie/offer vocabulary qualifies as drops with an action, domain, or task', () => {
    const accepts: Array<[string, string[]]> = [
      ['Polyester is giving away $10,000 in $BONK to our testnet users', ['https://testnet.polyester.com']],
      ['We are giving away rewards for early users https://openhype.com/airdrop', []],
      ['Claim your free credits after signup https://app.example.io/claim', []],
      ['Raih hadiah hingga 110 USDT, gratis untuk pengguna baru https://promobingx.example.com/event', []],
      ['Event bagi-bagi hadiah klaim sekarang https://promosite.xyz/claim', []],
      ['Beta program signups are open https://beta.example.io', []],
      ['Node registration is live for our DePIN network https://node.example.io/register', []],
    ];
    for (const [text, urls] of accepts) {
      expect(parseDropPost(text, urls).isRelevantDrop).toBe(true);
    }
  });

  test('offer vocabulary without any action or identity stays out', () => {
    const r = classifyDropRelevance({
      text: 'they are giving away prizes soon, big giveaway',
      urls: [],
      projectDomain: undefined,
      taskTypes: [],
    });
    expect(r.isDrop).toBe(false);
  });

  test('winner announcements with claim-through-contact are rejected', () => {
    const p = parseDropPost(
      'Pemenang Best Question: @lilinglie @yukai_ninja Untuk Claim Reward bisa menghubungi: @Rama_0x',
      [],
    );
    expect(p.isRelevantDrop).toBe(false);
  });

  test('negated gambling mentions ("no deposits. no wagering.") no longer reject giveaways', () => {
    const text =
      '$4,000 GIVEAWAY — DUSTBIT x ZEALY sprint. 100% FREE TO ENTER, social quests only. No deposits. No wagering. Just rewards.';
    expect(isGamblingText(text)).toBe(false);
    expect(
      isGamblingPost({ project: 'DUSTBIT', domain: undefined, text, urls: ['https://zealy.io/cw/dustbit'] }),
    ).toBe(false);
    expect(parseDropPost(text, ['https://zealy.io/cw/dustbit']).isRelevantDrop).toBe(true);
  });

  test('un-negated wagering still blocks', () => {
    expect(isGamblingText('Wager to earn with our sportsbook')).toBe(true);
    expect(isGamblingText('Sign up and claim your 200% deposit bonus + rakeback')).toBe(true);
  });

  test('prize-wheel points programs are not gambling', () => {
    const text =
      'Zayro GIWA testnet: trade perps, earn points, spend 500 points per roulette spin. Rewards: USDC, AirPods, merch. https://zayro.trade';
    expect(isGamblingText(text)).toBe(false);
    expect(parseDropPost(text, ['https://zayro.trade']).isRelevantDrop).toBe(true);
  });

  test('qualified chance-game nouns still block real casino copy', () => {
    expect(isGamblingText('crypto roulette live casino tables')).toBe(true);
    expect(isGamblingText('crypto blackjack and baccarat tables')).toBe(true);
    expect(isGamblingText('join our live dealers on roulette night')).toBe(true);
  });

  test('one gambling bullet no longer voids a long digest', () => {
    const lines = [
      'Weekly drops roundup — 16 live opportunities:',
      '1. NovaChain testnet + faucet https://novachain.xyz/testnet',
      '2. Kachi waitlist — submit email https://kachi.xyz',
      '3. Rome Ostia testnet bridge is live https://romeprotocol.xyz',
      '4. predict.fun points program listed',
      '5. Krain flash quest — claim faucet https://krain.ai',
      '6. Polyester checkpoint 2 — log in and claim https://testnet.polyester.com',
      '7. RIFTIDE NFT waitlist, free mint https://riftide.xyz',
      '8. MOAI CREW waitlist, free mint https://moaicrew.xyz',
      '9. Law of the Abyss checker is live https://lawoftheabyss.com',
      '10. Asentum XP cleanup done — check your wallet',
      '11. Pixelate checker updated — 86 moved up the waitlist',
      '12. OpenHype free pack airdrop https://openhype.com',
      '13. Elyon secret code: SPOTMARKET https://airdrop.elyon.network',
      '14. Titan points distributed — check your points',
      '15. Keystroke GTD wallets are in — check your wallet',
    ];
    const text = lines.join('\n');
    expect(text.length).toBeGreaterThan(600);
    expect(countGamblingTextLines(text)).toBe(1);
    expect(parseDropPost(text, ['https://novachain.xyz/testnet']).isRelevantDrop).toBe(true);
  });

  test('linkless generic CJK stays out; unambiguous CJK drop nouns still pass', () => {
    expect(parseDropPost('空洞任务信息', []).isRelevantDrop).toBe(false);
    expect(parseDropPost('空投任务 Nexus', []).isRelevantDrop).toBe(true);
  });

  test('Indonesian banter with a non-actionable link is rejected', () => {
    const banter = 'Cba bikin gitu"an dptin wl nya';
    expect(parseDropPost(banter, ['https://t.me/someone']).isRelevantDrop).toBe(false);
    expect(
      parseDropPost('Zayro daily task sosial kerjain tp jangan di spam ya', ['https://x.com/zayro']).isRelevantDrop,
    ).toBe(false);
  });

  test('exchange merch/voucher minigames are promo spam, not drops', () => {
    const p = parseDropPost(
      'AIRDROP SULTAN X BINGX MINIGAME: WIN MERCH & TRADING VOUCHERS! Join our telegram and win merch',
      ['https://x.com/airdropsultan'],
    );
    expect(p.isRelevantDrop).toBe(false);
  });

  test('label-only fallback cards are rejected when nothing else signals', () => {
    expect(parseDropPost('Distri', []).isRelevantDrop).toBe(false);
    expect(parseDropPost('Udh', []).isRelevantDrop).toBe(false);
    expect(parseDropPost('空洞任务信息', []).isRelevantDrop).toBe(false);
  });

  test('short Indonesian chatter and generic Allocation checker phrases are handled cleanly', () => {
    const idChatter = parseDropPost('banyak wallet jaman satoshi pada gerak', []);
    expect(idChatter.isRelevantDrop).toBe(false);
    expect(idChatter.isNonLatinSource).toBe(true);
    const allocOnly = parseDropPost('The Allocation Checker will go live within a few days after the snapshot.', []);
    expect(allocOnly.project).not.toBe('The Allocation');
  });

  test('whitelist/giveaway form hosts count as actionable', () => {
    expect(parseDropPost('HOKI giveaway: submit your MEXC UID https://forms.gle/AbCd1234', []).isRelevantDrop).toBe(
      true,
    );
  });

  test('queryFeed emits a continuation cursor when the page fills at the limit', async () => {
    const { db } = createTestD1();
    const clusterStmt = db.prepare(
      `INSERT INTO clusters (id, project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
       VALUES (?1, ?2, NULL, ?3, '[]', '["testnet"]', ?2 || ' testnet airdrop live', 'rule', 'ok', '[]', ?4, 1, ?5, ?5, 1)`,
    );
    const postStmt = db.prepare(
      `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at) VALUES (?1, 'telegram:ta', ?2, ?3, ?4, ?5, '[]', ?4)`,
    );
    for (let i = 0; i < 105; i++) {
      const seen = NOW - i * 1000;
      await clusterStmt.bind(`c${i}`, `Proto${i}`, `proto${i}.xyz`, 1 - i * 0.0001, seen).run();
      await postStmt.bind(`p${i}`, `c${i}`, `https://t.me/ta/${i}`, seen, `Proto${i} testnet airdrop live`).run();
    }
    const page1 = await queryFeed(db, new Set(), { limit: 100 });
    expect(page1.items.length).toBe(100);
    expect(page1.cursor).toBeDefined();
    const page2 = await queryFeed(db, new Set(), { limit: 100, cursor: page1.cursor });
    expect(page2.items.length).toBeGreaterThan(0);
    const seen = new Set([...page1.items, ...page2.items].map(i => i.id));
    expect(seen.size).toBe(105);
  });
});

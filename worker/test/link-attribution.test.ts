import { describe, expect, test } from 'bun:test';
import fixtures from './fixtures/link-attribution.json';
import { buildUnverifiedBrief } from '../../src/lib/agentBrief';
import type { AgentProfile } from '../../shared/types';
import { ingestPostIntoCluster, queryFeed } from '../src/normalize/cluster';
import {
  cleanUrl,
  extractSuspiciousRawIpUrls,
  extractUrls,
  isNoisyLink,
  selectFeedLinks,
} from '../src/normalize/domains';
import { parseDropPost } from '../src/normalize/parse';
import { createTestD1 } from './helpers';

const TEST_PROFILE: AgentProfile = {
  agent: 'hermes',
  host: 'local-pc',
  os: 'windows',
  browserMode: 'headless',
  residentialIp: false,
  wallet: 'none',
  budgetUsd: 0,
  maxMinutes: 15,
  language: 'en',
};

describe('link attribution — Slice 1: redirect wrapper unwrapping & #Update normalization', () => {
  test('unwraps known & strict tracking redirect wrappers, deduplicates duplicates, preserves raw-IP safety, and strips #Update', () => {
    const wrappedOndoGuide =
      'https://knto.cc/r?url=https%3A%2F%2Fairdrops.io%2Fondo-perps%2F&amp;ref=alpha&amp;tag=ondo-perps-snapshot-1130';
    expect(cleanUrl(wrappedOndoGuide)).toBe('https://airdrops.io/ondo-perps');

    const wrappedFlop =
      'https://knto.cc/r?url=https%3A%2F%2Fflop.finance&amp;ref=alpha&amp;tag=flop-labs-vouchers-1201';
    expect(cleanUrl(wrappedFlop)).toBe('https://flop.finance/');

    // Generic strict tracking redirect wrapper & standard platform redirectors.
    expect(
      cleanUrl('https://click.example.net/redirect?url=https%3A%2F%2Fapp.proto.xyz%2Fclaim&utm_source=tg&tag=drop'),
    ).toBe('https://app.proto.xyz/claim');
    expect(cleanUrl('https://www.google.com/url?q=https%3A%2F%2Fdocs.proto.xyz%2Fguide&sa=D')).toBe(
      'https://docs.proto.xyz/guide',
    );

    // Legitimate non-wrapper app URL with application query params must NOT be unwrapped.
    expect(
      cleanUrl('https://app.proto.xyz/auth?url=https%3A%2F%2Fapp.proto.xyz%2Fdashboard&client_id=abc'),
    ).toBe('https://app.proto.xyz/auth?url=https%3A%2F%2Fapp.proto.xyz%2Fdashboard&client_id=abc');

    // Unsafe targets inside redirect wrappers are rejected, and wrapped raw IPs remain visible to safety.
    expect(cleanUrl('https://knto.cc/r?url=javascript%3Aalert(1)')).toBeNull();
    expect(cleanUrl('https://knto.cc/r?url=http%3A%2F%2F45.33.12.9%2Fclaim')).toBeNull();
    expect(
      extractSuspiciousRawIpUrls('Check https://knto.cc/r?url=http%3A%2F%2F45.33.12.9%2Fclaim'),
    ).toContain('http://45.33.12.9/claim');

    // Bare redirect-wrapper root URLs are filtered out of feed links.
    expect(selectFeedLinks(['https://knto.cc/', 'https://ondo.foundation/claim'], { projectDomain: 'ondo.foundation' }))
      .toEqual(['https://ondo.foundation/claim']);

    // Deduplicates wrapper against direct canonical twin.
    expect(
      selectFeedLinks(
        [wrappedOndoGuide, 'https://airdrops.io/ondo-perps', 'https://ondo.foundation/claim'],
        { projectDomain: 'ondo.foundation', projectName: 'Ondo' },
      ),
    ).toEqual(['https://ondo.foundation/claim', 'https://airdrops.io/ondo-perps']);

    // Recovers real projectDomain when the only project link was redirect-wrapped (FLOP knto_alpha/126).
    const flop = fixtures.negative.flopKnto;
    const parsedFlop = parseDropPost(flop.text, flop.urls, { postUrl: flop.postUrl, sourceLang: flop.lang });
    expect(parsedFlop.projectDomain).toBe('flop.finance');
    expect(parsedFlop.urls).toContain('https://flop.finance/');
    expect(parsedFlop.urls.some(u => u.includes('knto.cc'))).toBe(false);

    // Strips #Update hash duplicate (Elyon #8).
    expect(
      extractUrls(
        'https://airdrop.elyon.network/campaigns/find-the-secret-code-4 and https://airdrop.elyon.network/campaigns/find-the-secret-code-4#Update',
      ),
    ).toEqual(['https://airdrop.elyon.network/campaigns/find-the-secret-code-4']);
  });
});

describe('link attribution — Slice 2: channel companion Telegram bot filtering', () => {
  test('drops source-channel companion bots (e.g. t.me/kntocc_bot for knto_alpha) while preserving genuine project bots', () => {
    expect(isNoisyLink('https://t.me/kntocc_bot', new Set(['knto_alpha']))).toBe(true);
    expect(isNoisyLink('https://t.me/kntobot', new Set(['knto_alpha']))).toBe(true);
    expect(isNoisyLink('https://t.me/kntohelper_bot', new Set(['knto_alpha']))).toBe(true);

    // Unrelated project Telegram bot survives.
    expect(isNoisyLink('https://t.me/VORA_ROBOT', new Set(['all_list_airdrop', 'knto_alpha']))).toBe(false);
    // Generic source channel stem ("airdrop") must not filter unrelated project bots.
    expect(isNoisyLink('https://t.me/airdrops_bot', new Set(['airdrop_news']))).toBe(false);

    // If a project's own official channel shares its own bot, preserve it when projectDomain matches stem.
    expect(
      selectFeedLinks(['https://t.me/novaio_bot', 'https://nova.io/app'], {
        projectDomain: 'nova.io',
        sourceHandles: new Set(['nova_ann']),
      }),
    ).toEqual(['https://nova.io/app', 'https://t.me/novaio_bot']);

    // On a third-party drop card (FLOP / QyroLabs), knto_alpha's companion bot is stripped.
    expect(
      selectFeedLinks(
        [
          'https://knto.cc/r?url=https%3A%2F%2Fflop.finance&tag=flop-labs-vouchers-1201',
          'https://t.me/kntocc_bot',
        ],
        {
          projectName: 'FLOP',
          sourceHandles: new Set(['knto_alpha']),
        },
      ),
    ).toEqual(['https://flop.finance/']);
  });
});

describe('link attribution — Slice 3: aggregator listing slug affinity & foreign sibling filtering', () => {
  test('keeps matching project aggregator guide and drops alphabetically earlier foreign siblings (Vibevibe, Hazels, VAR)', () => {
    const vibevibePost = fixtures.negative.vibevibe.posts[0];
    const vibevibeSelected = selectFeedLinks(
      ['https://bg.vibevibe.fun/', ...vibevibePost.urls],
      {
        projectDomain: 'vibevibe.fun',
        projectName: 'Vibevibe',
        ticker: 'VIBEVIBE',
      },
    );
    expect(vibevibeSelected).toEqual([
      'https://bg.vibevibe.fun/',
      'https://bg.vibevibe.fun/legal/season-1-rules.html',
      'https://airdrops.io/vibe-vibe',
    ]);

    // Even if only the foreign siblings survive in a snapshot/row without vibe-vibe, drop them.
    expect(
      selectFeedLinks(
        ['https://bg.vibevibe.fun/', 'https://airdrops.io/arcus', 'https://airdrops.io/base'],
        { projectDomain: 'vibevibe.fun', projectName: 'Vibevibe' },
      ),
    ).toEqual(['https://bg.vibevibe.fun/']);

    // Hazels / Motes (#16): path & X handle identify "motes"; stale digest ticker "BUZZ" must not keep buzzchain.
    const hazelsSelected = selectFeedLinks(
      [
        'https://studio.hazels.io/pulse/motes',
        'https://x.com/meetmotes/status/2129292030392057900',
        'https://airdrops.io/buzzchain',
        'https://airdrops.io/motes',
      ],
      {
        projectDomain: 'hazels.io',
        projectName: 'Hazels',
        ticker: 'BUZZ',
      },
    );
    expect(hazelsSelected).toContain('https://studio.hazels.io/pulse/motes');
    expect(hazelsSelected).toContain('https://airdrops.io/motes');
    expect(hazelsSelected).not.toContain('https://airdrops.io/buzzchain');

    // VAR (#65): ticker-clustered without domain picks variational over arcus & entropy.
    const varSelected = selectFeedLinks(
      [
        'https://airdrops.io/arcus/',
        'https://airdrops.io/entropy/',
        'https://airdrops.io/extended/',
        'https://airdrops.io/variational/',
      ],
      {
        projectName: 'VAR',
        ticker: 'VAR',
        identityHints: ['Variational'],
      },
    );
    expect(varSelected).toEqual(['https://airdrops.io/variational']);
  });

  test('preserves legitimate project-specific aggregator guides, calendar events, and sole aggregator links', () => {
    // QyroLabs (#89) with noisy fallback project name "The Allocation" but matching ticker QYRO & X handle.
    const qyro = fixtures.negative.qyroKnto;
    const qyroSelected = selectFeedLinks(qyro.urls, {
      projectName: qyro.project,
      ticker: qyro.ticker,
      sourceHandles: new Set(['knto_alpha']),
    });
    expect(qyroSelected).toContain('https://airdrops.io/qyro-labs');
    expect(qyroSelected).toContain('https://airdropalert.com/airdrops/qyrolabs-genesis');
    expect(qyroSelected).toContain('https://x.com/QyroLabsofc/status/2126337751775932549');
    expect(qyroSelected.some(u => u.includes('knto.cc') || u.includes('kntocc_bot'))).toBe(false);

    // Same-project calendar events (#20 Ondo).
    expect(
      selectFeedLinks(
        [
          'https://airdropalert.com/?aa_calendar_event=ondo-perps-season-1-claim-ends',
          'https://airdropalert.com/?aa_calendar_event=ondo-perps-season-1-claim-is-open',
        ],
        { projectName: 'Ondo' },
      ),
    ).toEqual([
      'https://airdropalert.com/?aa_calendar_event=ondo-perps-season-1-claim-ends',
      'https://airdropalert.com/?aa_calendar_event=ondo-perps-season-1-claim-is-open',
    ]);

    // Single aggregator guide on a domainless card with noisy title stays preserved.
    expect(
      selectFeedLinks(['https://airdrops.io/obscure-proto'], { projectName: 'Update' }),
    ).toEqual(['https://airdrops.io/obscure-proto']);

    // Direct project domain + matching single aggregator guide (#9 Ammora).
    expect(
      selectFeedLinks(['https://ammora.org/waitlist', 'https://airdrops.io/ammora'], {
        projectDomain: 'ammora.org',
        projectName: 'Ammora',
      }),
    ).toEqual(['https://ammora.org/waitlist', 'https://airdrops.io/ammora']);

    // Generic brand stem ("base") must not falsely match a distinct project ("baseswap.io").
    expect(
      selectFeedLinks(
        ['https://baseswap.io/app', 'https://airdrops.io/base', 'https://airdrops.io/baseswap'],
        { projectDomain: 'baseswap.io', projectName: 'BaseSwap' },
      ),
    ).toEqual(['https://baseswap.io/app', 'https://airdrops.io/baseswap']);

    // Domainless multi-slug roundup with no matching slug returns empty instead of leaking all foreign links.
    const unmatchedRoundup = parseDropPost(
      '2 confirmed early airdrops 👇\n• AlphaOne - check now\n• BetaTwo - $ZZZ snapshot soon',
      ['https://airdrops.io/gamma/', 'https://airdrops.io/delta/'],
    );
    expect(unmatchedRoundup.urls).toEqual([]);
  });
});

describe('link attribution — Slice 4: multi-project roundup URL scoping in parseDropPost', () => {
  test('scopes multi-project roundups to the resolved project and excludes foreign domains, slugs, and X posts', () => {
    // Ondo (#1): atoms_res 8-project roundup must not attach Bluwhale, edgeX, Extended, Variational, or Galxe sunset.
    const ondoDigest = fixtures.negative.ondo.posts[0];
    const parsedOndo = parseDropPost(ondoDigest.text, ondoDigest.urls, {
      postUrl: ondoDigest.postUrl,
      postedAt: ondoDigest.postedAt,
    });
    expect(parsedOndo.projectDomain).toBe('ondo.foundation');
    expect(parsedOndo.urls).toEqual(['https://ondo.foundation/points/campaigns']);

    // Vibevibe (#11): airdrops_io 20-project roundup keeps bg.vibevibe.fun + airdrops.io/vibe-vibe only.
    const vibe20 = fixtures.negative.vibevibe.posts[0];
    const parsedVibevibe = parseDropPost(vibe20.text, vibe20.urls, {
      postUrl: vibe20.postUrl,
      postedAt: vibe20.postedAt,
    });
    expect(parsedVibevibe.projectDomain).toBe('vibevibe.fun');
    expect(parsedVibevibe.urls).toContain('https://bg.vibevibe.fun/legal/season-1-rules.html');
    expect(parsedVibevibe.urls).toContain('https://airdrops.io/vibe-vibe');
    expect(parsedVibevibe.urls).not.toContain('https://airdrops.io/arcus');
    expect(parsedVibevibe.urls).not.toContain('https://airdrops.io/base');

    // Hazels / Motes (#16): 2-project roundup keeps Motes + Hazels and drops Buzzchain (and avoids borrowing $BUZZ).
    const hazelsDigest = fixtures.negative.hazels.posts[0];
    const parsedHazels = parseDropPost(hazelsDigest.text, hazelsDigest.urls, {
      postUrl: hazelsDigest.postUrl,
      postedAt: hazelsDigest.postedAt,
    });
    expect(parsedHazels.projectDomain).toBe('hazels.io');
    expect(parsedHazels.ticker).toBe('MOTES');
    expect(parsedHazels.urls).toEqual(['https://airdrops.io/motes', 'https://studio.hazels.io/pulse/motes']);

    // Vibe (#26): atoms_res 7-waitlist roundup drops Nado & Raycash.
    const vibeDigest = fixtures.negative.vibe.posts[0];
    const parsedVibe = parseDropPost(vibeDigest.text, vibeDigest.urls, {
      postUrl: vibeDigest.postUrl,
      postedAt: vibeDigest.postedAt,
    });
    expect(parsedVibe.projectDomain).toBe('vibe.trading');
    expect(parsedVibe.urls).toEqual(['https://ref.vibe.trading/waitlist']);

    // The Uncommons (#33): infomindao 6-NFT waitlist roundup keeps The Uncommons + its X post only.
    const uncommonsDigest = fixtures.negative.theUncommons.posts[1];
    const parsedUncommons = parseDropPost(uncommonsDigest.text, uncommonsDigest.urls, {
      postUrl: uncommonsDigest.postUrl,
      postedAt: uncommonsDigest.postedAt,
    });
    expect(parsedUncommons.projectDomain).toBe('theuncommons.xyz');
    expect(parsedUncommons.urls).toEqual([
      'https://www.theuncommons.xyz/wl.html',
      'https://x.com/theuncommonsnft/status/2128493746916675998',
    ]);

    // VAR (#65): airdrops_io perp updates roundup keeps Variational guide and drops Arcus, Entropy, and cryppimagic tweet.
    const varDigest = fixtures.negative.var.posts[0];
    const parsedVar = parseDropPost(varDigest.text, varDigest.urls, {
      postUrl: varDigest.postUrl,
      postedAt: varDigest.postedAt,
    });
    expect(parsedVar.ticker).toBe('VAR');
    expect(parsedVar.urls).toEqual(['https://airdrops.io/variational']);
  });

  test('preserves all legitimate cross-domain links in single-project tutorials, sibling domains, and partner campaigns', () => {
    const trac = fixtures.positive.tracSiblingAndRepo;
    const parsedTrac = parseDropPost(trac.text, trac.urls);
    expect(parsedTrac.urls).toEqual(trac.urls);

    const multiStep = fixtures.positive.singleProjectMultiStepWorkflow;
    const parsedMulti = parseDropPost(multiStep.text, multiStep.urls);
    expect(parsedMulti.urls).toEqual(multiStep.urls);

    const partner = fixtures.positive.partnerCoCampaign;
    const parsedPartner = parseDropPost(partner.text, partner.urls);
    expect(parsedPartner.urls).toEqual([
      'https://app.solstice.fi/vaults',
      'https://app.orbitdex.io/markets',
      'https://airdrops.io/solstice',
    ]);
  });
});

describe('link attribution — Slice 5: selectFeedLinks competing-brand guard, legacy D1 queryFeed isolation & Copy Agent Brief', () => {
  test('selectFeedLinks drops uncorroborated competing foreign brands while preserving workflow, sibling, partner, and corroborated links', () => {
    // Exact Dec 7 snapshot Ondo links.
    expect(
      selectFeedLinks(
        [
          'https://ondo.foundation/claim',
          'https://ondo.foundation/points/campaigns',
          'https://airdrop.bluwhale.com/',
          'https://knto.cc/r?url=https%3A%2F%2Fairdrops.io%2Fondo-perps%2F&tag=ondo-perps-snapshot-1130',
          'https://pro.edgex.exchange/en-US/event/activity-landing-pages/thanksgiving',
          'https://airdrops.io/ondo-perps',
        ],
        { projectDomain: 'ondo.foundation', projectName: 'Ondo' },
      ),
    ).toEqual([
      'https://ondo.foundation/claim',
      'https://ondo.foundation/points/campaigns',
      'https://airdrops.io/ondo-perps',
    ]);

    // Exact Dec 7 snapshot Vibe links (non-t.co).
    expect(
      selectFeedLinks(
        [
          'https://ref.vibe.trading/waitlist',
          'https://app.nado.xyz/prime',
          'https://raycash.xyz/',
          'https://x.com/vibe_trading/status/2127404771871178763',
        ],
        { projectDomain: 'vibe.trading', projectName: 'Vibe' },
      ),
    ).toEqual([
      'https://ref.vibe.trading/waitlist',
      'https://x.com/vibe_trading/status/2127404771871178763',
    ]);

    // Exact Dec 7 snapshot The Uncommons links.
    expect(
      selectFeedLinks(
        [
          'https://www.theuncommons.xyz/wl.html',
          'https://yoraku.xyz/claim',
          'https://1024hash.com/#whitelist',
          'https://citizens.disorderly.ai/',
          'https://herd.quest/',
          'https://kozmorebels.xyz/#whitelist',
        ],
        { projectDomain: 'theuncommons.xyz', projectName: 'The Uncommons' },
      ),
    ).toEqual(['https://www.theuncommons.xyz/wl.html']);

    // Positive: single-project tutorial with faucet + bridge + docs + swap + Galxe keeps all 5.
    const multiStep = selectFeedLinks(fixtures.positive.singleProjectMultiStepWorkflow.urls, {
      projectDomain: 'heliosprotocol.xyz',
      projectName: 'Helios Protocol',
    });
    expect(multiStep).toEqual([
      'https://app.heliosprotocol.xyz/swap',
      'https://docs.heliosprotocol.io/guide',
      'https://faucet.sepolia-chain.org/',
      'https://stargate.finance/bridge',
      'https://app.galxe.com/quest/helios',
    ]);

    // Positive: 2-brand partner co-campaign keeps both brands + matching guide.
    const partner = selectFeedLinks(fixtures.positive.partnerCoCampaign.urls, {
      projectDomain: 'solstice.fi',
      projectName: 'Solstice',
    });
    expect(partner).toEqual([
      'https://app.solstice.fi/vaults',
      'https://app.orbitdex.io/markets',
      'https://airdrops.io/solstice',
    ]);

    // Positive: multi-source corroborated partner domains survive even with 3+ distinct brands.
    const corroborated = selectFeedLinks(
      [
        'https://app.solstice.fi/campaign',
        'https://partnerone.io/portal',
        'https://partnertwo.fi/portal',
      ],
      {
        projectDomain: 'solstice.fi',
        projectName: 'Solstice',
        domainSourceCounts: new Map([
          ['solstice.fi', 3],
          ['partnerone.io', 2],
          ['partnertwo.fi', 2],
        ]),
      },
    );
    expect(corroborated).toEqual([
      'https://app.solstice.fi/campaign',
      'https://partnerone.io/portal',
      'https://partnertwo.fi/portal',
    ]);

    // Ranking: uncorroborated single-source third-party domain ranks behind quest platforms when projectDomain is corroborated.
    const ranked = selectFeedLinks(
      [
        'https://app.solstice.fi/campaign',
        'https://randompartner.io/promo',
        'https://app.galxe.com/quest/solstice',
      ],
      {
        projectDomain: 'solstice.fi',
        domainSourceCounts: new Map([
          ['solstice.fi', 3],
          ['randompartner.io', 1],
        ]),
      },
    );
    expect(ranked).toEqual([
      'https://app.solstice.fi/campaign',
      'https://app.galxe.com/quest/solstice',
      'https://randompartner.io/promo',
    ]);

    // Positive: sibling brand domain (tracsystems.io + faucet.trac.network + GitHub + X).
    expect(
      selectFeedLinks(fixtures.positive.tracSiblingAndRepo.urls, {
        projectDomain: 'tracsystems.io',
        projectName: 'Tracsystems',
      }),
    ).toEqual([
      'https://www.tracsystems.io/tap-wallet',
      'http://faucet.trac.network/',
      'https://x.com/TracNetwork/status/2126304445495488652',
      'https://github.com/Trac-Systems/agent-hub',
    ]);
  });

  test('queryFeed cleans already-stored legacy poisoned clusters, preserves positive cross-domain clusters, and keeps Copy Agent Brief accurate', async () => {
    const { db, sqlite } = createTestD1();
    try {
      const now = 1_796_657_576_000;
      const sources: Array<[string, string, string]> = [
        ['x:atoms_res', 'x', 'atoms_res'],
        ['telegram:airdrops_io', 'telegram', 'airdrops_io'],
        ['x:airdrops_io', 'x', 'airdrops_io'],
        ['x:Airdropalertcom', 'x', 'Airdropalertcom'],
        ['telegram:knto_alpha', 'telegram', 'knto_alpha'],
        ['telegram:airdropalphs', 'telegram', 'airdropalphs'],
        ['telegram:airdropfind', 'telegram', 'airdropfind'],
        ['telegram:infomindao', 'telegram', 'infomindao'],
      ];
      for (const [id, platform, handle] of sources) {
        await db
          .prepare('INSERT INTO sources (id, platform, handle, lang, trust, enabled) VALUES (?1, ?2, ?3, ?4, 0.8, 1)')
          .bind(id, platform, handle, handle === 'knto_alpha' ? 'zh' : 'en')
          .run();
      }

      const insertCluster = async (
        id: string,
        project: string,
        domain: string | null,
        ticker: string | null,
        summary: string,
        score: number,
        riskLevel = 'ok',
        riskReasons = '[]',
      ) => {
        await db
          .prepare(
            `INSERT INTO clusters (id, project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
             VALUES (?1, ?2, ?3, ?4, '[]', '["claim"]', ?5, 'rule', ?6, ?7, ?8, 2, ?9, ?9, 1)`,
          )
          .bind(id, project, ticker, domain, summary, riskLevel, riskReasons, score, now)
          .run();
      };
      const insertPost = async (
        id: string,
        sourceId: string,
        clusterId: string,
        postUrl: string,
        postedAt: number,
        text: string,
        urls: string[],
      ) => {
        await db
          .prepare(
            `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?5)`,
          )
          .bind(id, sourceId, clusterId, postUrl, postedAt, text, JSON.stringify(urls))
          .run();
      };

      // 1. Ondo legacy cluster (with truncated 3-domain atoms_res post + knto_alpha wrapper).
      await insertCluster(
        'c-ondo',
        'Ondo',
        'ondo.foundation',
        null,
        'Ondo Perps Season 1 claim is open',
        0.99,
        'warn',
        '["URL shortener used: t.co"]',
      );
      for (const p of fixtures.negative.ondo.posts) {
        const urls = 'storedTruncatedUrls' in p && p.storedTruncatedUrls ? p.storedTruncatedUrls : p.urls;
        await insertPost(p.postId, p.sourceId, 'c-ondo', p.postUrl, p.postedAt, p.text, urls);
      }

      // 2. Vibevibe legacy cluster (20-slug airdrops_io/8100 + clean airdropalphs/2743).
      await insertCluster('c-vibevibe', 'Vibevibe', 'vibevibe.fun', 'VIBEVIBE', 'pubg roblok kulik sendiri', 0.95);
      for (const p of fixtures.negative.vibevibe.posts) {
        await insertPost(p.postId, p.sourceId, 'c-vibevibe', p.postUrl, p.postedAt, p.text, p.urls);
      }

      // 3. Hazels legacy cluster (poisoned ticker BUZZ + summary from airdrops_io/8073 + clean Motes post).
      await insertCluster(
        'c-hazels',
        'Hazels',
        'hazels.io',
        'BUZZ',
        '2 confirmed early airdrops worth farming: Buzzchain $BUZZ and Motes $MOTES',
        0.93,
      );
      for (const p of fixtures.negative.hazels.posts) {
        await insertPost(p.postId, p.sourceId, 'c-hazels', p.postUrl, p.postedAt, p.text, p.urls);
      }

      // 4. Vibe legacy cluster (atoms_res roundup with nado.xyz which IS in allKnownDomains!).
      await insertCluster(
        'c-vibe',
        'Vibe',
        'vibe.trading',
        'VIBE',
        'Vibe Waitlist is live',
        0.91,
        'warn',
        '["URL shortener used: t.co"]',
      );
      for (const p of fixtures.negative.vibe.posts) {
        await insertPost(p.postId, p.sourceId, 'c-vibe', p.postUrl, p.postedAt, p.text, p.urls);
      }

      // 5. The Uncommons legacy cluster (6-project infomindao/42251 + clean airdropfind/130340).
      await insertCluster('c-uncommons', 'The Uncommons', 'theuncommons.xyz', null, 'New Waitlist: The Uncommons', 0.89);
      for (const p of fixtures.negative.theUncommons.posts) {
        await insertPost(p.postId, p.sourceId, 'c-uncommons', p.postUrl, p.postedAt, p.text, p.urls);
      }

      // 6. VAR legacy cluster (8-slug airdrops_io/8096 with foreign cryppimagic tweet + clean airdrops_io/8087).
      await insertCluster(
        'c-var',
        'VAR',
        null,
        'VAR',
        '$VAR airdrop registration is LIVE Variational opened the Airdrop T&C in the Omni app',
        0.87,
      );
      for (const p of fixtures.negative.var.posts) {
        await insertPost(p.postId, p.sourceId, 'c-var', p.postUrl, p.postedAt, p.text, p.urls);
      }

      // 7. FLOP legacy cluster (domain NULL, knto.cc wrapper + kntocc_bot).
      await insertCluster('c-flop', 'FLOP', null, 'FLOP', 'Mine $FLOP on testnet', 0.85);
      await insertPost(
        'telegram:knto_alpha:126',
        'telegram:knto_alpha',
        'c-flop',
        fixtures.negative.flopKnto.postUrl,
        now - 1000,
        fixtures.negative.flopKnto.text,
        fixtures.negative.flopKnto.urls,
      );

      // 8. Positive legacy cluster: Helios Protocol single-post multi-step tutorial.
      await insertCluster(
        'c-helios',
        'Helios Protocol',
        'heliosprotocol.xyz',
        null,
        'Helios Protocol Testnet Phase 2 is live',
        0.83,
      );
      await insertPost(
        'telegram:airdropfind:99001',
        'telegram:airdropfind',
        'c-helios',
        'https://t.me/airdropfind/99001',
        now - 2000,
        fixtures.positive.singleProjectMultiStepWorkflow.text,
        fixtures.positive.singleProjectMultiStepWorkflow.urls,
      );

      // 9. Positive legacy cluster: 2-brand partner where partner is in allKnownDomains (uncorroborated -> kept, known: false).
      await insertCluster('c-solstice', 'Solstice', 'solstice.fi', null, 'Solstice x OrbitDEX campaign', 0.81);
      await insertPost(
        'telegram:airdropfind:99002',
        'telegram:airdropfind',
        'c-solstice',
        'https://t.me/airdropfind/99002',
        now - 3000,
        fixtures.positive.partnerCoCampaign.text,
        fixtures.positive.partnerCoCampaign.urls,
      );

      const known = new Set(['nado.xyz', 'edgex.exchange', 'galxe.com', 'github.com', 'orbitdex.io', 'stargate.finance']);
      const feed = await queryFeed(db, known, { limit: 20 });
      const byId = new Map(feed.items.map(it => [it.id, it]));

      expect(byId.get('c-ondo')!.links.map(l => l.url)).toEqual([
        'https://ondo.foundation/claim',
        'https://ondo.foundation/points/campaigns',
        'https://airdrops.io/ondo-perps',
      ]);
      // Stored t.co shortener warning remains intact per reconcileSafetyReasons contract.
      expect(byId.get('c-ondo')!.risk).toEqual({ level: 'warn', reasons: ['URL shortener used: t.co'] });

      expect(byId.get('c-vibevibe')!.links.map(l => l.url)).toEqual([
        'https://bg.vibevibe.fun/',
        'https://bg.vibevibe.fun/legal/season-1-rules.html',
        'https://airdrops.io/vibe-vibe',
      ]);

      expect(byId.get('c-hazels')!.links.map(l => l.url)).toEqual([
        'https://studio.hazels.io/pulse/motes',
        'https://x.com/meetmotes/status/2129292030392057900',
        'https://airdrops.io/motes',
      ]);

      expect(byId.get('c-vibe')!.links.map(l => l.url)).toEqual([
        'https://ref.vibe.trading/waitlist',
        'https://x.com/vibe_trading/status/2127404771871178763',
      ]);

      expect(byId.get('c-uncommons')!.links.map(l => l.url)).toEqual([
        'https://www.theuncommons.xyz/wl.html',
        'https://x.com/theuncommonsnft/status/2128493746916675998',
      ]);

      expect(byId.get('c-var')!.links.map(l => l.url)).toEqual(['https://airdrops.io/variational']);

      expect(byId.get('c-flop')!.links.map(l => l.url)).toEqual(['https://flop.finance/']);

      const helios = byId.get('c-helios')!;
      expect(helios.links.map(l => l.url)).toEqual([
        'https://app.heliosprotocol.xyz/swap',
        'https://docs.heliosprotocol.io/guide',
        'https://stargate.finance/bridge',
        'https://faucet.sepolia-chain.org/',
        'https://app.galxe.com/quest/helios',
      ]);
      expect(helios.links.find(l => l.url.includes('galxe.com'))?.known).toBe(true);
      expect(helios.links.find(l => l.url.includes('stargate.finance'))?.known).toBe(true);

      const solstice = byId.get('c-solstice')!;
      expect(solstice.links.map(l => l.url)).toEqual([
        'https://app.solstice.fi/vaults',
        'https://app.orbitdex.io/markets',
        'https://airdrops.io/solstice',
      ]);
      // Uncorroborated single-source non-workflow partner is preserved but NOT elevated to known: true.
      expect(solstice.links.find(l => l.url.includes('orbitdex.io'))?.known).toBe(false);

      // Copy Agent Brief verification.
      const ondoBrief = buildUnverifiedBrief(byId.get('c-ondo')!, TEST_PROFILE)!;
      expect(ondoBrief).toContain('https://ondo.foundation/claim');
      expect(ondoBrief).toContain('https://airdrops.io/ondo-perps');
      expect(ondoBrief).not.toMatch(/bluwhale|edgex|knto\.cc|kntocc_bot/i);

      const vibeBrief = buildUnverifiedBrief(byId.get('c-vibe')!, TEST_PROFILE)!;
      expect(vibeBrief).toContain('https://ref.vibe.trading/waitlist');
      expect(vibeBrief).not.toMatch(/nado\.xyz|raycash|4c8ls8kFtw/i);

      const heliosBrief = buildUnverifiedBrief(helios, TEST_PROFILE)!;
      expect(heliosBrief).toContain('https://app.galxe.com/quest/helios');
      expect(heliosBrief).toContain('https://stargate.finance/bridge');
      expect(heliosBrief).toContain('https://faucet.sepolia-chain.org/');
      expect(heliosBrief).toContain('https://docs.heliosprotocol.io/guide');
    } finally {
      sqlite.close();
    }
  });

  test('end-to-end ingestPostIntoCluster -> queryFeed keeps Ondo and Vibevibe clean from raw posts', async () => {
    const { db, sqlite } = createTestD1();
    try {
      const now = 1_796_657_576_000;
      for (const [id, platform, handle, lang] of [
        ['x:atoms_res', 'x', 'atoms_res', 'en'],
        ['telegram:airdrops_io', 'telegram', 'airdrops_io', 'en'],
        ['x:airdrops_io', 'x', 'airdrops_io', 'en'],
        ['x:Airdropalertcom', 'x', 'Airdropalertcom', 'en'],
        ['telegram:knto_alpha', 'telegram', 'knto_alpha', 'zh'],
        ['telegram:airdropalphs', 'telegram', 'airdropalphs', 'id'],
      ] as const) {
        await db
          .prepare('INSERT INTO sources (id, platform, handle, lang, trust, enabled) VALUES (?1, ?2, ?3, ?4, 0.8, 1)')
          .bind(id, platform, handle, lang)
          .run();
      }
      const surf = { byDomain: new Map(), byTicker: new Map() };
      const knownMap = new Map<string, string>();
      // Ingest in chronological postedAt order matching production polling.
      const chronological = [...fixtures.negative.ondo.posts, ...fixtures.negative.vibevibe.posts].sort(
        (a, b) => a.postedAt - b.postedAt,
      );
      for (const p of chronological) {
        await ingestPostIntoCluster(
          db,
          {
            postId: p.postId,
            sourceId: p.sourceId,
            sourceTrust: 0.8,
            postUrl: p.postUrl,
            postedAt: p.postedAt,
            text: p.text,
            htmlUrls: p.urls,
            sourceLang: 'lang' in p ? p.lang : 'en',
          },
          { knownDomains: knownMap },
          surf,
          knownMap,
          new Set(),
          now,
        );
      }

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const ondo = feed.items.find(it => it.domain === 'ondo.foundation')!;
      const vibevibe = feed.items.find(it => it.domain === 'vibevibe.fun')!;
      expect(ondo.links.map(l => l.url)).toEqual([
        'https://ondo.foundation/claim',
        'https://ondo.foundation/points/campaigns',
        'https://airdrops.io/ondo-perps',
      ]);
      expect(vibevibe.links.map(l => l.url)).toEqual([
        'https://bg.vibevibe.fun/',
        'https://bg.vibevibe.fun/legal/season-1-rules.html',
        'https://airdrops.io/vibe-vibe',
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('queryFeed filters out legacy clusters containing redirect-wrapped gambling URLs (even beyond the top-6 link cap)', async () => {
    const { db, sqlite } = createTestD1();
    try {
      const now = 1_796_657_576_000;
      await db
        .prepare(`INSERT INTO sources (id, platform, handle, lang, trust, enabled) VALUES ('telegram:knto_alpha', 'telegram', 'knto_alpha', 'zh', 0.8, 1)`)
        .run();
      await db
        .prepare(
          `INSERT INTO clusters (id, project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
           VALUES ('c-wrapped-gamble', 'PromoAlpha', NULL, 'promoalpha.xyz', '[]', '["quest"]', 'PromoAlpha bonus quest is live', 'rule', 'ok', '[]', 0.9, 1, ?1, ?1, 1),
                  ('c-wrapped-gamble-tail', 'PromoBeta', NULL, 'promobeta.xyz', '[]', '["quest"]', 'PromoBeta bonus quest is live', 'rule', 'ok', '[]', 0.88, 1, ?1, ?1, 1)`,
        )
        .bind(now)
        .run();
      // Case 1: direct wrapped gambling link in legacy post row.
      await db
        .prepare(
          `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
           VALUES ('p-g1', 'telegram:knto_alpha', 'c-wrapped-gamble', 'https://t.me/knto_alpha/901', ?1, 'PromoAlpha quest', ?2, ?1)`,
        )
        .bind(now, JSON.stringify(['https://knto.cc/r?url=https%3A%2F%2Fstake.com%2Fbonus&tag=promo']))
        .run();
      // Case 2: wrapped gambling link pushed past the top-6 displayed item.links cap
      // (so only the pre-selection isGamblingPost gate on entry.gamblingUrls can catch it).
      const tailUrls = [
        'https://promobeta.xyz/claim',
        'https://promobeta.xyz/quests',
        'https://bridge.alpha1.io/bridge',
        'https://bridge.alpha2.io/bridge',
        'https://bridge.alpha3.io/bridge',
        'https://bridge.alpha4.io/bridge',
        'https://knto.cc/r?url=https%3A%2F%2Fstake.com%2Fbonus&tag=promo',
      ];
      await db
        .prepare(
          `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
           VALUES ('p-g2', 'telegram:knto_alpha', 'c-wrapped-gamble-tail', 'https://t.me/knto_alpha/902', ?1, 'PromoBeta quest', ?2, ?1)`,
        )
        .bind(now, JSON.stringify(tailUrls))
        .run();

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      expect(feed.items.find(it => it.id === 'c-wrapped-gamble')).toBeUndefined();
      expect(feed.items.find(it => it.id === 'c-wrapped-gamble-tail')).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });
});

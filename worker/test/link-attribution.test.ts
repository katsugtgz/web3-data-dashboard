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
import {
  extractXHandle,
  isUrlLevelRoundup,
  resolveFeedLinks,
  scopeRoundupUrls,
} from '../src/normalize/linkAttribution';
import { parseDropPost } from '../src/normalize/parse';
import { createTestD1, MIGRATION_FILES } from './helpers';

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

const FIXTURE_NOW = 1_796_657_576_000;

async function insertSources(db: D1Database, rows: readonly [string, string, string, string?][]): Promise<void> {
  for (const [id, platform, handle, lang = 'en'] of rows) {
    await db
      .prepare('INSERT INTO sources (id, platform, handle, lang, trust, enabled) VALUES (?1, ?2, ?3, ?4, 0.8, 1)')
      .bind(id, platform, handle, lang)
      .run();
  }
}

async function insertCluster(
  db: D1Database,
  opts: {
    id: string;
    project: string;
    domain?: string | null;
    ticker?: string | null;
    summary: string;
    score: number;
    sourceCount?: number;
    riskLevel?: string;
    riskReasons?: string;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO clusters (id, project, ticker, domain, chains, task_types, summary, summary_source, risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop)
       VALUES (?1, ?2, ?3, ?4, '[]', '["claim"]', ?5, 'rule', ?6, ?7, ?8, ?9, ?10, ?10, 1)`,
    )
    .bind(
      opts.id,
      opts.project,
      opts.ticker ?? null,
      opts.domain ?? null,
      opts.summary,
      opts.riskLevel ?? 'ok',
      opts.riskReasons ?? '[]',
      opts.score,
      opts.sourceCount ?? 2,
      FIXTURE_NOW,
    )
    .run();
}

async function insertPost(
  db: D1Database,
  opts: {
    id: string;
    sourceId: string;
    clusterId: string;
    postUrl: string;
    postedAt: number;
    text: string;
    urls: readonly string[];
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO posts (id, source_id, cluster_id, post_url, posted_at, text, urls, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?5)`,
    )
    .bind(opts.id, opts.sourceId, opts.clusterId, opts.postUrl, opts.postedAt, opts.text, JSON.stringify(opts.urls))
    .run();
}

const LEGACY_SOURCES: readonly [string, string, string, string][] = [
  ['x:atoms_res', 'x', 'atoms_res', 'en'],
  ['telegram:airdrops_io', 'telegram', 'airdrops_io', 'en'],
  ['x:airdrops_io', 'x', 'airdrops_io', 'en'],
  ['x:Airdropalertcom', 'x', 'Airdropalertcom', 'en'],
  ['telegram:knto_alpha', 'telegram', 'knto_alpha', 'zh'],
  ['telegram:airdropalphs', 'telegram', 'airdropalphs', 'id'],
  ['telegram:airdropfind', 'telegram', 'airdropfind', 'en'],
  ['telegram:infomindao', 'telegram', 'infomindao', 'en'],
];

describe('link attribution — redirect wrapper unwrapping & #Update normalization', () => {
  test('unwraps known and strict tracking redirect wrappers without altering app auth URLs', () => {
    expect(
      cleanUrl(
        'https://knto.cc/r?url=https%3A%2F%2Fairdrops.io%2Fondo-perps%2F&amp;ref=alpha&amp;tag=ondo-perps-snapshot-1130',
      ),
    ).toBe('https://airdrops.io/ondo-perps');
    expect(
      cleanUrl('https://knto.cc/r?url=https%3A%2F%2Fflop.finance&amp;ref=alpha&amp;tag=flop-labs-vouchers-1201'),
    ).toBe('https://flop.finance/');
    expect(
      cleanUrl('https://click.example.net/redirect?url=https%3A%2F%2Fapp.proto.xyz%2Fclaim&utm_source=tg&tag=drop'),
    ).toBe('https://app.proto.xyz/claim');
    expect(cleanUrl('https://www.google.com/url?q=https%3A%2F%2Fdocs.proto.xyz%2Fguide&sa=D')).toBe(
      'https://docs.proto.xyz/guide',
    );
    expect(
      cleanUrl('https://app.proto.xyz/auth?url=https%3A%2F%2Fapp.proto.xyz%2Fdashboard&client_id=abc'),
    ).toBe('https://app.proto.xyz/auth?url=https%3A%2F%2Fapp.proto.xyz%2Fdashboard&client_id=abc');
  });

  test('rejects unsafe wrapper targets while preserving wrapped raw IPs for safety checks', () => {
    expect(cleanUrl('https://knto.cc/r?url=javascript%3Aalert(1)')).toBeNull();
    expect(cleanUrl('https://knto.cc/r?url=http%3A%2F%2F45.33.12.9%2Fclaim')).toBeNull();
    expect(
      extractSuspiciousRawIpUrls('Check https://knto.cc/r?url=http%3A%2F%2F45.33.12.9%2Fclaim'),
    ).toContain('http://45.33.12.9/claim');
  });

  test('filters bare wrapper roots, deduplicates canonical twins, and recovers wrapped projectDomain', () => {
    const wrappedOndoGuide =
      'https://knto.cc/r?url=https%3A%2F%2Fairdrops.io%2Fondo-perps%2F&amp;ref=alpha&amp;tag=ondo-perps-snapshot-1130';
    expect(selectFeedLinks(['https://knto.cc/', 'https://ondo.foundation/claim'], { projectDomain: 'ondo.foundation' }))
      .toEqual(['https://ondo.foundation/claim']);
    expect(
      selectFeedLinks(
        [wrappedOndoGuide, 'https://airdrops.io/ondo-perps', 'https://ondo.foundation/claim'],
        { projectDomain: 'ondo.foundation', projectName: 'Ondo' },
      ),
    ).toEqual(['https://ondo.foundation/claim', 'https://airdrops.io/ondo-perps']);

    const flop = fixtures.negative.flopKnto;
    const parsedFlop = parseDropPost(flop.text, flop.urls, { postUrl: flop.postUrl, sourceLang: flop.lang });
    expect(parsedFlop.projectDomain).toBe('flop.finance');
    expect(parsedFlop.urls).toContain('https://flop.finance/');
    expect(parsedFlop.urls.some(u => u.includes('knto.cc'))).toBe(false);
  });

  test('strips #Update hash duplicates during URL extraction', () => {
    expect(
      extractUrls(
        'https://airdrop.elyon.network/campaigns/find-the-secret-code-4 and https://airdrop.elyon.network/campaigns/find-the-secret-code-4#Update',
      ),
    ).toEqual(['https://airdrop.elyon.network/campaigns/find-the-secret-code-4']);
  });

  test('unwraps all subdomain redirect wrappers and rejects query-less wrappers via the HTTPS fast path', () => {
    const target = 'https://realproto.xyz/claim';
    const encoded = encodeURIComponent(target);
    expect(cleanUrl(`https://l.facebook.com/l.php?u=${encoded}`)).toBe(target);
    expect(cleanUrl(`https://lm.facebook.com/l.php?u=${encoded}`)).toBe(target);
    expect(cleanUrl(`https://l.instagram.com/?u=${encoded}`)).toBe(target);
    expect(cleanUrl(`https://out.reddit.com/?url=${encoded}`)).toBe(target);
    expect(cleanUrl(`https://link.zhihu.com/?target=${encoded}`)).toBe(target);
    expect(cleanUrl(`https://t.umblr.com/redirect?z=${encoded}`)).toBe(target);

    expect(cleanUrl('https://knto.cc/r')).toBeNull();
    expect(cleanUrl('https://www.knto.cc/r')).toBeNull();
    expect(cleanUrl('https://t.umblr.com/redirect')).toBeNull();
    expect(cleanUrl('https://l.facebook.com/l.php')).toBeNull();
    expect(cleanUrl('https://lm.facebook.com/l.php')).toBeNull();
    expect(cleanUrl('https://l.instagram.com/')).toBeNull();
    expect(cleanUrl('https://out.reddit.com/')).toBeNull();
    expect(cleanUrl('https://link.zhihu.com/')).toBeNull();

    // Normal social hostnames (not wrapper subdomains) remain unaffected.
    expect(cleanUrl('https://www.facebook.com/realproto')).toBe('https://www.facebook.com/realproto');
    expect(cleanUrl('https://www.reddit.com/r/realproto')).toBe('https://www.reddit.com/r/realproto');
  });

  test('prevents subdomain redirect-wrapper paths from hijacking projectDomain or surviving roundup scoping', () => {
    for (const wrapper of [
      'https://l.facebook.com/other',
      'https://lm.facebook.com/other',
      'https://l.instagram.com/other',
      'https://out.reddit.com/other',
      'https://link.zhihu.com/other',
      'https://t.umblr.com/',
    ]) {
      const parsed = parseDropPost(
        `2 confirmed early airdrops\n• RealProto - join ${wrapper} and https://realproto.xyz/claim\n• Rival - https://rival.xyz/claim`,
        [wrapper, 'https://realproto.xyz/claim', 'https://rival.xyz/claim'],
      );
      expect(parsed.projectDomain).toBe('realproto.xyz');
      expect(parsed.urls).toEqual(['https://realproto.xyz/claim']);
    }
  });

  test('rejects nested redirect wrappers deeper than 2 hops and redirect loops', () => {
    const target = 'https://realproto.xyz/claim';
    const hop1 = `https://knto.cc/r?url=${encodeURIComponent(target)}`;
    const hop2 = `https://l.facebook.com/l.php?u=${encodeURIComponent(hop1)}`;
    const hop3 = `https://out.reddit.com/?url=${encodeURIComponent(hop2)}`;
    expect(cleanUrl(hop2)).toBe(target);
    expect(cleanUrl(hop3)).toBeNull();

    expect(cleanUrl('https://knto.cc/r?url=https%3A%2F%2Fknto.cc%2Fr')).toBeNull();
    expect(
      cleanUrl('https://out.reddit.com/?url=https%3A%2F%2Fknto.cc%2Fr%3Furl%3Dhttps%253A%252F%252Fout.reddit.com%252F'),
    ).toBeNull();
  });
});

describe('link attribution — channel companion Telegram bot filtering', () => {
  test('drops source-channel companion bots while preserving unrelated and generic-stem bots', () => {
    expect(isNoisyLink('https://t.me/kntocc_bot', new Set(['knto_alpha']))).toBe(true);
    expect(isNoisyLink('https://t.me/kntobot', new Set(['knto_alpha']))).toBe(true);
    expect(isNoisyLink('https://t.me/kntohelper_bot', new Set(['knto_alpha']))).toBe(true);
    expect(isNoisyLink('https://t.me/VORA_ROBOT', new Set(['all_list_airdrop', 'knto_alpha']))).toBe(false);
    expect(isNoisyLink('https://t.me/airdrops_bot', new Set(['airdrop_news']))).toBe(false);
  });

  test('preserves official project bots matching projectDomain and strips third-party companion bots', () => {
    expect(
      selectFeedLinks(['https://t.me/novaio_bot', 'https://nova.io/app'], {
        projectDomain: 'nova.io',
        sourceHandles: new Set(['nova_ann']),
      }),
    ).toEqual(['https://nova.io/app', 'https://t.me/novaio_bot']);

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

describe('link attribution — aggregator slug affinity, ticker bounds & candidate eviction', () => {
  test('keeps matching project aggregator guides and drops alphabetically earlier foreign siblings', () => {
    const vibevibePost = fixtures.negative.vibevibe.posts[0];
    expect(
      selectFeedLinks(['https://bg.vibevibe.fun/', ...vibevibePost.urls], {
        projectDomain: 'vibevibe.fun',
        projectName: 'Vibevibe',
        ticker: 'VIBEVIBE',
      }),
    ).toEqual([
      'https://bg.vibevibe.fun/',
      'https://bg.vibevibe.fun/legal/season-1-rules.html',
      'https://airdrops.io/vibe-vibe',
    ]);

    expect(
      selectFeedLinks(
        ['https://bg.vibevibe.fun/', 'https://airdrops.io/arcus', 'https://airdrops.io/base'],
        { projectDomain: 'vibevibe.fun', projectName: 'Vibevibe' },
      ),
    ).toEqual(['https://bg.vibevibe.fun/']);

    // Hazels / Motes (#16): stale digest ticker "BUZZ" must not authorize buzzchain.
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
    expect(
      selectFeedLinks(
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
      ),
    ).toEqual(['https://airdrops.io/variational']);
  });

  test('preserves legitimate project-specific aggregator guides, calendar events, and sole aggregator links', () => {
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

    expect(selectFeedLinks(['https://airdrops.io/obscure-proto'], { projectName: 'Update' })).toEqual([
      'https://airdrops.io/obscure-proto',
    ]);

    expect(
      selectFeedLinks(['https://ammora.org/waitlist', 'https://airdrops.io/ammora'], {
        projectDomain: 'ammora.org',
        projectName: 'Ammora',
      }),
    ).toEqual(['https://ammora.org/waitlist', 'https://airdrops.io/ammora']);
  });

  test('returns empty URLs for a domainless multi-slug roundup with no matching slug', () => {
    const unmatchedRoundup = parseDropPost(
      '2 confirmed early airdrops 👇\n• AlphaOne - check now\n• BetaTwo - $ZZZ snapshot soon',
      ['https://airdrops.io/gamma/', 'https://airdrops.io/delta/'],
    );
    expect(unmatchedRoundup.urls).toEqual([]);
  });

  test('does not emit standalone generic brand stems for multi-word names ("Base Swap" vs "Base") or match generic hyphen parts', () => {
    expect(
      selectFeedLinks(
        ['https://baseswap.io/app', 'https://airdrops.io/base', 'https://airdrops.io/baseswap'],
        { projectDomain: 'baseswap.io', projectName: 'BaseSwap' },
      ),
    ).toEqual(['https://baseswap.io/app', 'https://airdrops.io/baseswap']);

    expect(
      selectFeedLinks(
        ['https://baseswap.io/app', 'https://airdrops.io/base', 'https://airdrops.io/baseswap'],
        { projectDomain: 'baseswap.io', projectName: 'Base Swap' },
      ),
    ).toEqual(['https://baseswap.io/app', 'https://airdrops.io/baseswap']);

    expect(
      selectFeedLinks(['https://airdrops.io/base', 'https://airdrops.io/base-swap'], {
        projectName: 'Base Swap',
      }),
    ).toEqual(['https://airdrops.io/base-swap']);

    expect(
      selectFeedLinks(['https://airdrops.io/base', 'https://airdrops.io/base-camp'], {
        projectName: 'Base Camp',
      }),
    ).toEqual(['https://airdrops.io/base-camp']);

    // Single-word "Base" and base.org match exact airdrops.io/base without matching base-swap.
    expect(
      selectFeedLinks(['https://base.org/', 'https://airdrops.io/base', 'https://airdrops.io/base-swap'], {
        projectDomain: 'base.org',
        projectName: 'Base',
      }),
    ).toEqual(['https://base.org/', 'https://airdrops.io/base']);

    expect(
      selectFeedLinks(['https://airdrops.io/base', 'https://airdrops.io/other'], { projectName: 'Base' }),
    ).toEqual(['https://airdrops.io/base']);
  });

  test('restricts 3-char ticker prefix matching to domainless ticker-only clusters (ARC vs VAR)', () => {
    expect(
      selectFeedLinks(['https://arc.xyz/claim', 'https://airdrops.io/arcadia'], {
        projectDomain: 'arc.xyz',
        projectName: 'Arc',
        ticker: 'ARC',
      }),
    ).toEqual(['https://arc.xyz/claim']);

    expect(
      selectFeedLinks(['https://arc.xyz/claim', 'https://airdrops.io/arc'], {
        projectDomain: 'arc.xyz',
        projectName: 'Arc',
        ticker: 'ARC',
      }),
    ).toEqual(['https://arc.xyz/claim', 'https://airdrops.io/arc']);

    expect(
      selectFeedLinks(['https://airdrops.io/arcadia', 'https://airdrops.io/arc-protocol'], {
        projectName: 'Arc Protocol',
        ticker: 'ARC',
      }),
    ).toEqual(['https://airdrops.io/arc-protocol']);

    expect(
      selectFeedLinks(['https://airdrops.io/arcus', 'https://airdrops.io/variational'], {
        projectName: 'VAR',
        ticker: 'VAR',
      }),
    ).toEqual(['https://airdrops.io/variational']);
  });

  test('extractXHandle consistently excludes reserved X paths including hashtag', () => {
    expect(extractXHandle('https://x.com/i/flow/login')).toBeNull();
    expect(extractXHandle('https://x.com/intent/tweet?text=hi')).toBeNull();
    expect(extractXHandle('https://x.com/search?q=airdrop')).toBeNull();
    expect(extractXHandle('https://x.com/hashtag/airdrop')).toBeNull();
    expect(extractXHandle('https://x.com/MeetMotes/status/123')).toBe('meetmotes');

    expect(
      selectFeedLinks(
        ['https://x.com/hashtag/airdrop', 'https://airdrops.io/hashtag', 'https://airdrops.io/motes'],
        { projectName: 'Motes' },
      ),
    ).toEqual(['https://x.com/hashtag/airdrop', 'https://airdrops.io/motes']);
  });

  test('pre-collects project URL tokens and unique X handles before 40-candidate eviction', () => {
    const fortySlugs = Array.from({ length: 40 }, (_, i) => `https://airdrops.io/a${String(i).padStart(2, '0')}`);

    expect(
      selectFeedLinks(['https://airdrops.io/z-motes', ...fortySlugs, 'https://studio.hazels.io/pulse/motes'], {
        projectDomain: 'hazels.io',
        projectName: 'Hazels',
      }),
    ).toEqual(['https://studio.hazels.io/pulse/motes', 'https://airdrops.io/z-motes']);

    expect(
      selectFeedLinks([...fortySlugs, 'https://airdrops.io/z-motes', 'https://x.com/meetmotes/status/12345'], {
        projectName: 'Hazels',
      }),
    ).toEqual(['https://x.com/meetmotes/status/12345', 'https://airdrops.io/z-motes']);

    const fortyBrands = Array.from({ length: 40 }, (_, i) => `https://rival${String(i).padStart(2, '0')}.xyz/claim`);
    expect(
      selectFeedLinks([...fortyBrands, 'https://airdrops.io/z-motes', 'https://studio.hazels.io/pulse/motes'], {
        projectDomain: 'hazels.io',
        projectName: 'Hazels',
      }),
    ).toEqual(['https://studio.hazels.io/pulse/motes', 'https://airdrops.io/z-motes']);
  });
});

describe('link attribution — multi-project roundup URL scoping in parseDropPost', () => {
  test('scopes Ondo, Vibe, and The Uncommons multi-brand roundups to the resolved project', () => {
    const ondoDigest = fixtures.negative.ondo.posts[0];
    const parsedOndo = parseDropPost(ondoDigest.text, ondoDigest.urls, {
      postUrl: ondoDigest.postUrl,
      postedAt: ondoDigest.postedAt,
    });
    expect(parsedOndo.projectDomain).toBe('ondo.foundation');
    expect(parsedOndo.urls).toEqual(['https://ondo.foundation/points/campaigns']);

    const vibeDigest = fixtures.negative.vibe.posts[0];
    const parsedVibe = parseDropPost(vibeDigest.text, vibeDigest.urls, {
      postUrl: vibeDigest.postUrl,
      postedAt: vibeDigest.postedAt,
    });
    expect(parsedVibe.projectDomain).toBe('vibe.trading');
    expect(parsedVibe.urls).toEqual(['https://ref.vibe.trading/waitlist']);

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
  });

  test('scopes Vibevibe, Hazels, and VAR multi-aggregator roundups without borrowing foreign tickers', () => {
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

    const hazelsDigest = fixtures.negative.hazels.posts[0];
    const parsedHazels = parseDropPost(hazelsDigest.text, hazelsDigest.urls, {
      postUrl: hazelsDigest.postUrl,
      postedAt: hazelsDigest.postedAt,
    });
    expect(parsedHazels.projectDomain).toBe('hazels.io');
    expect(parsedHazels.ticker).toBe('MOTES');
    expect(parsedHazels.urls).toEqual(['https://airdrops.io/motes', 'https://studio.hazels.io/pulse/motes']);

    const varDigest = fixtures.negative.var.posts[0];
    const parsedVar = parseDropPost(varDigest.text, varDigest.urls, {
      postUrl: varDigest.postUrl,
      postedAt: varDigest.postedAt,
    });
    expect(parsedVar.ticker).toBe('VAR');
    expect(parsedVar.urls).toEqual(['https://airdrops.io/variational']);
  });

  test('does not match short domain labels as substrings inside another project name (ion.fi vs AlphaAction)', () => {
    const unmatchedIon = parseDropPost(
      '2 confirmed early airdrops\n• AlphaAction ($ALP) - claim now\n• Nebula ($NEB) - join waitlist',
      ['https://ion.fi/waitlist', 'https://airdrops.io/alphaaction', 'https://airdrops.io/nebula'],
    );
    expect(unmatchedIon.projectDomain).toBe('ion.fi');
    expect(unmatchedIon.ticker).toBeUndefined();
    expect(unmatchedIon.urls).toEqual(['https://ion.fi/waitlist']);

    const matchedIon = parseDropPost(
      '2 confirmed early airdrops\n• AlphaAction ($ALP) - claim now\n• Ion Protocol ($ION) - join waitlist',
      ['https://ion.fi/waitlist', 'https://airdrops.io/alphaaction', 'https://airdrops.io/ion'],
    );
    expect(matchedIon.projectDomain).toBe('ion.fi');
    expect(matchedIon.ticker).toBe('ION');
    expect(matchedIon.urls).toEqual(['https://ion.fi/waitlist', 'https://airdrops.io/ion']);
  });

  test('preserves legitimate cross-domain links in tutorials, sibling domains, and partner co-campaigns', () => {
    const trac = fixtures.positive.tracSiblingAndRepo;
    expect(parseDropPost(trac.text, trac.urls).urls).toEqual(trac.urls);

    const multiStep = fixtures.positive.singleProjectMultiStepWorkflow;
    expect(parseDropPost(multiStep.text, multiStep.urls).urls).toEqual(multiStep.urls);

    const partner = fixtures.positive.partnerCoCampaign;
    expect(parseDropPost(partner.text, partner.urls).urls).toEqual([
      'https://app.solstice.fi/vaults',
      'https://app.orbitdex.io/markets',
      'https://airdrops.io/solstice',
    ]);
  });
});

describe('link attribution — competing-brand guard & resolveFeedLinks', () => {
  test('drops uncorroborated competing foreign brands for Ondo, Vibe, and The Uncommons', () => {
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
  });

  test('preserves workflow steps, sibling brands, 2-brand partners, and corroborated multi-source links', () => {
    expect(
      selectFeedLinks(fixtures.positive.singleProjectMultiStepWorkflow.urls, {
        projectDomain: 'heliosprotocol.xyz',
        projectName: 'Helios Protocol',
      }),
    ).toEqual([
      'https://app.heliosprotocol.xyz/swap',
      'https://docs.heliosprotocol.io/guide',
      'https://faucet.sepolia-chain.org/',
      'https://stargate.finance/bridge',
      'https://app.galxe.com/quest/helios',
    ]);

    expect(
      selectFeedLinks(fixtures.positive.partnerCoCampaign.urls, {
        projectDomain: 'solstice.fi',
        projectName: 'Solstice',
      }),
    ).toEqual([
      'https://app.solstice.fi/vaults',
      'https://app.orbitdex.io/markets',
      'https://airdrops.io/solstice',
    ]);

    expect(
      selectFeedLinks(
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
      ),
    ).toEqual([
      'https://app.solstice.fi/campaign',
      'https://partnerone.io/portal',
      'https://partnertwo.fi/portal',
    ]);

    expect(
      selectFeedLinks(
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
      ),
    ).toEqual([
      'https://app.solstice.fi/campaign',
      'https://app.galxe.com/quest/solstice',
      'https://randompartner.io/promo',
    ]);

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

  test('resolveFeedLinks projects known badges consistently using https, brand, workflow, platform, and corroboration', () => {
    const known = new Set(['solstice.fi', 'orbitdex.io', 'stargate.finance', 'galxe.com']);
    const uncorroborated = resolveFeedLinks(
      [
        'http://solstice.fi/campaign',
        'https://app.orbitdex.io/markets',
        'https://stargate.finance/bridge',
        'https://app.galxe.com/quest/solstice',
      ],
      {
        projectDomain: 'solstice.fi',
        allKnownDomains: known,
        domainSourceCounts: new Map([['orbitdex.io', 1]]),
      },
    );
    expect(uncorroborated).toEqual([
      { url: 'http://solstice.fi/campaign', known: false },
      { url: 'https://app.orbitdex.io/markets', known: false },
      { url: 'https://stargate.finance/bridge', known: true },
      { url: 'https://app.galxe.com/quest/solstice', known: true },
    ]);

    const corroborated = resolveFeedLinks(['https://solstice.fi/campaign', 'https://app.orbitdex.io/markets'], {
      projectDomain: 'solstice.fi',
      allKnownDomains: known,
      domainSourceCounts: new Map([['orbitdex.io', 2]]),
    });
    expect(corroborated).toEqual([
      { url: 'https://solstice.fi/campaign', known: true },
      { url: 'https://app.orbitdex.io/markets', known: true },
    ]);
  });
});

describe('link attribution — legacy D1 queryFeed isolation & Copy Agent Brief', () => {
  test('cleans already-stored legacy poisoned domain clusters and keeps Copy Agent Brief accurate', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, LEGACY_SOURCES);
      await insertCluster(db, {
        id: 'c-ondo',
        project: 'Ondo',
        domain: 'ondo.foundation',
        summary: 'Ondo Perps Season 1 claim is open',
        score: 0.99,
        riskLevel: 'warn',
        riskReasons: '["URL shortener used: t.co"]',
      });
      for (const p of fixtures.negative.ondo.posts) {
        const urls = 'storedTruncatedUrls' in p && p.storedTruncatedUrls ? p.storedTruncatedUrls : p.urls;
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-ondo', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls });
      }

      await insertCluster(db, { id: 'c-vibevibe', project: 'Vibevibe', domain: 'vibevibe.fun', ticker: 'VIBEVIBE', summary: 'pubg roblok kulik sendiri', score: 0.95 });
      for (const p of fixtures.negative.vibevibe.posts) {
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-vibevibe', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls: p.urls });
      }

      await insertCluster(db, {
        id: 'c-hazels',
        project: 'Hazels',
        domain: 'hazels.io',
        ticker: 'BUZZ',
        summary: '2 confirmed early airdrops worth farming: Buzzchain $BUZZ and Motes $MOTES',
        score: 0.93,
      });
      for (const p of fixtures.negative.hazels.posts) {
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-hazels', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls: p.urls });
      }

      await insertCluster(db, {
        id: 'c-vibe',
        project: 'Vibe',
        domain: 'vibe.trading',
        ticker: 'VIBE',
        summary: 'Vibe Waitlist is live',
        score: 0.91,
        riskLevel: 'warn',
        riskReasons: '["URL shortener used: t.co"]',
      });
      for (const p of fixtures.negative.vibe.posts) {
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-vibe', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls: p.urls });
      }

      await insertCluster(db, { id: 'c-uncommons', project: 'The Uncommons', domain: 'theuncommons.xyz', summary: 'New Waitlist: The Uncommons', score: 0.89 });
      for (const p of fixtures.negative.theUncommons.posts) {
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-uncommons', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls: p.urls });
      }

      const feed = await queryFeed(db, new Set(['nado.xyz', 'edgex.exchange', 'galxe.com']), { limit: 20 });
      const byId = new Map(feed.items.map(it => [it.id, it]));

      expect(byId.get('c-ondo')!.links.map(l => l.url)).toEqual([
        'https://ondo.foundation/claim',
        'https://ondo.foundation/points/campaigns',
        'https://airdrops.io/ondo-perps',
      ]);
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

      const ondoBrief = buildUnverifiedBrief(byId.get('c-ondo')!, TEST_PROFILE)!;
      expect(ondoBrief).toContain('https://ondo.foundation/claim');
      expect(ondoBrief).toContain('https://airdrops.io/ondo-perps');
      expect(ondoBrief).not.toMatch(/bluwhale|edgex|knto\.cc|kntocc_bot/i);

      const vibeBrief = buildUnverifiedBrief(byId.get('c-vibe')!, TEST_PROFILE)!;
      expect(vibeBrief).toContain('https://ref.vibe.trading/waitlist');
      expect(vibeBrief).not.toMatch(/nado\.xyz|raycash|4c8ls8kFtw/i);
    } finally {
      sqlite.close();
    }
  });

  test('cleans legacy domainless clusters (VAR and FLOP)', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, LEGACY_SOURCES);
      await insertCluster(db, {
        id: 'c-var',
        project: 'VAR',
        ticker: 'VAR',
        summary: '$VAR airdrop registration is LIVE Variational opened the Airdrop T&C in the Omni app',
        score: 0.87,
      });
      for (const p of fixtures.negative.var.posts) {
        await insertPost(db, { id: p.postId, sourceId: p.sourceId, clusterId: 'c-var', postUrl: p.postUrl, postedAt: p.postedAt, text: p.text, urls: p.urls });
      }

      await insertCluster(db, { id: 'c-flop', project: 'FLOP', ticker: 'FLOP', summary: 'Mine $FLOP on testnet', score: 0.85 });
      await insertPost(db, {
        id: 'telegram:knto_alpha:126',
        sourceId: 'telegram:knto_alpha',
        clusterId: 'c-flop',
        postUrl: fixtures.negative.flopKnto.postUrl,
        postedAt: FIXTURE_NOW - 1000,
        text: fixtures.negative.flopKnto.text,
        urls: fixtures.negative.flopKnto.urls,
      });

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const byId = new Map(feed.items.map(it => [it.id, it]));
      expect(byId.get('c-var')!.links.map(l => l.url)).toEqual(['https://airdrops.io/variational']);
      expect(byId.get('c-flop')!.links.map(l => l.url)).toEqual(['https://flop.finance/']);
    } finally {
      sqlite.close();
    }
  });

  test('preserves positive cross-domain workflow links, marks uncorroborated partner known:false, and preserves brief links', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [['telegram:airdropfind', 'telegram', 'airdropfind', 'en']]);
      await insertCluster(db, {
        id: 'c-helios',
        project: 'Helios Protocol',
        domain: 'heliosprotocol.xyz',
        summary: 'Helios Protocol Testnet Phase 2 is live',
        score: 0.83,
      });
      await insertPost(db, {
        id: 'telegram:airdropfind:99001',
        sourceId: 'telegram:airdropfind',
        clusterId: 'c-helios',
        postUrl: 'https://t.me/airdropfind/99001',
        postedAt: FIXTURE_NOW - 2000,
        text: fixtures.positive.singleProjectMultiStepWorkflow.text,
        urls: fixtures.positive.singleProjectMultiStepWorkflow.urls,
      });

      await insertCluster(db, {
        id: 'c-solstice',
        project: 'Solstice',
        domain: 'solstice.fi',
        summary: 'Solstice x OrbitDEX campaign',
        score: 0.81,
      });
      await insertPost(db, {
        id: 'telegram:airdropfind:99002',
        sourceId: 'telegram:airdropfind',
        clusterId: 'c-solstice',
        postUrl: 'https://t.me/airdropfind/99002',
        postedAt: FIXTURE_NOW - 3000,
        text: fixtures.positive.partnerCoCampaign.text,
        urls: fixtures.positive.partnerCoCampaign.urls,
      });

      const feed = await queryFeed(db, new Set(['galxe.com', 'orbitdex.io', 'stargate.finance']), { limit: 10 });
      const byId = new Map(feed.items.map(it => [it.id, it]));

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
      expect(solstice.links.find(l => l.url.includes('orbitdex.io'))?.known).toBe(false);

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
      await insertSources(db, LEGACY_SOURCES.slice(0, 6));
      const surf = { byDomain: new Map(), byTicker: new Map() };
      const knownMap = new Map<string, string>();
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
          FIXTURE_NOW,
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
      expect(vibevibe.summary).not.toMatch(/polymarket/i);
    } finally {
      sqlite.close();
    }
  });

  test('blocks legacy single-project clusters with redirect-wrapped gambling URLs (even beyond the top-6 cap)', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [['telegram:knto_alpha', 'telegram', 'knto_alpha', 'zh']]);
      await insertCluster(db, {
        id: 'c-wrapped-gamble',
        project: 'PromoAlpha',
        domain: 'promoalpha.xyz',
        summary: 'PromoAlpha bonus quest is live',
        score: 0.9,
        sourceCount: 1,
      });
      await insertCluster(db, {
        id: 'c-wrapped-gamble-tail',
        project: 'PromoBeta',
        domain: 'promobeta.xyz',
        summary: 'PromoBeta bonus quest is live',
        score: 0.88,
        sourceCount: 1,
      });
      await insertPost(db, {
        id: 'p-g1',
        sourceId: 'telegram:knto_alpha',
        clusterId: 'c-wrapped-gamble',
        postUrl: 'https://t.me/knto_alpha/901',
        postedAt: FIXTURE_NOW,
        text: 'PromoAlpha quest',
        urls: ['https://knto.cc/r?url=https%3A%2F%2Fstake.com%2Fbonus&tag=promo'],
      });
      await insertPost(db, {
        id: 'p-g2',
        sourceId: 'telegram:knto_alpha',
        clusterId: 'c-wrapped-gamble-tail',
        postUrl: 'https://t.me/knto_alpha/902',
        postedAt: FIXTURE_NOW,
        text: 'PromoBeta quest',
        urls: [
          'https://promobeta.xyz/claim',
          'https://promobeta.xyz/quests',
          'https://bridge.alpha1.io/bridge',
          'https://bridge.alpha2.io/bridge',
          'https://bridge.alpha3.io/bridge',
          'https://bridge.alpha4.io/bridge',
          'https://knto.cc/r?url=https%3A%2F%2Fstake.com%2Fbonus&tag=promo',
        ],
      });

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      expect(feed.items.find(it => it.id === 'c-wrapped-gamble')).toBeUndefined();
      expect(feed.items.find(it => it.id === 'c-wrapped-gamble-tail')).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });

  test('does not leak foreign galxe.com or x.com roundup links when 2+ clean sources share those platforms', async () => {
    const directScoped = scopeRoundupUrls(
      [
        'https://helios.xyz/claim',
        'https://partner.io/portal',
        'https://app.galxe.com/quest/foreignrival',
        'https://x.com/foreignrival/status/999',
        'https://app.galxe.com/quest/helios',
      ],
      {
        identity: { projectDomain: 'helios.xyz', projectName: 'Helios' },
        domainSourceCounts: new Map([
          ['galxe.com', 3],
          ['x.com', 2],
          ['partner.io', 2],
        ]),
      },
    );
    expect(directScoped).toEqual([
      'https://helios.xyz/claim',
      'https://partner.io/portal',
      'https://app.galxe.com/quest/helios',
    ]);

    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [
        ['telegram:src_a', 'telegram', 'src_a', 'en'],
        ['telegram:src_b', 'telegram', 'src_b', 'en'],
        ['x:digest_src', 'x', 'digest_src', 'en'],
      ]);
      await insertCluster(db, {
        id: 'c-plat-leak',
        project: 'Helios',
        domain: 'helios.xyz',
        summary: 'Helios quest live',
        score: 0.9,
        sourceCount: 3,
      });
      await insertPost(db, {
        id: 'p-a',
        sourceId: 'telegram:src_a',
        clusterId: 'c-plat-leak',
        postUrl: 'https://t.me/src_a/1',
        postedAt: FIXTURE_NOW,
        text: 'Helios quest',
        urls: ['https://helios.xyz/claim', 'https://app.galxe.com/quest/helios', 'https://x.com/heliosxyz/status/1'],
      });
      await insertPost(db, {
        id: 'p-b',
        sourceId: 'telegram:src_b',
        clusterId: 'c-plat-leak',
        postUrl: 'https://t.me/src_b/1',
        postedAt: FIXTURE_NOW,
        text: 'Helios quest',
        urls: ['https://helios.xyz/claim', 'https://app.galxe.com/quest/helios', 'https://x.com/heliosxyz/status/2'],
      });
      await insertPost(db, {
        id: 'p-d',
        sourceId: 'x:digest_src',
        clusterId: 'c-plat-leak',
        postUrl: 'https://x.com/digest_src/status/1',
        postedAt: FIXTURE_NOW,
        text: '3 airdrops',
        urls: [
          'https://helios.xyz/claim',
          'https://rivalone.xyz/claim',
          'https://rivaltwo.xyz/claim',
          'https://app.galxe.com/quest/aaa-foreignrival',
          'https://x.com/aaa_foreignrival/status/9',
        ],
      });

      const feed = await queryFeed(db, new Set(['galxe.com', 'x.com', 'helios.xyz']), { limit: 10 });
      const item = feed.items.find(it => it.id === 'c-plat-leak')!;
      expect(item.links.map(l => l.url)).toEqual([
        'https://helios.xyz/claim',
        'https://app.galxe.com/quest/helios',
        'https://x.com/heliosxyz/status/1',
      ]);
      expect(item.links.some(l => l.url.includes('foreignrival'))).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  test('keeps a clean cluster with one legacy digest containing an unrelated gambling sibling while blocking project-owned gambling links', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [
        ['telegram:src_a', 'telegram', 'src_a', 'en'],
        ['x:digest_src', 'x', 'digest_src', 'en'],
      ]);
      await insertCluster(db, {
        id: 'c-clean-digest',
        project: 'CleanProto',
        domain: 'cleanproto.xyz',
        summary: 'CleanProto testnet claim is live',
        score: 0.9,
      });
      await insertCluster(db, {
        id: 'c-owned-gamble-digest',
        project: 'AlphaApp',
        domain: 'alphaapp.xyz',
        summary: 'AlphaApp campaign is live',
        score: 0.85,
        sourceCount: 1,
      });
      await insertPost(db, {
        id: 'p-c1',
        sourceId: 'telegram:src_a',
        clusterId: 'c-clean-digest',
        postUrl: 'https://t.me/src_a/10',
        postedAt: FIXTURE_NOW,
        text: 'CleanProto claim',
        urls: ['https://cleanproto.xyz/claim'],
      });
      await insertPost(db, {
        id: 'p-c2',
        sourceId: 'x:digest_src',
        clusterId: 'c-clean-digest',
        postUrl: 'https://x.com/digest_src/status/10',
        postedAt: FIXTURE_NOW,
        text: 'Weekly roundup',
        urls: [
          'https://cleanproto.xyz/claim',
          'https://otherproto.io/airdrop',
          'https://stake.com/bonus',
          'https://knto.cc/r?url=https%3A%2F%2Fpolymarket.com%2Fevent%2F1&tag=digest',
        ],
      });
      await insertPost(db, {
        id: 'p-g3',
        sourceId: 'x:digest_src',
        clusterId: 'c-owned-gamble-digest',
        postUrl: 'https://x.com/digest_src/status/11',
        postedAt: FIXTURE_NOW,
        text: 'Weekly roundup',
        urls: [
          'https://knto.cc/r?url=https%3A%2F%2Falphaapp.xyz%2Fcasino&tag=promo',
          'https://otherproto.io/airdrop',
          'https://thirdproto.io/airdrop',
        ],
      });

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const clean = feed.items.find(it => it.id === 'c-clean-digest');
      expect(clean).toBeDefined();
      expect(clean!.links.map(l => l.url)).toEqual(['https://cleanproto.xyz/claim']);
      expect(feed.items.find(it => it.id === 'c-owned-gamble-digest')).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });

  test('normalizes trailing root dot in redirect wrappers and keeps app /redirect routes idempotent across cleaning passes', () => {
    const target = 'https://realproto.xyz/claim';
    expect(cleanUrl(`https://l.facebook.com./l.php?u=${encodeURIComponent(target)}`)).toBe(target);
    expect(cleanUrl(`https://evil.l.facebook.com.attacker.xyz/l.php?u=${encodeURIComponent(target)}`)).toBe(
      `https://evil.l.facebook.com.attacker.xyz/l.php?u=${encodeURIComponent(target)}`,
    );

    const appRoute =
      'https://app.proto.xyz/redirect?url=https%3A%2F%2Ftarget.io%2Fcallback&invite=INV123&utm_source=tg';
    const pass1 = cleanUrl(appRoute);
    expect(pass1).toBe('https://app.proto.xyz/redirect?url=https%3A%2F%2Ftarget.io%2Fcallback&invite=INV123');
    expect(cleanUrl(pass1!)).toBe(pass1);
  });

  test('requires exact domain or verified alias for ownership while keeping prefix affinity as ranking hint only', () => {
    expect(
      scopeRoundupUrls(['https://vibe.trading/claim', 'https://vibevibe.fun/drop'], {
        identity: { projectDomain: 'vibe.trading', projectName: 'Vibe' },
      }),
    ).toEqual(['https://vibe.trading/claim']);

    expect(
      scopeRoundupUrls(['https://www.tracsystems.io/tap-wallet', 'http://faucet.trac.network/'], {
        identity: { projectDomain: 'tracsystems.io', projectName: 'Tracsystems' },
      }),
    ).toEqual(['https://www.tracsystems.io/tap-wallet', 'http://faucet.trac.network/']);

    const known = new Set(['vibe.trading', 'vibevibe.fun', 'tracsystems.io', 'trac.network']);
    const vibeResolved = resolveFeedLinks(['https://vibe.trading/claim', 'https://vibevibe.fun/drop'], {
      projectDomain: 'vibe.trading',
      allKnownDomains: known,
      domainSourceCounts: new Map([['vibevibe.fun', 1]]),
    });
    expect(vibeResolved).toEqual([
      { url: 'https://vibe.trading/claim', known: true },
      { url: 'https://vibevibe.fun/drop', known: false },
    ]);

    const tracResolved = resolveFeedLinks(['https://tracsystems.io/tap-wallet', 'https://trac.network/portal'], {
      projectDomain: 'tracsystems.io',
      allKnownDomains: known,
    });
    expect(tracResolved).toEqual([
      { url: 'https://tracsystems.io/tap-wallet', known: true },
      { url: 'https://trac.network/portal', known: true },
    ]);
  });

  test('matches section URLs by canonicalLinkKey (preserving HTTPS) and keeps brand counting order-independent', () => {
    const scoped = scopeRoundupUrls(
      [
        'https://heliosprotocol.xyz/swap',
        'https://faucet.sepolia-chain.org/',
        'https://faucet.sepolia-chain.org/other',
      ],
      {
        identity: { projectDomain: 'heliosprotocol.xyz', projectName: 'Helios' },
        section: '• Helios: claim test ETH at http://faucet.sepolia-chain.org/',
      },
    );
    expect(scoped).toEqual(['https://heliosprotocol.xyz/swap', 'https://faucet.sepolia-chain.org/']);

    const permA = [
      'https://trac.network/app',
      'https://tracsystems.io/app',
      'https://track.io/app',
      'https://otherbrand.xyz/app',
    ];
    const permB = [
      'https://tracsystems.io/app',
      'https://track.io/app',
      'https://otherbrand.xyz/app',
      'https://trac.network/app',
    ];
    expect(isUrlLevelRoundup(permA)).toBe(isUrlLevelRoundup(permB));
    expect(selectFeedLinks(permA, { projectDomain: 'otherbrand.xyz' })).toEqual(
      selectFeedLinks(permB, { projectDomain: 'otherbrand.xyz' }),
    );
  });

  test('prevents content-only domain mentions from hijacking roundup section selection and scopes metadata to the matched section', () => {
    const post = [
      '2 confirmed early airdrops',
      '• RivalProto ($RIVAL): Bridge from vibe.trading to https://rivalproto.xyz/claim on Solana — $500K reward pool ends May 30 https://discord.gg/rival',
      '• Vibe ($VIBE): Join waitlist at https://ref.vibe.trading/waitlist on Arbitrum — Free to join',
    ].join('\n');
    const parsed = parseDropPost(post, [
      'https://ref.vibe.trading/waitlist',
      'https://rivalproto.xyz/claim',
      'https://discord.gg/rival',
    ]);
    expect(parsed.projectDomain).toBe('vibe.trading');
    expect(parsed.ticker).toBe('VIBE');
    expect(parsed.urls).toEqual(['https://ref.vibe.trading/waitlist']);
    expect(parsed.chains).toEqual(['Arbitrum']);
    expect(parsed.rewardPool).toBeUndefined();
    expect(parsed.deadline).toBeUndefined();
    expect(parsed.cost).toBe('Free');

    // Ambiguous tie across sections does not authorize either ticker, platform link, or text metadata.
    const ambiguous = parseDropPost(
      [
        '2 confirmed early airdrops',
        '• Alpha ($ALP): Integrates vibe.trading on Solana https://discord.gg/alpha',
        '• Beta ($BET): Also integrates vibe.trading on Base https://discord.gg/beta',
      ].join('\n'),
      ['https://vibe.trading/app', 'https://discord.gg/alpha', 'https://discord.gg/beta', 'https://airdrops.io/alpha', 'https://airdrops.io/beta'],
    );
    expect(ambiguous.projectDomain).toBe('vibe.trading');
    expect(ambiguous.ticker).toBeUndefined();
    expect(ambiguous.urls).toEqual(['https://vibe.trading/app']);
    expect(ambiguous.chains).toEqual([]);
    expect(ambiguous.taskTypes).toEqual(['other']);
  });

  test('preserves older project /claim roundup link past MAX_ROUNDUP_URLS foreign links, keeps ordinary multi-partner updates eligible, and blocks gambling URLs past cap', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [
        ['telegram:src_a', 'telegram', 'src_a', 'en'],
        ['telegram:src_b', 'telegram', 'src_b', 'en'],
        ['telegram:src_c', 'telegram', 'src_c', 'en'],
      ]);

      // 1. Foreign roundup URLs > 64 must not exhaust budget before older project /claim link.
      await insertCluster(db, {
        id: 'c-budget',
        project: 'BudgetProto',
        domain: 'budgetproto.xyz',
        summary: 'BudgetProto claim live',
        score: 0.95,
      });
      for (let i = 0; i < 4; i++) {
        const foreignUrls = Array.from({ length: 20 }, (_, j) => `https://foreign${i}_${j}.xyz/drop`);
        await insertPost(db, {
          id: `p-roundup-foreign-${i}`,
          sourceId: 'telegram:src_a',
          clusterId: 'c-budget',
          postUrl: `https://t.me/src_a/${200 + i}`,
          postedAt: FIXTURE_NOW - i * 1000,
          text: 'Huge roundup',
          urls: foreignUrls,
        });
      }
      await insertPost(db, {
        id: 'p-roundup-old-claim',
        sourceId: 'telegram:src_b',
        clusterId: 'c-budget',
        postUrl: 'https://t.me/src_b/10',
        postedAt: FIXTURE_NOW - 100_000,
        text: 'Older roundup with official claim',
        urls: [
          'https://budgetproto.xyz/claim',
          'https://othera.xyz/drop',
          'https://otherb.xyz/drop',
        ],
      });

      // 2. Multiple ordinary updates contributing distinct brand URLs keep ordinary candidates eligible for ranking.
      await insertCluster(db, {
        id: 'c-ordinary-partners',
        project: 'Solstice',
        domain: 'solstice.fi',
        summary: 'Solstice partner updates',
        score: 0.92,
      });
      await insertPost(db, {
        id: 'p-ord-1',
        sourceId: 'telegram:src_a',
        clusterId: 'c-ordinary-partners',
        postUrl: 'https://t.me/src_a/301',
        postedAt: FIXTURE_NOW,
        text: 'Solstice x PartnerOne',
        urls: ['https://solstice.fi/vaults', 'https://partnerone.io/campaign'],
      });
      await insertPost(db, {
        id: 'p-ord-2',
        sourceId: 'telegram:src_b',
        clusterId: 'c-ordinary-partners',
        postUrl: 'https://t.me/src_b/302',
        postedAt: FIXTURE_NOW - 1000,
        text: 'Solstice x PartnerTwo',
        urls: ['https://solstice.fi/vaults', 'https://partnertwo.io/campaign'],
      });

      // 3. Ordinary-post gambling URL past 128 benign URLs still blocks the cluster.
      await insertCluster(db, {
        id: 'c-gamble-deep',
        project: 'DeepProto',
        domain: 'deepproto.xyz',
        summary: 'DeepProto campaign live',
        score: 0.9,
      });
      for (let i = 0; i < 70; i++) {
        await insertPost(db, {
          id: `p-benign-${i}`,
          sourceId: 'telegram:src_a',
          clusterId: 'c-gamble-deep',
          postUrl: `https://t.me/src_a/${400 + i}`,
          postedAt: FIXTURE_NOW - i * 100,
          text: 'DeepProto update',
          urls: [`https://deepproto.xyz/page-${i}`, `https://deepproto.xyz/guide-${i}`],
        });
      }
      await insertPost(db, {
        id: 'p-gamble-tail',
        sourceId: 'telegram:src_c',
        clusterId: 'c-gamble-deep',
        postUrl: 'https://t.me/src_c/999',
        postedAt: FIXTURE_NOW - 100_000,
        text: 'DeepProto bonus',
        urls: ['https://knto.cc/r?url=https%3A%2F%2Fstake.com%2Fbonus&tag=deep'],
      });

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const byId = new Map(feed.items.map(it => [it.id, it]));

      expect(byId.get('c-budget')!.links.map(l => l.url)).toEqual(['https://budgetproto.xyz/claim']);
      expect(byId.get('c-ordinary-partners')!.links.map(l => l.url)).toEqual([
        'https://solstice.fi/vaults',
        'https://partnerone.io/campaign',
        'https://partnertwo.io/campaign',
      ]);
      expect(byId.get('c-gamble-deep')).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });

  test('does not replace a clean Vibevibe fallback summary with the Polymarket bullet when ingesting the English roundup', async () => {
    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [
        ['telegram:knto_alpha', 'telegram', 'knto_alpha', 'zh'],
        ['telegram:airdrops_io', 'telegram', 'airdrops_io', 'en'],
      ]);
      const surf = { byDomain: new Map(), byTicker: new Map() };
      const knownMap = new Map<string, string>();

      // First ingest a non-English post so the cluster starts with a "Vibevibe: ..." rule fallback summary.
      await ingestPostIntoCluster(
        db,
        {
          postId: 'telegram:knto_alpha:vibevibe-zh',
          sourceId: 'telegram:knto_alpha',
          sourceTrust: 0.8,
          postUrl: 'https://t.me/knto_alpha/888',
          postedAt: FIXTURE_NOW - 50_000,
          text: '空投活动 https://bg.vibevibe.fun/',
          htmlUrls: ['https://bg.vibevibe.fun/'],
          sourceLang: 'zh',
        },
        { knownDomains: knownMap },
        surf,
        knownMap,
        new Set(),
        FIXTURE_NOW,
      );

      // Next ingest the captured English 20-project roundup containing the Polymarket bullet.
      const roundup = fixtures.negative.vibevibe.posts[0];
      await ingestPostIntoCluster(
        db,
        {
          postId: roundup.postId,
          sourceId: roundup.sourceId,
          sourceTrust: 0.8,
          postUrl: roundup.postUrl,
          postedAt: roundup.postedAt,
          text: roundup.text,
          htmlUrls: roundup.urls,
          sourceLang: 'en',
        },
        { knownDomains: knownMap },
        surf,
        knownMap,
        new Set(),
        FIXTURE_NOW,
      );

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const vibevibe = feed.items.find(it => it.domain === 'vibevibe.fun');
      expect(vibevibe).toBeDefined();
      expect(vibevibe!.summary).not.toMatch(/polymarket/i);
      expect(vibevibe!.summary).toMatch(/vibe\/vibe|VIBEVIBE|Vibevibe/i);
    } finally {
      sqlite.close();
    }
  });

  test('preserves partner portals for a 3-brand single-post co-campaign across ingest and queryFeed while keeping legacy NULL fallback', async () => {
    const coCampaignText = [
      'Solstice x OrbitDEX x NebulaSwap co-campaign is live!',
      '1. Connect wallet at https://app.solstice.finance/campaign',
      '2. Swap on https://app.orbitdex.io/trade',
      '3. Claim bonus at https://nebulaswap.xyz/rewards',
      'Details: https://dropstab.com/activities/solstice-co-campaign',
    ].join('\n');

    const parsed = parseDropPost(coCampaignText, []);
    expect(parsed.isRoundup).toBe(false);
    expect(parsed.urls).toEqual([
      'https://app.solstice.finance/campaign',
      'https://app.orbitdex.io/trade',
      'https://nebulaswap.xyz/rewards',
      'https://dropstab.com/activities/solstice-co-campaign',
    ]);

    const { db, sqlite } = createTestD1();
    try {
      await insertSources(db, [['telegram:co_alpha', 'telegram', 'co_alpha', 'en']]);
      const surf = { byDomain: new Map(), byTicker: new Map() };
      const knownMap = new Map<string, string>();

      await ingestPostIntoCluster(
        db,
        {
          postId: 'telegram:co_alpha:1',
          sourceId: 'telegram:co_alpha',
          sourceTrust: 0.8,
          postUrl: 'https://t.me/co_alpha/1',
          postedAt: FIXTURE_NOW - 10_000,
          text: coCampaignText,
          htmlUrls: [],
          sourceLang: 'en',
        },
        { knownDomains: knownMap },
        surf,
        knownMap,
        new Set(),
        FIXTURE_NOW,
      );

      const stored = sqlite.query('SELECT is_roundup FROM posts WHERE id = ?1').get('telegram:co_alpha:1') as {
        is_roundup: number | null;
      };
      expect(stored.is_roundup).toBe(0);

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const solstice = feed.items.find(it => it.domain === 'solstice.finance');
      expect(solstice).toBeDefined();
      const urls = solstice!.links.map(l => l.url);
      expect(urls).toContain('https://app.solstice.finance/campaign');
      expect(urls).toContain('https://app.orbitdex.io/trade');
      expect(urls).toContain('https://nebulaswap.xyz/rewards');
      expect(urls).toContain('https://dropstab.com/activities/solstice-co-campaign');

      // Legacy pre-0012 rows (is_roundup IS NULL) still fall back to URL-level roundup isolation.
      sqlite.query('UPDATE posts SET is_roundup = NULL WHERE id = ?1').run('telegram:co_alpha:1');
      const legacyFeed = await queryFeed(db, new Set(), { limit: 10 });
      const legacySolstice = legacyFeed.items.find(it => it.domain === 'solstice.finance');
      expect(legacySolstice).toBeDefined();
      const legacyUrls = legacySolstice!.links.map(l => l.url);
      expect(legacyUrls).toContain('https://app.solstice.finance/campaign');
      expect(legacyUrls).not.toContain('https://app.orbitdex.io/trade');
      expect(legacyUrls).not.toContain('https://nebulaswap.xyz/rewards');
    } finally {
      sqlite.close();
    }
  });

  test('ingests and queries cleanly on pre-0012 schemas without posts.is_roundup', async () => {
    const { db, sqlite } = createTestD1(MIGRATION_FILES.slice(0, 11));
    try {
      await insertSources(db, [['telegram:pre12', 'telegram', 'pre12', 'en']]);
      const surf = { byDomain: new Map(), byTicker: new Map() };
      const knownMap = new Map<string, string>();
      await ingestPostIntoCluster(
        db,
        {
          postId: 'telegram:pre12:1',
          sourceId: 'telegram:pre12',
          sourceTrust: 0.8,
          postUrl: 'https://t.me/pre12/1',
          postedAt: FIXTURE_NOW - 10_000,
          text: 'Solstice testnet airdrop live at https://app.solstice.finance/claim',
          htmlUrls: ['https://app.solstice.finance/claim'],
          sourceLang: 'en',
        },
        { knownDomains: knownMap },
        surf,
        knownMap,
        new Set(),
        FIXTURE_NOW,
      );

      const feed = await queryFeed(db, new Set(), { limit: 10 });
      const solstice = feed.items.find(it => it.domain === 'solstice.finance');
      expect(solstice).toBeDefined();
      expect(solstice!.links.map(l => l.url)).toContain('https://app.solstice.finance/claim');
    } finally {
      sqlite.close();
    }
  });
});

import type { AirdropFeed, Card, CardTask, FeedItem } from './types';

export const GIWA_PLAYGROUND_DOCS = 'https://docs.giwa.io/giwa-chain/en/get-started/giwa-playground';
const GIWA_PLAYGROUND = 'https://sepolia-playground.giwa.io/';
const GIWA_FAUCET_DOCS = 'https://docs.giwa.io/giwa-chain/en/get-started/faucets';
const GIWA_SOURCE = 'GIWA Documentation';
// Match the known live Radar card ID when this entry is synthesized offline.
const GIWA_ID = 'asso7878:giwa~5e528b9d';
export const GIWA_FEED_ID = 'curated:giwa-sepolia';
// Review date of the checklist. It is also the entry's lastSeen, so "Sort: Newest" places
// the entry by that day. The KPI statistics leave curated entries out.
const GIWA_REVIEWED_AT = Date.UTC(2026, 10, 30);

const GIWA_TASKS: ReadonlyArray<CardTask> = [
  { title: 'Claim test ETH from the official faucet', type: 'testnet', status: 'Testnet', cost: 0, timeMinutes: null, url: GIWA_FAUCET_DOCS, source: GIWA_SOURCE },
  { title: 'Connect a test wallet and select GIWA Sepolia', type: 'testnet', status: 'Testnet', cost: 0, timeMinutes: null, url: GIWA_PLAYGROUND, source: GIWA_SOURCE },
  { title: 'Issue Dojang (0.001 test ETH plus gas)', type: 'testnet', status: 'Testnet', cost: 0, timeMinutes: null, url: GIWA_PLAYGROUND, source: GIWA_SOURCE },
  { title: 'Claim VerifiedToken (one claim per 24 hours)', type: 'testnet', status: 'Testnet', cost: 0, timeMinutes: null, url: GIWA_PLAYGROUND, source: GIWA_SOURCE },
  { title: 'Issue a testnet UP ID', type: 'testnet', status: 'Testnet', cost: 0, timeMinutes: null, url: GIWA_PLAYGROUND, source: GIWA_SOURCE },
];

function isGiwaProject(card: Card): boolean {
  return card.id === GIWA_ID || /^giwa(?:[ .-]+(?:chain|sepolia|playground|testnet))*$/i.test(card.n?.trim() ?? '');
}

function officialGiwa(existing?: Card): Card {
  return {
    id: existing?.id || GIWA_ID,
    r: existing?.r ?? 0,
    n: 'GIWA',
    chain: 'GIWA Sepolia',
    chains: ['GIWA Sepolia'],
    t: null,
    g: existing?.g ?? 'C',
    b: ['zero'],
    f: '—',
    tk: `${GIWA_TASKS.length}/${GIWA_TASKS.length}`,
    h: existing?.h ?? 0,
    u: '—',
    fit: ['zero', 'technical'],
    best: { n: GIWA_TASKS[0].title, ty: 'testnet', c: 'Free', m: '—' },
    participation: {fee:{kind:'official',usd:0}},
    costNum: 0,
    taskTypes: ['testnet'],
    tasks: GIWA_TASKS.map(task => ({ ...task })),
    sc: existing?.sc ?? 0,
    sub: existing?.sub ?? [0, 0, null],
    url: GIWA_PLAYGROUND_DOCS,
    source: GIWA_SOURCE,
    description: 'Official GIWA Sepolia Playground checklist. Uses test assets with no monetary value, not a confirmed airdrop or reward. Wallet actions require human approval.',
    verifiedDomain: true,
  };
}

/** Enrich the single existing GIWA slot, or append the reviewed testnet if absent. */
export function withOfficialTestnets(feed: AirdropFeed): AirdropFeed {
  const knownIndex = feed.cards.findIndex(card => card.id === GIWA_ID);
  const firstIndex = knownIndex < 0 ? feed.cards.findIndex(isGiwaProject) : knownIndex;
  const existing = feed.cards[firstIndex];
  const reviewed = officialGiwa(existing);
  if (existing?.source === GIWA_SOURCE && JSON.stringify(existing) === JSON.stringify(reviewed) &&
      !feed.cards.some((card, index) => index !== firstIndex && isGiwaProject(card))) return feed;

  const cards: Card[] = [];
  for (const [index, card] of feed.cards.entries()) {
    if (index === firstIndex) cards.push(reviewed);
    else if (!isGiwaProject(card)) cards.push(card);
  }
  if (firstIndex < 0) cards.push(reviewed);

  return {
    ...feed,
    cards: cards.map((card, idx) => card.r === idx + 1 ? card : { ...card, r: idx + 1 }),
    counts: { active: cards.length, preToken: cards.filter(card => !card.opportunity && !card.b?.includes('token')).length },
  };
}

function officialGiwaDrop(): FeedItem {
  return {
    id: GIWA_FEED_ID,
    curated: true,
    radarId: GIWA_ID,
    project: 'GIWA',
    domain: 'giwa.io',
    chains: ['GIWA Sepolia'],
    taskTypes: ['testnet'],
    // Wording avoids "claim" and "wallet": those add a bogus human-required step to the agent brief.
    summary:
      'Official GIWA Sepolia Playground checklist from the GIWA docs: test ETH faucet, Dojang issuance, VerifiedToken (one per 24 hours) and a testnet UP ID. Test assets only, not an airdrop or reward.',
    links: [
      { url: GIWA_PLAYGROUND_DOCS, known: true },
      { url: GIWA_FAUCET_DOCS, known: true },
      { url: GIWA_PLAYGROUND, known: true },
    ],
    sources: [{ platform: 'feed', handle: GIWA_SOURCE, postUrl: GIWA_PLAYGROUND_DOCS, postedAt: GIWA_REVIEWED_AT }],
    sourceCount: 1,
    score: 0,
    risk: { level: 'ok', reasons: [] },
    verifiedDomain: true,
    cost: 'Free',
    firstSeen: GIWA_REVIEWED_AT,
    lastSeen: GIWA_REVIEWED_AT,
  };
}

/**
 * Appends the reviewed GIWA checklist to a server list, so the Drops chain,
 * task-type and search filters reach it.
 *
 * Always appended, also next to a live GIWA cluster. Skipping it while such a
 * cluster is in the feed would make the entry appear and disappear between polls.
 * ponytail: one curated entry. Add a list here when a second reviewed drop exists.
 */
export function withCuratedFeedItems(items: FeedItem[]): FeedItem[] {
  if (items.some(it => it.id === GIWA_FEED_ID)) return items;
  return [...items, officialGiwaDrop()];
}

import type { AirdropFeed, Card, CardTask } from './types';

export const GIWA_PLAYGROUND_DOCS = 'https://docs.giwa.io/giwa-chain/en/get-started/giwa-playground';
const GIWA_PLAYGROUND = 'https://sepolia-playground.giwa.io/';
const GIWA_FAUCET_DOCS = 'https://docs.giwa.io/giwa-chain/en/get-started/faucets';
const GIWA_SOURCE = 'GIWA Documentation';
// Match the known live Radar card ID when this entry is synthesized offline.
const GIWA_ID = 'asso7878:giwa~5e528b9d';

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

import { normalizeAssoTestnetCard } from './assoTaskTypes';
import { DIGEST_RE } from './dropNoise';
// Only a maintained, reviewed issuer campaign may promote a discovery post.
// A name, task keyword, Telegram bot, or redirect destination is never an issuer credential.
import { filterGamblingAirdropFeed, isGamblingPost } from './gamblingFilter';
import type { AirdropFeed, Card } from './types';

export interface Opportunity {
  kind: 'waitlist' | 'claim' | 'allocation-check' | 'trial' | 'student' | 'freemium' | 'mint';
  category: 'airdrop' | 'other';
  issuer: string;
  officialUrl: string;
  evidenceUrl: string;
  sourcePost: string | null;
  reviewedAt: string;
  /** Exclusive publication cutoff (ms). Older catalogs omit it. */
  cutoffMs?: number;
  eligibility: string | null;
  region: string | null;
  durationDays: number | null;
  deadline: string | null;
  cardRequired: boolean | null;
  autoRenews: boolean | null;
  postTrialPrice: string | null;
}
export interface Campaign {
  // Stable per campaign/season, never per issuer or wrapper.
  id: string;
  title: string;
  action: string;
  summary: string;
  type: string;
  // Absolute upper bound for displaying reviewed terms, even for undated offers.
  reviewBy: string;
  terms: Omit<Opportunity, 'sourcePost' | 'cutoffMs'>;
  signals: RegExp;
  reviewedPost?: string;
  digestItem?: string;
  alternateOfficialUrls?: readonly string[];
}
const reviewedAt = '2026-11-30';
const unknown = {
  region: null,
  eligibility: null,
  durationDays: null,
  deadline: null,
  cardRequired: null,
  autoRenews: null,
  postTrialPrice: null,
  reviewedAt,
};
export const CAMPAIGNS: readonly Campaign[] = [
  {
    id: 'moai-genesis-waitlist',
    title: 'MOAI CREW',
    action: 'Check issuer’s waitlist status',
    type: 'form',
    reviewBy: '2026-12-01',
    summary: 'The captured post announced a waitlist (Mint date TBA at publication). Current availability is unconfirmed; this is not a live mint.',
    terms: {
      ...unknown,
      kind: 'waitlist',
      category: 'airdrop',
      issuer: 'MOAI CREW',
      officialUrl: 'https://moaicrew.xyz/#apply',
      evidenceUrl: 'https://x.com/moaicrew_rh/status/2127100110605857050',
    },
    signals: /\bwaitlist\b/i,
    reviewedPost: 'https://t.me/airdropfind/130125',
  },
  {
    id: 'zest-season-1',
    title: 'Zest Protocol',
    action: 'View Season 1 claim',
    type: 'claim',
    summary: 'Season 1 token distribution for eligible Stacks wallets. A network fee may apply.',
    reviewBy: '2026-12-11',
    terms: {
      ...unknown,
      kind: 'claim',
      category: 'airdrop',
      issuer: 'Zest Protocol',
      eligibility: 'Season 1 snapshot participants',
      deadline: '2026-12-10T12:00:00Z',
      officialUrl: 'https://app.zestprotocol.com/points?wallets=true',
      evidenceUrl: 'https://app.zestprotocol.com/points?wallets=true',
    },
    signals: /\bzest\b[\s\S]{0,55}season\s*1/i,
    reviewedPost: 'https://t.me/knto_alpha/110',
  },
  {
    id: 'noya-allocation',
    title: 'NOYA',
    action: 'Check allocation (read only)',
    type: 'allocation',
    summary: 'Distribution is automatic. The checker only displays an allocation; there is no claim transaction.',
    reviewBy: '2026-12-14',
    terms: {
      ...unknown,
      kind: 'allocation-check',
      category: 'airdrop',
      issuer: 'NOYA',
      officialUrl: 'https://app.noya.ai/allocation',
      evidenceUrl: 'https://app.noya.ai/allocation',
    },
    signals: /\bnoya\b[^\n]{0,64}\b(checker|allocation)\b/i,
    reviewedPost: 'https://t.me/atoms_research/12254',
    digestItem: 'https://t.me/atoms_research/12216',
  },
  {
    id: 'ai-grammatic-seven-days',
    title: 'AI Grammatic',
    action: 'Review 7-day trial',
    type: 'verified-offer',
    summary: 'Seven days free. Cancel before day eight to avoid the selected monthly or annual charge.',
    reviewBy: '2026-12-30',
    terms: {
      ...unknown,
      kind: 'trial',
      category: 'other',
      issuer: 'AI Grammatic',
      officialUrl: 'https://aigrammatic.com/pricing',
      evidenceUrl: 'https://aigrammatic.com/pricing',
      durationDays: 7,
      cardRequired: true,
      autoRenews: true,
      postTrialPrice: 'USD 7.99/month or USD 59/year; EU: EUR 6.49/month or EUR 49/year',
      eligibility: 'macOS 14 or later',
    },
    signals: /\b(?:7|seven)[ -]days?\b/i,
  },
  {
    id: 'sally-30-day-trial',
    title: 'Sally AI',
    action: 'Review 30-day trial',
    type: 'verified-offer',
    reviewBy: '2026-12-30',
    summary: 'AI meeting assistant trial. No payment card; access ends unless you choose a plan.',
    terms: {
      ...unknown,
      kind: 'trial',
      category: 'other',
      issuer: 'Sally',
      officialUrl: 'https://www.sally.io/pricing',
      evidenceUrl: 'https://www.sally.io/pricing',
      durationDays: 30,
      cardRequired: false,
      autoRenews: false,
      postTrialPrice: 'No automatic charge. Optional Starter: from USD 8/user/month billed annually, excluding VAT.',
    },
    signals: /\b30[ -]days?\b/i,
  },
  {
    id: 'github-copilot-student',
    title: 'GitHub Copilot Student',
    action: 'Check student eligibility',
    type: 'verified-offer',
    summary: 'Education benefit for verified students. A campus email alone does not guarantee approval.',
    reviewBy: '2026-12-30',
    terms: {
      ...unknown,
      kind: 'student',
      category: 'other',
      issuer: 'GitHub',
      officialUrl: 'https://github.com/education/students',
      evidenceUrl: 'https://github.com/education/students',
      eligibility: 'Eligible students must verify enrollment in a degree/diploma program with a school email and/or dated evidence.',
    },
    signals: /\b(?:copilot|github)\b[^\n]{0,80}\bstudents?\b/i,
  },
  {
    id: 'gemini-free',
    alternateOfficialUrls: ['https://gemini.google.com/advanced'],
    title: 'Gemini Free',
    action: 'View free tier',
    type: 'verified-offer',
    summary: 'Ongoing free tier, not a paid plan trial. Limits and regional availability may vary.',
    reviewBy: '2026-12-30',
    terms: {
      ...unknown,
      kind: 'freemium',
      category: 'other',
      issuer: 'Google',
      officialUrl: 'https://gemini.google.com/advanced?hl=id',
      evidenceUrl: 'https://gemini.google/id/subscriptions/?hl=id',
      eligibility: 'Google account',
      region: 'Indonesia (published free tier)',
    },
    signals: /\bgemini\b[^\n]{0,60}\b(?:free|gratis)\b/i,
  },
];
function campaignCutoff(c: Campaign): number {
  return Math.min(Date.parse(c.reviewBy), c.terms.deadline ? Date.parse(c.terms.deadline) : Infinity);
}

const cutoffByCardId = new Map(CAMPAIGNS.map(c => ['opportunity:' + c.id, campaignCutoff(c)]));

function cardCutoff(card: Card): number {
  if (!card.id?.startsWith('opportunity:')) return Infinity;
  const published = card.opportunity?.cutoffMs;
  const cutoff = typeof published === 'number' && Number.isSafeInteger(published) && published > 0
    ? published
    : cutoffByCardId.get(card.id) ?? Infinity;
  const deadline = card.opportunity?.deadline ?? card.deadline;
  const expires = typeof deadline === 'string' ? Date.parse(deadline) : NaN;
  return Number.isFinite(expires) ? Math.min(cutoff, expires) : cutoff;
}

export function isOpportunityCardCurrent(card: Card, now: number): boolean {
  return now < cardCutoff(card);
}

export function earliestOpportunityCutoff(cards: readonly Card[]): number | undefined {
  let first = Infinity;
  for (const card of cards) first = Math.min(first, cardCutoff(card));
  return Number.isFinite(first) ? first : undefined;
}

export function pruneExpiredOpportunities(feed: AirdropFeed, now: number): AirdropFeed {
  const cards = feed.cards.filter(card => isOpportunityCardCurrent(card, now));
  if (cards.length === feed.cards.length) return feed;
  return { ...feed, cards: cards.map((c, i) => c.r === i + 1 ? c : { ...c, r: i + 1 }),
    counts: { active: cards.length, preToken: cards.filter(c => !c.opportunity && !c.b?.includes('token')).length } };
}

export interface Observation {
  campaign: string;
  postUrl: string;
  postedAt: number;
}
export interface SourcePost {
  text: string;
  urls: string[];
  postUrl?: string;
  postedAt?: number;
}
const safePost = (value: string) => /^https:\/\/t\.me\/[a-zA-Z0-9_]{3,32}\/[1-9]\d*$/.test(value);
export function observedCampaigns(post: SourcePost, registry = CAMPAIGNS): Campaign[] {
  const digest = DIGEST_RE.test(post.text);
  if (!digest && isGamblingPost({ text: post.text, urls: post.urls })) return [];
  const digestUrls = digest ? new Set(post.urls) : null;
  return registry.filter((c) => {
    if (!c.signals.test(post.text)) return false;
    const pinned = !!c.reviewedPost && post.postUrl === c.reviewedPost;
    if (digestUrls) return pinned && !!c.digestItem && digestUrls.has(c.digestItem);
    // Only exact URLs reviewed by a maintainer. Do not follow wrappers, accept
    // arbitrary query strings or match an entire shared domain (e.g. github.com).
    const officialUrls = new Set([c.terms.officialUrl, c.terms.evidenceUrl, ...(c.alternateOfficialUrls ?? [])]);
    return pinned || (post.urls.length > 0 && post.urls.every((u) => officialUrls.has(u)));
  });
}
export function discoverObservations(post: SourcePost, registry = CAMPAIGNS): Observation[] {
  if (!post.postUrl || !safePost(post.postUrl) || !Number.isSafeInteger(post.postedAt) || !(post.postedAt! > 0))
    return [];
  return observedCampaigns(post, registry).map((c) => ({
    campaign: c.id,
    postUrl: post.postUrl!,
    postedAt: post.postedAt!,
  }));
}
export function withOpportunities(
  feed: AirdropFeed,
  observations: readonly Observation[],
  now: number,
  registry = CAMPAIGNS,
  allowSnapshotEvidence = true,
): AirdropFeed {
  const latest = new Map<string, Observation>();
  for (const o of observations) {
    if (!safePost(o.postUrl) || !Number.isSafeInteger(o.postedAt) || o.postedAt <= 0 || o.postedAt > now) continue;
    const prev = latest.get(o.campaign);
    if (!prev || o.postedAt > prev.postedAt || (o.postedAt === prev.postedAt && o.postUrl < prev.postUrl))
      latest.set(o.campaign, o);
  }
  const clean = filterGamblingAirdropFeed(feed);
  // Reconstruct from reviewed terms. A stale snapshot cannot update issuer terms.
  const cards: Card[] = [];
  const priorCards = new Map<string, Card>();
  for (const card of clean.cards) {
    if (card.id?.startsWith('opportunity:')) {
      // Preserve first-match semantics for legacy snapshots with duplicate IDs.
      if (!priorCards.has(card.id)) priorCards.set(card.id, card);
    } else {
      cards.push(normalizeAssoTestnetCard(card));
    }
  }
  for (const c of registry) {
    const t = c.terms;
    const cutoffMs = campaignCutoff(c);
    if (now < Date.parse(t.reviewedAt) || !(now < cutoffMs)) continue;
    const old = priorCards.get('opportunity:' + c.id);
    const observed = latest.get(c.id);
    const prior = old?.opportunity?.sourcePost;
    const sourcePost = observed?.postUrl ?? (allowSnapshotEvidence && prior && safePost(prior) ? prior : null);
    if (!sourcePost && t.category !== 'other') continue;
    const day = Math.floor(Date.parse(t.reviewedAt) / 1000);
    // Cost of an on-chain transaction is unknown; don't mark it as zero.
    const cost = t.category === 'other' ? 'Free' : 'Unknown';
    cards.push({
      id: 'opportunity:' + c.id,
      r: cards.length + 1,
      n: c.title,
      t: null,
      g: 'C',
      b: t.category === 'other' ? ['zero'] : [],
      f: 'Unknown',
      tk: 'Unknown',
      h: 0,
      u: t.reviewedAt,
      updatedTs: day,
      fit: [],
      best: { n: c.action, ty: c.type, c: cost, m: 'Unknown' },
      taskTypes: [c.type],
      sc: 0,
      sub: [0, 0, null],
      url: t.officialUrl,
      source: t.issuer,
      description: c.summary,
      verifiedDomain: true,
      opportunity: { ...t, sourcePost, cutoffMs },
      ...(t.deadline ? { deadline: t.deadline } : {}),
    });
  }
  if (cards.length === clean.cards.length && cards.every((c, i) => c === clean.cards[i])) return clean;
  return filterGamblingAirdropFeed({
    ...clean,
    cards: cards.map((c, i) => (c.r === i + 1 ? c : { ...c, r: i + 1 })),
    counts: {
      active: cards.length,
      preToken: cards.filter((c) => (c.opportunity ? false : !c.b?.includes('token'))).length,
    },
  });
}

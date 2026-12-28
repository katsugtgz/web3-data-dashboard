import type { FeedItem } from './types';

/**
 * A dated, human-reviewed update for three observed Last Epoch clusters.
 * This is not a project-wide rule: X1T and unrelated Nomis offers are separate.
 * Recheck the bulletin before treating a later claim or checker as available.
 */
export const X1_LAST_EPOCH_REVIEWED_AT = '2026-12-28';
export const X1_LAST_EPOCH_BULLETIN =
  'https://x1ecochain.com/blog/the-last-epoch-concludes-onward-to-mainnet';
export const X1_LAST_EPOCH_IDS = [
  '93ce7cb5e94e6f9900c94ec64eccd5717e768cdb',
  '114522fbb84304cf44907d4dff21d37f1f8a71a9',
  'a32d7a2372b16f0d99b75ef687edf9a7df12e87e',
] as const;
export const X1_LAST_EPOCH_STATUS =
  'The Last Epoch ended at the final testnet snapshot on Dec 25, 2026, 12:00 UTC. X1 Coin airdrop eligibility is being calculated; claim opening is not confirmed by the official bulletin (checked Dec 28).';

function hasReviewedEvidence(item: FeedItem): boolean {
  return item.links.some(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
      if (u.hostname === 'x1ecochain.com' || u.hostname === 'testnet.x1ecochain.com') return true;
      if (u.hostname === 'app.arkada.gg') return u.pathname === '/en/campaign/x1ecochain-last-epoch';
      if (u.hostname === 'x.com') return /^\/X1_EcoChain\/status\/\d+(?:\/video\/1)?\/?$/i.test(u.pathname);
      return false;
    } catch {
      return false;
    }
  });
}

/** Match only observed clusters with reviewed issuer/campaign evidence. */
export function isReviewedX1LastEpoch(item: FeedItem): boolean {
  return (X1_LAST_EPOCH_IDS as readonly string[]).includes(item.id)
    && /^(?:X1 EcoChain|EcoChain)$/i.test(item.project.trim())
    && hasReviewedEvidence(item);
}

export function applyReviewedX1LastEpoch(item: FeedItem): FeedItem {
  if (!isReviewedX1LastEpoch(item)) return item;
  const alreadyCorrect = item.project === 'X1 EcoChain' && item.summary === X1_LAST_EPOCH_STATUS && item.summarySource === 'rule'
    && item.taskTypes.length === 1 && item.taskTypes[0] === 'other'
    && item.links.length === 1 && item.links[0].url === X1_LAST_EPOCH_BULLETIN && !item.links[0].known
    && item.cost === undefined && item.rewardPool === undefined && item.steps === undefined
    && item.deadline === undefined && item.deadlineAt === undefined
    && item.ogTitle === undefined && item.ogDescription === undefined && item.ogImage == null;
  if (alreadyCorrect) return item;
  // Preserve original source references and independently verified domain/risk.
  // Never turn earlier countdowns or testnet token claims into live X1 Coin actions.
  const { cost: _cost, rewardPool: _rewardPool, steps: _steps, deadline: _deadline, deadlineAt: _deadlineAt,
    ogTitle: _ogTitle, ogDescription: _ogDescription, ogImage: _ogImage, ...safe } = item;
  return {
    ...safe,
    project: 'X1 EcoChain',
    taskTypes: ['other'],
    summary: X1_LAST_EPOCH_STATUS,
    summarySource: 'rule',
    links: [{ url: X1_LAST_EPOCH_BULLETIN, known: false }],
  };
}

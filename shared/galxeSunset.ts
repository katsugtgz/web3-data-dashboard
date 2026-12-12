import type { AirdropFeed, Card, CardTask } from './types';

/**
 * Galxe officially wound down Galxe Quest, ID, and Passport while consolidating
 * under Gravity L1 (announced Nov 9, 2026):
 * - Dec 5, 2026: final day to participate in existing Galxe Quest campaigns.
 * - Dec 15, 2026: reward claims close and the site switches to read-only mode.
 */
export const GALXE_QUEST_END_MS = Date.UTC(2026, 11, 6, 0, 0, 0);
export const GALXE_CLAIM_END_MS = Date.UTC(2026, 11, 16, 0, 0, 0);

const GALXE_APP_HOSTS = new Set(['galxe.com', 'app.galxe.com']);
const GALXE_QUEST_PATH_RE = /^\/(?:quest|campaign|spaces?)(?:\/|$)|^\/[^/]+\/campaign(?:\/|$)/i;
const GALXE_SUNSET_PATH_RE = /^\/sunset(?:\/|$)/i;

function parseGalxeAppUrl(rawUrl?: string | null): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (!GALXE_APP_HOSTS.has(host)) return null;
    return u;
  } catch {
    return null;
  }
}

/** True for Galxe's official Sunset Asset Redemption route (`app.galxe.com/sunset`). */
export function isGalxeSunsetUrl(rawUrl?: string | null): boolean {
  const u = parseGalxeAppUrl(rawUrl);
  return Boolean(u && GALXE_SUNSET_PATH_RE.test(u.pathname));
}

/**
 * True for retired Galxe Quest / campaign participation URLs (excluding
 * `/sunset`, which serves post-wind-down asset redemption).
 */
export function isGalxeQuestUrl(rawUrl?: string | null): boolean {
  const u = parseGalxeAppUrl(rawUrl);
  if (!u || GALXE_SUNSET_PATH_RE.test(u.pathname)) return false;
  return GALXE_QUEST_PATH_RE.test(u.pathname);
}

/** Short human-readable status note for UI badges/tooltips on Galxe Quest links. */
export function galxeQuestSunsetNote(nowMs = Date.now()): string {
  return nowMs < GALXE_CLAIM_END_MS
    ? 'Galxe Quest ended Dec 5, 2026; reward claims close Dec 15, 2026.'
    : 'Galxe Quest shut down (read-only archive since Dec 15, 2026).';
}

function isPureGalxeCard(card: Card): boolean {
  if (isGalxeSunsetUrl(card.url)) return false;
  const source = card.source?.trim().toLowerCase();
  if (source === 'galxe') return true;
  return typeof card.id === 'string' && card.id.startsWith('galxe:');
}

export function isRetiredGalxeTask(task: CardTask, nowMs: number): boolean {
  return nowMs >= GALXE_QUEST_END_MS && !isGalxeSunsetUrl(task.url) &&
    (task.source?.trim().toLowerCase() === 'galxe' || isGalxeQuestUrl(task.url));
}

/**
 * Aligns curated airdrop feeds with Galxe Quest's shutdown after Dec 5, 2026:
 * - Drops any residual pure-Galxe cards from stale snapshots.
 * - Marks any Galxe Quest tasks attached to third-party cards (e.g. sheets/Surf)
 *   as `CLOSED` and updates `tk` so ended quests are never shown as open tasks.
 * Returns `feed` unchanged before `GALXE_QUEST_END_MS` or when nothing needs updating.
 */
export function applyGalxeSunsetToAirdropFeed(feed: AirdropFeed, nowMs = Date.now()): AirdropFeed {
  if (!Number.isFinite(nowMs) || nowMs < GALXE_QUEST_END_MS) return feed;
  const origCards = Array.isArray(feed.cards) ? feed.cards : [];
  if (origCards.length === 0) return feed;

  let changed = false;
  let removed = false;
  const nextCards: Card[] = [];

  for (const card of origCards) {
    if (isPureGalxeCard(card)) {
      changed = true;
      removed = true;
      continue;
    }

    const retiredUrl = isGalxeQuestUrl(card.url);
    if (!Array.isArray(card.tasks) || card.tasks.length === 0) {
      if (retiredUrl) changed = true;
      nextCards.push(retiredUrl ? { ...card, url: null } : card);
      continue;
    }

    let tasksChanged = false;
    let openCount = 0;
    const nextTasks = card.tasks.map(task => {
      const isAlreadyClosed = task.status.trim().toUpperCase() === 'CLOSED';
      if (!isAlreadyClosed && isRetiredGalxeTask(task, nowMs)) {
        tasksChanged = true;
        return { ...task, status: 'CLOSED' };
      }
      if (!isAlreadyClosed) openCount++;
      return task;
    });

    if (!tasksChanged && !retiredUrl) {
      nextCards.push(card);
      continue;
    }

    changed = true;
    nextCards.push({
      ...card,
      // Keep the old URL as task evidence only, never as the project's primary action.
      url: retiredUrl ? null : card.url,
      tasks: nextTasks,
      tk: `${openCount}/${nextTasks.length}`,
    });
  }

  if (!changed) return feed;

  const cards = removed ? nextCards.map((c, idx) => (c.r === idx + 1 ? c : { ...c, r: idx + 1 })) : nextCards;
  return {
    ...feed,
    cards,
    counts: removed
      ? {
          active: cards.length,
          preToken: cards.filter(c => !c.opportunity && !c.b?.includes('token')).length,
        }
      : feed.counts,
  };
}

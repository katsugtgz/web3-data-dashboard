import { publisherSql } from '../../../shared/publishers';
import type { Grade, RiskLevel } from '../../../shared/types';

/** Share of the remaining doubt that a Radar tier removes. */
export const TIER_BONUS: Record<Grade, number> = {
  S: 0.5,
  A: 0.3,
  B: 0.15,
  C: 0,
};

const MIN_TRUST = 0.1;
/** Hours for an unrefreshed drop to fall to 1/e of its score. */
const FRESHNESS_HOURS = 48;

export interface ScoreInput {
  /** Trust of the best source, 0 to 1. */
  trustMax: number;
  /** Independent publishers, not channels. See `shared/publishers.ts`. */
  sourceCount: number;
  lastSeen: number;
  nowMs?: number;
  surfTier?: Grade | null;
  riskLevel: RiskLevel;
}

/**
 * Ranks a drop from 0 to 1: how believable it is, times how fresh it is.
 *
 * Belief starts at the best source's trust. Other publishers and a Radar tier
 * can only close the gap that is left to 1, so belief never passes 1 and a few
 * weak reposters do not outrank a strong first-hand source.
 */
export function computeScore(input: ScoreInput): number {
  const nowMs = input.nowMs ?? Date.now();
  const ageHours = Math.max(0, (nowMs - input.lastSeen) / 3_600_000);
  const tierBonus = input.surfTier ? (TIER_BONUS[input.surfTier] ?? 0) : 0;
  const trust = Math.min(1, Math.max(MIN_TRUST, input.trustMax));
  const doubt = ((1 - trust) / Math.max(1, input.sourceCount)) * (1 - tierBonus);
  const raw = (1 - doubt) * Math.exp(-ageHours / FRESHNESS_HOURS);
  const adjusted = input.riskLevel === 'risk' ? raw * 0.2 : raw;
  return Number(adjusted.toFixed(4));
}

/**
 * Recounts each drop's publishers and best trust from the posts it still has.
 * Ingest only raises both, so without this a drop keeps credit for posts that
 * expired or moved to another card, and a lowered source trust never arrives.
 * It reads every post, so it runs apart from the hourly decay.
 */
export async function refreshClusterEvidence(db: D1Database): Promise<void> {
  await db
    .prepare(
      `UPDATE clusters SET source_count = e.publishers, trust_max = e.trust
       FROM (
         SELECT p.cluster_id, COUNT(DISTINCT ${publisherSql('p.source_id')}) AS publishers, MAX(s.trust) AS trust
         FROM posts p JOIN sources s ON s.id = p.source_id
         WHERE p.cluster_id IS NOT NULL AND s.enabled = 1
         GROUP BY p.cluster_id
       ) AS e
       WHERE clusters.id = e.cluster_id AND (clusters.source_count IS NOT e.publishers OR clusters.trust_max IS NOT e.trust)`,
    )
    .run();
}

export async function decayClusterScores(db: D1Database, nowMs = Date.now()): Promise<void> {
  // Keyset-paged PK scan over ALL clusters using stored trust_max (no joins):
  // a LIMIT-250 cap froze scores of older (but still retained) clusters,
  // letting them outrank fresh ones, and the CAS UPDATE skips unchanged or
  // concurrently modified rows.
  const PAGE = 400;
  let lastId = '';
  for (;;) {
    const res = await db
      .prepare(
        `SELECT id, source_count, last_seen, surf_tier, risk_level, score, trust_max
         FROM clusters
         WHERE id > ?1
         ORDER BY id ASC
         LIMIT ?2`,
      )
      .bind(lastId, PAGE)
      .all<{
        id: string;
        source_count: number;
        last_seen: number;
        surf_tier: Grade | null;
        risk_level: RiskLevel;
        score: number;
        trust_max: number;
      }>();

    const rows = res.results ?? [];
    if (rows.length === 0) break;

    const stmts = rows
      .map(r => ({ r, nextScore: computeScore({
        trustMax: r.trust_max,
        sourceCount: r.source_count,
        lastSeen: r.last_seen,
        nowMs,
        surfTier: r.surf_tier,
        riskLevel: r.risk_level,
      }) }))
      .filter(x => x.nextScore !== x.r.score)
      // Compare-and-set: guard the write on the values READ (old score and
      // risk_level). A `score IS NOT ?2` guard compares the NEW value — a
      // concurrent ingest that changed risk between our SELECT and this
      // UPDATE would be silently overwritten by this stale-recomputed score.
      // With WHERE score = old AND risk_level = read, a racing writer that
      // touched the row makes our update match zero rows.
      .map(x => db
        .prepare('UPDATE clusters SET score = ?2 WHERE id = ?1 AND score = ?3 AND risk_level = ?4')
        .bind(x.r.id, x.nextScore, x.r.score, x.r.risk_level));

    if (stmts.length > 0) {
      await db.batch(stmts);
    }

    lastId = rows[rows.length - 1].id;
    if (rows.length < PAGE) break;
  }
}

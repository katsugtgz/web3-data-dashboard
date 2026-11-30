import { CAMPAIGNS, discoverObservations, type Observation, type SourcePost } from '../../../shared/opportunities';

export async function recordCampaignPost(db: D1Database, sourceId: string, post: SourcePost) {
  if (
    !post.postUrl?.startsWith('https://t.me/' + sourceId.replace(/^telegram:/, '') + '/') ||
    !sourceId.startsWith('telegram:')
  )
    return;
  const observations = discoverObservations(post);
  if (!observations.length) return;
  await db.batch(
    observations.map((o) =>
      db
        .prepare(
          `INSERT INTO campaign_observations(campaign,source_id,post_url,posted_at) VALUES(?,?,?,?)
     ON CONFLICT(campaign,source_id) DO UPDATE SET post_url=excluded.post_url,posted_at=excluded.posted_at
     WHERE excluded.posted_at>posted_at OR (excluded.posted_at=posted_at AND excluded.post_url<post_url)`,
        )
        .bind(o.campaign, sourceId, o.postUrl, o.postedAt),
    ),
  );
}
export async function readCampaignObservations(db: D1Database): Promise<Observation[]> {
  // Keep query bounded by the reviewed set. Disabled channels must disappear.
  const result = await db
    .prepare(
      `SELECT c.campaign,c.post_url AS postUrl,c.posted_at AS postedAt FROM campaign_observations c
     JOIN sources s ON s.id=c.source_id AND s.enabled=1
     WHERE c.campaign IN (${CAMPAIGNS.map(() => '?').join(',')})`,
    )
    .bind(...CAMPAIGNS.map((c) => c.id))
    .all<Observation>();
  return result.results ?? [];
}

const warned = new WeakSet<D1Database>();
export async function readPublicCampaignObservations(db: D1Database): Promise<Observation[]> {
  try {
    const result = await readCampaignObservations(db);
    warned.delete(db);
    return result;
  } catch {
    // Missing additive migration or partial outage: retain the safely filtered
    // core catalog. Never expose the raw snapshot or stale source observations.
    if (!warned.has(db))
      console.warn('campaign-observations: unavailable; serving reviewed issuer offers and curated catalog only');
    warned.add(db);
    return [];
  }
}

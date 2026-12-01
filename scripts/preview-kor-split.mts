// Offline only. Source is a trusted operator's SQLite export, opened read-only.
// Rehearse a single exact attribution using the real ingest and feed code.
import { Database } from 'bun:sqlite';
import { realpathSync } from 'node:fs';
import { createTestD1 } from '../worker/test/helpers';
import {
  buildSurfIndex,
  computeClusterId,
  ingestPostIntoCluster,
  queryFeed,
} from '../worker/src/normalize/cluster';
import { parseDropPost } from '../worker/src/normalize/parse';
import { reviewedLaunchpool } from '../worker/src/normalize/reviewedLaunchpools';

export const LEGACY = '90dd35d72250eaebfb53779ad6b6670815ac7c35';
const URL = 'https://t.me/knto_alpha/114';
const ID = 'telegram:knto_alpha:114';
const SOURCE = 'telegram:knto_alpha';
const MAX_MEMBERS = 512;

interface Post {
  id: string;
  source_id: string;
  cluster_id: string;
  post_url: string;
  posted_at: number;
  text: string;
  urls: string;
  forwarded_from: string | null;
  created_at: number;
  trust: number;
  lang: string;
  enabled: number;
  handle: string;
  platform: string;
}

export async function previewKorSplit(source: Database, now: number) {
  if (!Number.isFinite(now)) throw new Error('Expected a valid as-of timestamp');
  const base = {
    mode: 'offline-dry-run',
    scope: 'isolated-slice-not-live-parity',
    asOf: new Date(now).toISOString(),
    writesToInput: 0,
  } as const;
  const skip = (reason: string) => ({ ...base, status: 'skipped', reason });
  const canonical = await computeClusterId('korprotocol.io');
  const hits = source
    .query(
      'SELECT id, cluster_id, post_url, source_id, text, posted_at FROM posts WHERE id=? OR post_url=? LIMIT 2',
    )
    .all(ID, URL) as Pick<Post, 'id' | 'cluster_id' | 'post_url' | 'source_id' | 'text' | 'posted_at'>[];
  const p = hits[0];
  if (hits.length !== 1 || p.id !== ID || p.post_url !== URL || p.source_id !== SOURCE)
    return skip('missing-or-ambiguous-source');
  const facts = reviewedLaunchpool(URL, p.text);
  if (!facts || p.posted_at > now || !Number.isSafeInteger(p.posted_at))
    return skip('unreviewed-or-future-source');
  if (now >= Date.parse(facts.deadline)) return skip('expired-no-replay');
  if (p.cluster_id === canonical) return skip('already-assigned');
  if (p.cluster_id !== LEGACY) return skip('unexpected-source-cluster');
  const donor = source.query('SELECT project,domain FROM clusters WHERE id=?').get(LEGACY) as {
    project: string;
    domain: string;
  } | null;
  if (donor?.project !== 'Knto' || donor.domain !== 'knto.cc') return skip('unexpected-legacy-identity');
  // Never silently merge into an existing canonical cluster or orphan posts.
  if (
    source
      .query('SELECT 1 FROM clusters WHERE id=? UNION ALL SELECT 1 FROM posts WHERE cluster_id=? LIMIT 1')
      .get(canonical, canonical)
  )
    return skip('destination-occupied-review-required');
  const rows = source
    .query(`SELECT p.*,s.trust,s.lang,s.enabled,s.handle,s.platform FROM posts p
    LEFT JOIN sources s ON s.id=p.source_id WHERE cluster_id=? ORDER BY posted_at,id LIMIT ?`)
    .all(LEGACY, MAX_MEMBERS + 1) as Post[];
  if (rows.length > MAX_MEMBERS) return skip('too-many-donor-members');
  if (rows.some((r) => r.enabled !== 1 || !Number.isFinite(r.trust) || !r.handle || !r.platform))
    return skip('disabled-or-missing-source');
  if (rows.some((r) => !Number.isSafeInteger(r.posted_at) || r.posted_at <= 0 || r.posted_at > now))
    return skip('invalid-or-future-donor-timestamp');
  const targetSource = rows.find((r) => r.id === ID);
  if (targetSource?.handle !== 'knto_alpha' || targetSource.platform !== 'telegram')
    return skip('source-identity-changed');
  const stage = createTestD1();
  try {
    for (const r of rows) {
      let urls: unknown;
      try {
        urls = JSON.parse(r.urls);
      } catch {
        return skip('invalid-evidence');
      }
      if (!Array.isArray(urls) || !urls.every((u) => typeof u === 'string')) return skip('invalid-evidence');
      const target = r.id === ID;
      const parsed = parseDropPost(r.text, urls, { sourceLang: r.lang, postUrl: r.post_url });
      if (
        target &&
        (!parsed.isRelevantDrop ||
          parsed.project !== facts.project ||
          parsed.urls.length !== 1 ||
          parsed.urls[0] !== facts.url)
      )
        return skip('source-no-longer-matches-published-parser');
      stage.sqlite
        .query('INSERT OR IGNORE INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?,?,?,?,?,1)')
        .run(r.source_id, r.platform, r.handle, r.lang, r.trust);
      // Neighbor membership and stored source evidence must stay exactly where they
      // were. Only their aggregate is recomputed from remaining contributions.
      if (!target)
        stage.sqlite
          .query(`INSERT INTO posts
        (id,source_id,cluster_id,post_url,posted_at,text,urls,forwarded_from,created_at) VALUES(?,?,?,?,?,?,?,?,?)`)
          .run(
            r.id,
            r.source_id,
            LEGACY,
            r.post_url,
            r.posted_at,
            r.text,
            r.urls,
            r.forwarded_from,
            r.created_at,
          );
      const res = await ingestPostIntoCluster(
        stage.db,
        {
          postId: r.id,
          sourceId: r.source_id,
          sourceTrust: r.trust,
          sourceLang: r.lang,
          postUrl: r.post_url,
          postedAt: r.posted_at,
          text: r.text,
          htmlUrls: urls,
          forwardedFrom: r.forwarded_from,
        },
        { postUrl: r.post_url },
        buildSurfIndex(),
        new Map(),
        undefined,
        now,
        target ? parsed : { ...parsed, project: donor.project, projectDomain: donor.domain },
      );
      if (res.clusterId !== (target ? canonical : LEGACY)) throw new Error('Unexpected staged membership');
    }
    const bySort = async (sort: 'score' | 'new') => (await queryFeed(stage.db, new Set(), { sort })).items;
    const score = await bySort('score'),
      newest = await bySort('new');
    for (const view of [score, newest]) {
      const cards = view.filter((i) => i.id === canonical);
      if (
        cards.length !== 1 ||
        cards[0].sources.length !== 1 ||
        cards[0].sources[0].postUrl !== URL ||
        cards[0].links.length !== 1 ||
        cards[0].links[0].url !== facts.url ||
        cards[0].cost !== facts.cost ||
        cards[0].deadline !== facts.deadline
      )
        throw new Error('Staged public feed failed provenance, cost or deadline checks');
    }
    const kept = stage.sqlite.query('SELECT COUNT(*) AS n FROM posts WHERE cluster_id=?').get(LEGACY) as {
      n: number;
    };
    const total = stage.sqlite.query('SELECT COUNT(*) AS n FROM posts').get() as { n: number };
    if (total.n !== rows.length || kept.n !== rows.length - 1)
      throw new Error('Staged membership count mismatch');
    return {
      ...base,
      status: 'previewed',
      from: LEGACY,
      to: canonical,
      source: URL,
      originalPosts: rows.length,
      preservedNeighbors: kept.n,
      legacyAfter:
        score
          .filter((i) => i.id === LEGACY)
          .map((i) => ({
            id: i.id,
            sourceRefs: i.sources.map((s) => s.postUrl),
            firstSeen: i.firstSeen,
            lastSeen: i.lastSeen,
            taskTypes: i.taskTypes,
          }))[0] ?? null,
      canonicalCard: score.find((i) => i.id === canonical),
      publicSorts: {
        score: score.map((i) => i.id),
        new: newest.map((i) => i.id),
      },
    };
  } finally {
    stage.sqlite.close();
  }
}

if (import.meta.main) {
  const [path, asOf, ...rest] = process.argv.slice(2);
  if (!path || rest.length)
    throw new Error('Usage: bun scripts/preview-kor-split.mts LOCAL.sqlite [ISO timestamp]');
  const input = new Database(realpathSync(path), { readonly: true });
  try {
    console.log(JSON.stringify(await previewKorSplit(input, asOf ? Date.parse(asOf) : Date.now()), null, 2));
  } finally {
    input.close();
  }
}

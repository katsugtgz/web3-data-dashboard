import type { ParseContext } from '../normalize/parse';
import { parseDropPost } from '../normalize/parse';
import { buildSurfIndex, ingestPostIntoCluster, type IngestPostResult } from '../normalize/cluster';
import { loadKnownDomains } from '../safety';
import { fetchTelegramChannelHtml, parseTelegramHtml, type SurfFeedInput } from './telegram';

/**
 * Reviewed posts the poller judged with an older parser. Its cursor only moves
 * forward, so a parser fix alone never reaches them. `page` is the message the
 * public preview is centered on; `regroup` posts already sit in a wrong card.
 */
export const TELEGRAM_REPLAY: readonly {
  handle: string;
  page: number;
  ingest?: readonly number[];
  regroup?: readonly number[];
}[] = [
  { handle: 'infomindao', page: 42447, ingest: [42447] },
  { handle: 'infomindao', page: 42485, ingest: [42481, 42483, 42485, 42491], regroup: [42475, 42480] },
  { handle: 'airdropfind', page: 130867, regroup: [130867, 130869] },
];

export const TELEGRAM_REPLAY_KEY = 'telegram-replay:2026-12-24';
export const TELEGRAM_REPLAY_INTERVAL_MS = 5 * 365 * 86_400_000;
const REPLAY_MAX_AGE_MS = 14 * 86_400_000;

export async function replayTelegramPosts(
  db: D1Database,
  nowMs: number,
  loadSurf: Extract<SurfFeedInput, () => unknown>,
  fetcher: (handle: string, aroundMsg: number) => Promise<string> = fetchTelegramChannelHtml,
): Promise<IngestPostResult[]> {
  // Fetch everything before the first write: a failed page leaves D1 untouched and the gate retries.
  const pages = await Promise.all(
    TELEGRAM_REPLAY.map(async entry => ({
      entry,
      posts: await parseTelegramHtml(await fetcher(entry.handle, entry.page), entry.handle, nowMs),
    })),
  );
  if (pages.some(p => p.posts.length === 0)) throw new Error('telegram-replay: empty preview page');

  const [{ projectDomains, platformDomains }, surf] = await Promise.all([loadKnownDomains(db, nowMs), loadSurf()]);
  const surfIndex = buildSurfIndex(surf);
  const results: IngestPostResult[] = [];

  for (const { entry, posts } of pages) {
    const sourceId = `telegram:${entry.handle}`;
    const src = await db
      .prepare('SELECT lang, trust FROM sources WHERE id = ?1 AND enabled = 1')
      .bind(sourceId)
      .first<{ lang: string | null; trust: number }>();
    if (!src) continue;
    const parseCtx: ParseContext = {
      knownDomains: projectDomains,
      surfByDomain: surfIndex.byDomain,
      surfByTicker: surfIndex.byTicker,
      sourceLang: src.lang ?? undefined,
    };
    const regroup = new Set(entry.regroup);
    const wanted = new Set([...(entry.ingest ?? []), ...regroup]);

    for (const post of posts) {
      if (!wanted.has(post.msgNum) || post.postedAt < nowMs - REPLAY_MAX_AGE_MS) continue;
      const parsed = parseDropPost(post.text, post.urls, { ...parseCtx, postUrl: post.postUrl, postedAt: post.postedAt });
      if (!parsed.isRelevantDrop) continue;

      const postId = `telegram:${entry.handle}:${post.msgId}`;
      const previous = regroup.has(post.msgNum)
        ? await db.prepare('SELECT cluster_id FROM posts WHERE id = ?1').bind(postId).first<{ cluster_id: string | null }>()
        : null;
      if (previous?.cluster_id) {
        await db.prepare('UPDATE posts SET cluster_id = NULL WHERE id = ?1').bind(postId).run();
      }
      try {
        results.push(
          await ingestPostIntoCluster(
            db,
            {
              postId,
              sourceId,
              sourceTrust: src.trust,
              postUrl: post.postUrl,
              postedAt: post.postedAt,
              text: post.text,
              htmlUrls: post.urls,
              forwardedFrom: post.forwardedFrom,
              sourceLang: src.lang ?? undefined,
            },
            parseCtx,
            surfIndex,
            projectDomains,
            platformDomains,
            nowMs,
            parsed,
          ),
        );
      } catch (err) {
        if (previous?.cluster_id) {
          await db
            .prepare('UPDATE posts SET cluster_id = ?2 WHERE id = ?1 AND cluster_id IS NULL')
            .bind(postId, previous.cluster_id)
            .run();
        }
        throw err;
      }
      if (previous?.cluster_id) {
        // A card emptied by the move has no evidence left; one with other posts stays.
        await db
          .prepare('DELETE FROM clusters WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM posts WHERE cluster_id = ?1)')
          .bind(previous.cluster_id)
          .run();
      }
    }
  }
  return results;
}

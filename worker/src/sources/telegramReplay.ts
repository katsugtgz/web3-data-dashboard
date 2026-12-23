import type { ParseContext } from '../normalize/parse';
import { parseDropPost } from '../normalize/parse';
import { buildSurfIndex, ingestPostIntoCluster, type IngestPostInput, type IngestPostResult } from '../normalize/cluster';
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
  const sources = await Promise.all(
    pages.map(({ entry }) =>
      db
        .prepare('SELECT lang, trust FROM sources WHERE id = ?1 AND enabled = 1')
        .bind(`telegram:${entry.handle}`)
        .first<{ lang: string | null; trust: number }>(),
    ),
  );

  const jobs = pages.flatMap(({ entry, posts }, i) => {
    const src = sources[i];
    if (!src) return [];
    const parseCtx: ParseContext = {
      knownDomains: projectDomains,
      surfByDomain: surfIndex.byDomain,
      surfByTicker: surfIndex.byTicker,
      sourceLang: src.lang ?? undefined,
    };
    const regroup = new Set(entry.regroup);
    const wanted = new Set([...(entry.ingest ?? []), ...regroup]);
    return posts.flatMap(post => {
      if (!wanted.has(post.msgNum) || post.postedAt < nowMs - REPLAY_MAX_AGE_MS) return [];
      const parsed = parseDropPost(post.text, post.urls, { ...parseCtx, postUrl: post.postUrl, postedAt: post.postedAt });
      if (!parsed.isRelevantDrop) return [];
      const input: IngestPostInput = {
        postId: `telegram:${entry.handle}:${post.msgId}`,
        sourceId: `telegram:${entry.handle}`,
        sourceTrust: src.trust,
        postUrl: post.postUrl,
        postedAt: post.postedAt,
        text: post.text,
        htmlUrls: post.urls,
        forwardedFrom: post.forwardedFrom,
        sourceLang: src.lang ?? undefined,
      };
      const ingest = () =>
        ingestPostIntoCluster(db, input, parseCtx, surfIndex, projectDomains, platformDomains, nowMs, parsed);
      return [{ postId: input.postId, regroup: regroup.has(post.msgNum), ingest }];
    });
  });

  // One at a time, in order: posts can share a card, and each write reads the last one's result.
  const results: IngestPostResult[] = [];
  const runFrom = async (idx: number): Promise<void> => {
    if (idx >= jobs.length) return;
    const { postId, regroup, ingest } = jobs[idx];
    results.push(await (regroup ? moveToOwnCard(db, postId, ingest) : ingest()));
    return runFrom(idx + 1);
  };
  await runFrom(0);
  return results;
}

/** Detaches a post from its card, re-ingests it, and restores the old link if that fails. */
async function moveToOwnCard(
  db: D1Database,
  postId: string,
  ingest: () => Promise<IngestPostResult>,
): Promise<IngestPostResult> {
  const previous = await db
    .prepare('SELECT cluster_id FROM posts WHERE id = ?1')
    .bind(postId)
    .first<{ cluster_id: string | null }>();
  if (!previous?.cluster_id) return ingest();

  await db.prepare('UPDATE posts SET cluster_id = NULL WHERE id = ?1').bind(postId).run();
  let result: IngestPostResult;
  try {
    result = await ingest();
  } catch (err) {
    await db
      .prepare('UPDATE posts SET cluster_id = ?2 WHERE id = ?1 AND cluster_id IS NULL')
      .bind(postId, previous.cluster_id)
      .run();
    throw err;
  }
  // A card emptied by the move has no evidence left; one with other posts stays.
  await db
    .prepare('DELETE FROM clusters WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM posts WHERE cluster_id = ?1)')
    .bind(previous.cluster_id)
    .run();
  return result;
}

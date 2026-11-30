/**
 * Read-only preview. Never opens a DB, fetches an untrusted URL or adjusts a
 * cursor. Input: JSON array of parsed, attributable public Telegram posts.
 */
import { readFile } from 'node:fs/promises';
import { discoverObservations, CAMPAIGNS, type SourcePost } from '../shared/opportunities';

export function previewReplay(posts: SourcePost[], now: number) {
  const records = posts.flatMap((post) => discoverObservations(post)).filter((row) => row.postedAt <= now);
  const unique = new Map(records.map((row) => [row.campaign + '|' + row.postUrl, row]));
  return [...unique.values()]
    .sort((a, b) => a.campaign.localeCompare(b.campaign) || a.postUrl.localeCompare(b.postUrl))
    .map((row) => {
      const c = CAMPAIGNS.find((c) => c.id === row.campaign)!;
      return {
        ...row,
        issuer: c.terms.issuer,
        official: c.terms.officialUrl,
        kind: c.terms.kind,
        active:
          now >= Date.parse(c.terms.reviewedAt) &&
          now < Date.parse(c.reviewBy) &&
          (!c.terms.deadline || now < Date.parse(c.terms.deadline)),
      };
    });
}
if (import.meta.main) {
  const [file, asOf] = process.argv.slice(2);
  if (!file) throw new Error('Usage: bun scripts/replay-opportunities.mts posts.json [ISO timestamp]');
  const time = asOf ? Date.parse(asOf) : Date.now();
  if (!Number.isFinite(time)) throw new Error('Expected an ISO timestamp');
  const posts = JSON.parse(await readFile(file, 'utf8')) as SourcePost[];
  if (
    !Array.isArray(posts) ||
    !posts.every(
      (p) => typeof p?.text === 'string' && Array.isArray(p.urls) && p.urls.every((u) => typeof u === 'string'),
    )
  )
    throw new Error('Expected parsed Telegram posts');
  console.log(
    JSON.stringify(
      { mode: 'dry-run', asOf: new Date(time).toISOString(), observations: previewReplay(posts, time) },
      null,
      2,
    ),
  );
}

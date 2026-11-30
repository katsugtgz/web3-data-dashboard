// Offline evidence only. Reads a saved HTML preview; never fetches or writes storage.
import { parseTelegramHtml } from '../worker/src/sources/telegram';
import { parseDropPost } from '../worker/src/normalize/parse';
import { getRegistrableDomain } from '../worker/src/normalize/domains';

function normalizeRecapName(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchesRecapChild(label: string, parsed: ReturnType<typeof parseDropPost>, text: string): boolean {
  const wanted = normalizeRecapName(label);
  const name = normalizeRecapName(parsed.project);
  const headline = normalizeRecapName(text.split('\n', 1)[0]);
  return wanted !== '' && (name.replaceAll(' ', '') === wanted.replaceAll(' ', '') ||
    headline === wanted || headline.startsWith(wanted + ' '));
}

export async function previewWingfoRecaps(html: string, asOfMs: number) {
  if (!Number.isFinite(asOfMs)) throw new Error('A valid capture timestamp is required.');
  const posts = await parseTelegramHtml(html, 'infomindao', asOfMs);
  const originals = new Map(posts.map(post => [post.msgId, post]));
  const cutoff = asOfMs - 14 * 86_400_000;
  return posts.filter(p => p.recap && p.postedAt >= cutoff).map(recap => ({
    parent: recap.postUrl,
    children: recap.recap!.children.map(row => {
      const src = originals.get(row.msgId);
      if (!src) return { ...row, status: 'missing_from_capture' as const };
      const source = { ...row, source: src.postUrl, postedAt: src.postedAt };
      if (src.recap || src.postedAt < cutoff || src.postedAt > recap.postedAt)
        return { ...source, status: 'not_supported' as const };
      const parsed = parseDropPost(src.text, src.urls, { postUrl: src.postUrl });
      const actionable = parsed.isRelevantDrop && parsed.projectDomain &&
        matchesRecapChild(row.label, parsed, src.text) &&
        parsed.taskTypes.some(type => type !== 'other' && type !== 'social') &&
        parsed.urls.some(url => /^https:\/\//i.test(url) && getRegistrableDomain(url) === parsed.projectDomain);
      return actionable
        ? { ...source, status: 'candidate' as const, project: parsed.project }
        : { ...source, status: 'not_supported' as const };
    }),
  }));
}

if (import.meta.main) {
  const [file, timestamp] = process.argv.slice(2);
  if (!file || !timestamp || !Number.isFinite(Date.parse(timestamp))) {
    console.error('Usage: bun scripts/preview-wingfo.mts <saved-channel.html> <capture-time-ISO8601>');
    process.exit(1);
  }
  console.log(JSON.stringify(await previewWingfoRecaps(await Bun.file(file).text(), Date.parse(timestamp)), null, 2));
}

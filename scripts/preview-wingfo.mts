// Offline evidence only. Reads a saved HTML preview; never fetches or writes storage.
import { parseTelegramHtml } from '../worker/src/sources/telegram';
import { parseDropPost } from '../worker/src/normalize/parse';
import { getRegistrableDomain, isRedirectWrapperUrl } from '../worker/src/normalize/domains';
import { resolveDeadline } from '../shared/deadline';
import { telegramMessageReference } from '../shared/telegramRecap';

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

export async function previewTelegramRecaps(html: string, handle: string, asOfMs: number) {
  if (!Number.isFinite(asOfMs)) throw new Error('A valid capture timestamp is required.');
  if (!/^[a-z][a-z0-9_]{3,31}$/i.test(handle)) throw new Error('A public Telegram channel is required.');
  const channel = handle.toLowerCase();
  const posts = await parseTelegramHtml(html, channel, asOfMs);
  const originals = new Map(posts.map(post => [post.msgId, post]));
  const cutoff = asOfMs - 14 * 86_400_000;
  return posts.filter(p => p.recap && p.postedAt >= cutoff && p.postedAt <= asOfMs).map(recap => ({
    parent: recap.postUrl,
    parentPostedAt: recap.postedAt,
    ...(recap.recap?.truncated ? { partial: true as const } : {}),
    children: recap.recap!.children.map(row => {
      const src = originals.get(row.msgId);
      if (row.conflicting || recap.recap?.truncated) return { ...row, status: 'conflicting_evidence' as const };
      if (!src) return { ...row, status: 'missing_from_capture' as const };
      const source = { ...row, source: src.postUrl, postedAt: src.postedAt };
      const ref = telegramMessageReference(src.postUrl);
      // This widget cannot be a valid earlier original. Do not attach its
      // conflicting date/identity to the review context for other children.
      if (!ref || ref.handle !== channel || ref.msgId !== row.msgId ||
          src.postedAt > recap.postedAt || src.postedAt > asOfMs)
        return { ...row, status: 'not_supported' as const, reason: 'invalid_source_lineage' as const };
      if (src.recap || src.postedAt < cutoff) return { ...source, status: 'not_supported' as const };
      const parsed = parseDropPost(src.text, src.urls, { postUrl: src.postUrl, postedAt: src.postedAt });
      const deadline = resolveDeadline(parsed.deadline,src.postedAt);
      const actionable = parsed.isRelevantDrop && !parsed.isRoundup && parsed.projectDomain &&
        (!parsed.deadline || (deadline !== null && deadline > asOfMs)) &&
        matchesRecapChild(row.label, parsed, src.text) &&
        parsed.taskTypes.some(type => type !== 'other' && type !== 'social') &&
        parsed.urls.some(raw => {
          try {
            const url = new URL(raw);
            return url.protocol === 'https:' && !url.username && !url.password && !url.port && !isRedirectWrapperUrl(url) && getRegistrableDomain(raw) === parsed.projectDomain;
          } catch { return false; }
        });
      return actionable
        ? { ...source, status: 'candidate' as const, project: parsed.project }
        : { ...source, status: 'not_supported' as const };
    }),
  }));
}

export function previewWingfoRecaps(html: string, asOfMs: number) {
  return previewTelegramRecaps(html,'infomindao',asOfMs);
}

if (import.meta.main) {
  const [file, timestamp, handle = 'infomindao'] = process.argv.slice(2);
  if (!file || !timestamp || !Number.isFinite(Date.parse(timestamp))) {
    console.error('Usage: bun scripts/preview-wingfo.mts <saved-channel.html> <capture-time-ISO8601> [channel]');
    process.exit(1);
  }
  console.log(JSON.stringify(await previewTelegramRecaps(await Bun.file(file).text(),handle,Date.parse(timestamp)), null, 2));
}

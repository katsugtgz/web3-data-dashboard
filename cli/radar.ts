import { browse } from './browse/read';
import { createReader, ReadError, type Read } from './browse/transport';
import { catalog, context, detail, summary } from './catalog';

const usage =
  'radar context | airdrops list [--limit 1..100] [--offset N] | airdrops show <id> | browse <https-url> [--json]';
class UsageError extends Error {}
function done(command: string, status: string, data: unknown, exit = 0, error: string | null = null) {
  return { exit, result: { schema_version: 1, command, status, data, error } };
}
export async function run(raw: string[], read: Read = createReader(), now: () => number = Date.now) {
  const args = raw.filter((v) => v !== '--json');
  let command = 'invalid';
  try {
    if (!args.length || (args.length === 1 && ['--help', '-h', 'help'].includes(args[0])))
      return done('help', 'ok', { usage });
    if (args[0] === 'context' && args.length === 1) return done('context', 'ok', context);
    if (args[0] === 'browse' && args.length === 2) {
      command = 'browse';
      const v = await browse(args[1], read);
      return done(command, v.status, v.data, v.status === 'ok' ? 0 : 3);
    }
    if (args[0] === 'airdrops' && args[1] === 'list') {
      command = 'airdrops.list';
      let limit = 20,
        offset = 0;
      const seen = new Set<string>();
      for (let i = 2; i < args.length; i += 2) {
        const k = args[i],
          v = args[i + 1];
        if (!['--limit', '--offset'].includes(k) || seen.has(k) || !v || !/^\d{1,9}$/.test(v))
          throw new UsageError();
        seen.add(k);
        if (k === '--limit') {
          limit = Number(v);
          if (limit < 1 || limit > 100) throw new UsageError();
        } else offset = Number(v);
      }
      const { cards, provenance } = await catalog(read, now);
      return done(command, 'ok', {
        items: cards.slice(offset, offset + limit).map(summary),
        offset,
        limit,
        total: cards.length,
        next_offset: offset + limit < cards.length ? offset + limit : null,
        provenance,
      });
    }
    if (args[0] === 'airdrops' && args[1] === 'show' && args.length === 3) {
      command = 'airdrops.show';
      const { cards, provenance } = await catalog(read, now);
      const c = cards.find((c) => c.id === args[2]);
      return c
        ? done(command, 'ok', { card: detail(c), provenance })
        : done(command, 'not_found', { provenance }, 4, 'No catalog card with this exact ID');
    }
    throw new UsageError();
  } catch (e) {
    if (e instanceof UsageError) return done(command, 'usage', null, 2, usage);
    if (e instanceof ReadError)
      return done(command, e.code, e.observation ?? null, e.code === 'not_found' ? 4 : 3, e.message);
    return done(command, 'unavailable', null, 3, 'Public source unavailable');
  }
}
if (import.meta.main) {
  const { result, exit } = await run(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (exit) console.error('radar: ' + (result.error ?? result.status));
  process.exitCode = exit;
}

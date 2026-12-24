import type { FeedItem } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** A relative span longer than this is usually a task length ("hold for 30 days"), not an end date. */
const MAX_SPAN_MS = 14 * DAY_MS;
/** A date with no year this far behind the post is ambiguous, so it is left unresolved. */
const RECENT_PAST_MS = 14 * DAY_MS;
const YEAR_GUESS_PAST_MS = 60 * DAY_MS;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH_SRC = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';

const LABEL_RE =
  /^(?:end date|closing date|deadline|last call|last chance|last day|final day|time left|cutoff|runs until|ends?|ending|closes?|closing|expires?|expiring|lasts?|until|till|before|within|through|hurry|due|only|by)\b(?! of )[\s:]*/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(z|[+-]\d{2}:?\d{2})?)?$/;
const MONTH_DAY_RE = new RegExp(`^${MONTH_SRC}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?$`);
const DAY_MONTH_RE = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_SRC}(?:,?\\s+(\\d{4}))?$`);
const MONTH_YEAR_RE = new RegExp(`^${MONTH_SRC}\\s+(20\\d{2})$`);
const QUARTER_RE = /^q([1-4])(?:\s*(20\d{2}))?$/;
const SPAN_RE = /^(\d{1,3}|a|an|one|two|three)\s*(h|hrs?|hours?|days?|weeks?)$/;
const COUNT_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };

/** Last millisecond of a UTC calendar day, or null for a date that does not exist. */
function endOfDay(year: number, month: number, day: number): number | null {
  const start = new Date(Date.UTC(year, month, day));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month || start.getUTCDate() !== day) return null;
  return start.getTime() + DAY_MS - 1;
}

const endOfMonth = (year: number, month: number): number => Date.UTC(year, month + 1, 1) - 1;

/** Picks the year that puts a yearless date nearest after the post, or null when that is a guess. */
function nearestYear(end: (year: number) => number | null, postedAt: number | null): number | null {
  if (postedAt === null) return null;
  const posted = new Date(postedAt).getUTCFullYear();
  for (const year of [posted - 1, posted, posted + 1]) {
    const at = end(year);
    if (at === null || at < postedAt - YEAR_GUESS_PAST_MS) continue;
    return at < postedAt - RECENT_PAST_MS ? null : at;
  }
  return null;
}

function resolveRelative(text: string, postedAt: number): number | null {
  const posted = new Date(postedAt);
  const [y, m, d] = [posted.getUTCFullYear(), posted.getUTCMonth(), posted.getUTCDate()];
  const today = Date.UTC(y, m, d) + DAY_MS - 1;
  const weekday = posted.getUTCDay();

  if (/^(?:today|tonight|eod|end of day)$/.test(text)) return today;
  if (/^(?:tomorrow|tmrw)$/.test(text)) return today + DAY_MS;
  // Weeks end on Sunday.
  const endOfWeek = today + ((7 - weekday) % 7) * DAY_MS;
  if (/^(?:this|end of) week$/.test(text)) return endOfWeek;
  if (text === 'next week') return endOfWeek + 7 * DAY_MS;
  if (/^(?:this|end of) month$/.test(text)) return endOfMonth(y, m);
  if (text === 'next month') return endOfMonth(y, m + 1);
  if (/^(?:this|end of) year$/.test(text)) return endOfMonth(y, 11);
  if (text === 'next year') return endOfMonth(y + 1, 11);
  if (text === 'end of quarter') return endOfMonth(y, m - (m % 3) + 2);

  const day = text.match(/^(this |next )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*day$/);
  if (day) {
    const ahead = (WEEKDAYS.indexOf(day[2]!) - weekday + 7) % 7;
    // "Next Friday" is read as the later of its two meanings, so nothing closes early.
    return today + (day[1] === 'next ' ? ahead + 7 : ahead) * DAY_MS;
  }

  const span = text.match(SPAN_RE);
  if (span) {
    const count = COUNT_WORDS[span[1]!] ?? Number(span[1]);
    const unit = span[2]!.startsWith('h') ? HOUR_MS : span[2]!.startsWith('d') ? DAY_MS : 7 * DAY_MS;
    return count > 0 && count * unit <= MAX_SPAN_MS ? postedAt + count * unit : null;
  }
  return null;
}

/**
 * Turns deadline text into the moment it passes (epoch ms). `postedAt` is when
 * the text was written: "24 hours", "tomorrow" and yearless dates only mean
 * something next to it. Dates end with their UTC day. Returns null instead of
 * guessing when the text is vague ("few days") or could mean two dates.
 */
export function resolveDeadline(raw: string | null | undefined, postedAt?: number | null): number | null {
  const full = (raw ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!full) return null;
  const posted = typeof postedAt === 'number' && Number.isFinite(postedAt) && postedAt > 0 ? postedAt : null;

  const iso = full.match(ISO_RE);
  if (iso) {
    const [, y, mo, d, h, mi, s, zone] = iso;
    const dayEnd = endOfDay(Number(y), Number(mo) - 1, Number(d));
    if (dayEnd === null || h === undefined) return dayEnd;
    if (Number(h) > 23 || Number(mi) > 59 || Number(s ?? 0) > 59) return null;
    const at = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}${zone && zone !== 'z' ? zone : 'Z'}`);
    return Number.isFinite(at) ? at : null;
  }

  const isBefore = full.startsWith('before ');
  const text = full.replace(LABEL_RE, '');

  const monthDay = text.match(MONTH_DAY_RE);
  const dayMonth = monthDay ? null : text.match(DAY_MONTH_RE);
  if (monthDay || dayMonth) {
    const month = MONTHS.indexOf((monthDay ? monthDay[1] : dayMonth![2])!);
    const day = Number(monthDay ? monthDay[2] : dayMonth![1]);
    const year = monthDay ? monthDay[3] : dayMonth![3];
    if (year) {
      const at = endOfDay(Number(year), month, day);
      // "Live until Jan 23, 2025" in a 2026 post is a mistyped year, so the real end is unknown.
      return at !== null && posted !== null && at < posted - YEAR_GUESS_PAST_MS ? null : at;
    }
    return nearestYear(candidate => endOfDay(candidate, month, day), posted);
  }

  const monthYear = text.match(MONTH_YEAR_RE);
  if (monthYear) return endOfMonth(Number(monthYear[2]), MONTHS.indexOf(monthYear[1]!));

  const quarter = text.match(QUARTER_RE);
  if (quarter) {
    const first = (Number(quarter[1]) - 1) * 3;
    const end = (year: number) => (isBefore ? Date.UTC(year, first, 1) - 1 : endOfMonth(year, first + 2));
    return quarter[2] ? end(Number(quarter[2])) : nearestYear(end, posted);
  }

  // "Before this month" points backwards; it is never an offer's end.
  if (posted === null || (isBefore && /^(?:this|next) /.test(text))) return null;
  return resolveRelative(text, posted);
}

/**
 * True when a drop's deadline has passed and nothing was posted about it since.
 * A later post may announce a new round, so that drop stays in the open list
 * and only its deadline is marked as past.
 */
export function isEndedDrop(item: Pick<FeedItem, 'deadlineAt' | 'lastSeen'>, now: number): boolean {
  return typeof item.deadlineAt === 'number' && item.deadlineAt < now && item.lastSeen <= item.deadlineAt;
}

export const orDash = <T,>(v: T | null | undefined): T | string => (v == null ? '—' : v);

export function sortVal(s: string): number | null {
  // Legacy display strings can include direction arrows and CJK magnitude units.
  const cleaned = s.replace(/[▲▼$,+%\s]/g, '');
  const m = cleaned.match(/^(-?\d+(?:\.\d+)?)([KMBT\u4e07\u4ebf]?)$/i);
  if (!m) return null;
  const mult: Record<string, number> = {
    '': 1,
    K: 1e3,
    M: 1e6,
    B: 1e9,
    T: 1e12,
  };
  // Numeric checks keep the minifier from emitting literal Han object keys.
  const suffix = m[2].toUpperCase();
  const code = suffix.charCodeAt(0);
  const multiplier = code === 0x4e07 ? 1e4 : code === 0x4ebf ? 1e8 : mult[suffix];
  const value = parseFloat(m[1]) * multiplier;
  return /▼/.test(s) ? -Math.abs(value) : value;
}

export function cmpCells(a: string, b: string): number {
  const x = sortVal(a);
  const y = sortVal(b);
  return x !== null && y !== null ? x - y : a.localeCompare(b);
}

export function parseFunding(f: string, raiseNum?: number): number {
  if (typeof raiseNum === 'number' && Number.isFinite(raiseNum) && raiseNum > 0) return raiseNum;
  const v = sortVal(f);
  return v !== null && v > 0 ? v : -1;
}

export function parseCost(c: string, costNum?: number): number {
  if (typeof costNum === 'number' && Number.isFinite(costNum)) return costNum;
  if (/^free$/i.test(c.trim())) return 0;
  const v = sortVal(c);
  return v !== null ? v : Number.MAX_SAFE_INTEGER;
}

const recordedAgeDays = (updatedTs: number | undefined, nowMs: number): number | null => {
  if (typeof updatedTs !== 'number' || !Number.isFinite(updatedTs) || updatedTs <= 0 || !Number.isFinite(nowMs)) return null;
  return (nowMs / 1000 - updatedTs) / 86_400;
};

/** Invalid future historical timestamps must not be sorted as today's updates. */
export function parseUpdatedDays(u: string, updatedTs?: number, nowMs = Date.now()): number {
  const days = recordedAgeDays(updatedTs, nowMs);
  if (days !== null) return days < 0 ? Number.MAX_SAFE_INTEGER : days;
  const s = u.trim().toLowerCase();
  if (s === 'today') return 0;
  const d = s.match(/^(\d+)\s*d$/);
  if (d) return Number(d[1]);
  const mo = s.match(/^(\d+)\s*mo$/);
  if (mo) return Number(mo[1]) * 30;
  return Number.MAX_SAFE_INTEGER;
}

/** Recompute source date age for stale snapshots too; do not clamp future data to Today. */
export function formatCardUpdatedLabel(u: string, updatedTs?: number, nowMs = Date.now()): string {
  const days = recordedAgeDays(updatedTs, nowMs);
  if (days === null) return u === 'today' ? 'Today' : u || '—';
  if (days < 0) return 'Future date · Review';
  if (days < 1) return 'Today';
  return days < 30 ? `${Math.floor(days)}d` : `${Math.floor(days / 30)}mo`;
}

/** A reported historical token status plus a future calendar date needs review, not an invented date/state. */
export function isReportedTgeDateConflict(status: string, dateText: string, nowMs = Date.now()): boolean {
  if (status.trim().toLowerCase() !== 'token live') return false;
  const match = dateText.trim().match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2] ?? 1), day = Number(match[3] ?? 1);
  const instant = new Date(Date.UTC(year, month - 1, day));
  if (instant.getUTCFullYear() !== year || instant.getUTCMonth() !== month - 1 || instant.getUTCDate() !== day) return false;
  return instant.getTime() > nowMs;
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return !u.username && !u.password;
  } catch {
    return false;
  }
}

const SCHEME_PREFIX_RE = /^[a-z][a-z0-9+.-]*:/i;
const BARE_DOMAIN_URL_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d+)?(?:[/?#].*)?$/i;
const ASCII_TLD_RE = /^[a-z]{2,}$/i;

/**
 * Normalizes an external link URL for safe anchor/brief usage.
 * Keeps valid http(s) URLs, upgrades scheme-less domain paths (e.g.
 * "t.me/DoodlesUP_bot") to https://, decodes stray &amp;, and rejects
 * non-HTTP schemes, embedded credentials, and malformed hosts.
 */
export function normalizeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().replace(/&amp;/gi, '&');
  if (!cleaned || /\s/.test(cleaned)) return null;

  let candidate: string;
  if (SCHEME_PREFIX_RE.test(cleaned)) {
    if (!/^https?:\/\//i.test(cleaned)) return null;
    candidate = cleaned;
  } else {
    if (!BARE_DOMAIN_URL_RE.test(cleaned)) return null;
    candidate = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.')) return null;
    const tld = host.split('.').pop() ?? '';
    if (!SCHEME_PREFIX_RE.test(cleaned) && !ASCII_TLD_RE.test(tld)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function hostnameLabel(url: string): string {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function parseMinutes(m: string): number | null {
  const match = m.trim().match(/^(\d+)\s*min$/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function formatRaiseShort(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  if (amount >= 999_995_000) return `$${(amount / 1e9).toFixed(2)}B`;
  if (amount >= 999_500) return `$${(amount / 1e6).toFixed(2)}M`;
  if (amount >= 999.5) return `$${(amount / 1e3).toFixed(0)}K`;
  return `$${amount.toFixed(0)}`;
}

export function formatClock(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function isStaleTimestamp(tsMs: number | null | undefined, maxAgeMs: number, nowMs = Date.now()): boolean {
  if (typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs <= 0) return false;
  return nowMs - tsMs > maxAgeMs;
}

export function changeToneClass(value: string): 'up' | 'dn' | '' {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '—') return '';
  const num = sortVal(trimmed);
  if (num === null || num === 0) return '';
  if (/^\+[\d$]/.test(trimmed)) return num > 0 ? 'up' : '';
  if (/^-[\d$]/.test(trimmed)) return num < 0 ? 'dn' : '';
  return '';
}

export function formatRelativeTime(tsMs: number, nowMs = Date.now()): string {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return 'unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

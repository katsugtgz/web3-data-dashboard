import { telegramMessageReference } from '../../shared/telegramRecap';

/** Advisory roundup context. This UI does not create a feed item or verify a campaign. */
type ReviewStatus = 'candidate' | 'missing_from_capture' | 'not_supported' | 'conflicting_evidence';
type Section = 'new' | 'update' | 'listed';

type TelegramReference = NonNullable<ReturnType<typeof telegramMessageReference>>;
type Child = {
  msgId: string;
  url: string;
  label: string;
  section: Section;
  status: ReviewStatus;
  postedAt?: number;
  duplicates: number;
  current: boolean;
};
type Context = { parent: TelegramReference; parentPostedAt: number; children: Child[] };

const MAX_CHILDREN = 64;
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
function reference(value: unknown): TelegramReference | null {
  if (typeof value !== 'string' || value.length > 110) return null;
  return telegramMessageReference(value);
}
function date(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return undefined;
  return Number.isNaN(new Date(value).getTime()) ? undefined : value;
}
function isStatus(value: unknown): value is ReviewStatus {
  return value === 'candidate' || value === 'missing_from_capture' || value === 'not_supported' || value === 'conflicting_evidence';
}
function isSection(value: unknown): value is Section {
  return value === 'new' || value === 'update' || value === 'listed';
}
function label(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 160 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) return undefined;
  return value.trim() || undefined;
}

/**
 * Accept only an explicit, same-channel review artifact. To render it on a drop,
 * one captured original must exactly match a Telegram source URL AND timestamp
 * already present on that drop. No implicit mapping by title or date alone.
 */
export function prepareRecapContext(report: unknown, itemSources: readonly unknown[]): Context | null {
  const value = record(report);
  const parent = reference(value?.parent);
  const parentPostedAt = date(value?.parentPostedAt);
  if (!parent || parentPostedAt === undefined || value?.partial === true || !Array.isArray(value?.children) || value.children.length === 0 || value.children.length > MAX_CHILDREN) return null;

  const map = new Map<string, Child>();
  for (const raw of value.children) {
    const row = record(raw);
    if (!row || typeof row.msgId !== 'string' || !isStatus(row.status) || !isSection(row.section)) return null;
    const childRef = reference(`https://t.me/${parent.handle}/${row.msgId}`);
    if (!childRef || childRef.msgId !== row.msgId || Number(row.msgId) >= Number(parent.msgId)) return null;
    const name = label(row.label);
    if (!name) return null;
    const url = childRef.url;
    const original = reference(row.source);
    // A parent reference is not evidence that the original was captured.
    if (row.source !== undefined && original?.url !== url) return null;
    const parsedDate = date(row.postedAt);
    if (row.postedAt !== undefined && (parsedDate === undefined || parsedDate > parentPostedAt)) return null;
    const postedAt = original?.url === url && row.status !== 'missing_from_capture' ? parsedDate : undefined;
    const status = row.status === 'candidate' && (original === null || postedAt === undefined) ? 'missing_from_capture' : row.status;
    const child: Child = { msgId: row.msgId, url, label: name, section: row.section, status, postedAt, current: false, duplicates: 0 };
    const prior = map.get(child.msgId);
    if (prior) {
      const different = prior.label !== child.label || prior.status !== child.status || prior.section !== child.section || prior.postedAt !== child.postedAt;
      map.set(child.msgId, { ...prior, duplicates: prior.duplicates + 1, ...(different ? { label: `Message #${child.msgId}`, status: 'conflicting_evidence' as const, postedAt: undefined } : {}) });
    } else map.set(child.msgId, child);
  }
  const children = [...map.values()].map(child => ({
    ...child,
    current: child.status === 'candidate' && child.postedAt !== undefined && itemSources.some(raw => {
      const source = record(raw);
      return source?.platform === 'telegram' && reference(source.postUrl)?.url === child.url && source.postedAt === child.postedAt;
    }),
  }));
  return children.some(child => child.current) ? { parent, parentPostedAt, children } : null;
}
const STATUS_LABEL: Record<ReviewStatus, string> = {
  candidate: 'Original captured',
  missing_from_capture: 'Source not captured',
  not_supported: 'Not actionable',
  conflicting_evidence: 'Conflicting evidence',
};
function PostDate({ postedAt }: { postedAt?: number }) {
  if (postedAt === undefined) return <span className="recap-context-date">Original date unknown</span>;
  return (
    <time className="recap-context-date mono" dateTime={new Date(postedAt).toISOString()}>
      {new Date(postedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC
    </time>
  );
}
function MessageLink({ url, label }: { url: string; label: string }) {
  return <a className="recap-context-link" href={url} target="_blank" rel="noopener noreferrer">{label}<span className="sr"> (opens in a new tab)</span></a>;
}

export function RecapContext({ report, itemSources }: { report?: unknown; itemSources: readonly unknown[] }) {
  const context = prepareRecapContext(report, itemSources);
  if (!context) return null;
  const { parent, parentPostedAt, children } = context;
  return (
    <details className="recap-context" aria-label="Roundup context">
      <summary className="recap-context-summary">
        <span className="recap-context-heading">Roundup context</span>
        <span className="recap-context-count mono">{children.length} referenced {children.length === 1 ? 'post' : 'posts'}</span>
      </summary>
      <div className="recap-context-body">
        <p className="recap-context-note">Reference only. The roundup is not an opportunity or a freshness signal. A captured source is not proof of eligibility.</p>
        <MessageLink url={parent.url} label={"@" + parent.handle + " · Roundup #" + parent.msgId} />
        <span className="recap-context-date">Roundup posted: <PostDate postedAt={parentPostedAt} /></span>
        <ul className="recap-context-list" aria-label="Referenced Telegram messages">
          {children.map(child => (
            <li className="recap-context-row" key={child.msgId}>
              <div className="recap-context-source">
                <strong>{child.label}</strong>
                <span className="recap-context-message mono">Message #{child.msgId} · {child.section}</span>
                <PostDate postedAt={child.postedAt} />
              </div>
              <div className="recap-context-states">
                <span className={`recap-context-status is-${child.status}`}>{STATUS_LABEL[child.status]}</span>
                {child.current && <span className="recap-context-current">Current drop</span>}
                {child.duplicates > 0 && <span className="recap-context-duplicate">{child.duplicates} duplicate {child.duplicates === 1 ? 'reference' : 'references'}</span>}
              </div>
              <MessageLink url={child.url} label={child.status === 'candidate' ? 'Original post' : 'Referenced message'} />
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

import { prepareRecapContext, type ReviewStatus } from '../lib/recapContext';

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

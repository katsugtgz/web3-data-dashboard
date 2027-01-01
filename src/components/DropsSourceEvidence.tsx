import type { FeedSourceDetail, FeedSourceRef } from '../../shared/types';
import type { SourceEvidenceState } from '../hooks/useDropSourceDetails';
import { sourceDetailReasonText, sourceRefKey } from '../lib/dropSourceDetails';
import { formatSourceHandle } from '../lib/feedDisplay';
import { formatRelativeTime, normalizeExternalUrl } from '../lib/format';
import { PlatformBadge } from './EntityVisual';
import { ExternalLinkIcon } from './Icons';

function SourceDate({ postedAt }: { postedAt: number }) {
  const date = new Date(postedAt);
  if (postedAt <= 0 || !Number.isFinite(date.getTime())) return <span className="note">Original date unknown</span>;
  return (
    <time dateTime={date.toISOString()} className="drop-timeline-time mono">
      {date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC · {formatRelativeTime(postedAt)}
    </time>
  );
}

function SourceActions({ evidence }: { evidence: FeedSourceDetail }) {
  if (evidence.steps.length === 0) {
    return <p className="note">{evidence.stepsTruncated ? 'Partial step capture; no step text available.' : 'No source actions extracted. The original may still contain steps.'}</p>;
  }
  return (
    <div className="drop-source-steps">
      <h4>{evidence.steps.length} extracted source {evidence.steps.length === 1 ? 'action' : 'actions'}</h4>
      <p className="note">May not include every original step.</p>
      {evidence.stepsTruncated && <p className="note">Partial step list — extraction was limited.</p>}
      <ol className="drop-step-list" aria-label="Captured source steps">
        {evidence.steps.map((step, index) => (
          <li key={`${index}:${step}`} className="drop-step">
            <span className="drop-step-num mono" aria-hidden="true">{index + 1}</span>
            <span className="drop-step-text drop-source-step-text" dir="auto">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function CapturedSourceBody({ evidence }: { evidence: FeedSourceDetail }) {
  const reason = sourceDetailReasonText(evidence.status, evidence.reason);
  return (
    <>
      <p className="note drop-source-status">
        {evidence.status === 'partial' ? 'Partial capture — some original content may be missing.' : 'As captured — not independently verified.'}
      </p>
      {reason && <p className="note drop-source-status">{reason}</p>}
      {evidence.text?.trim() ? (
        <p className="drop-source-text" dir="auto">{evidence.text}</p>
      ) : <p className="note">Source text unavailable.</p>}
      <SourceActions evidence={evidence} />
    </>
  );
}

function UnavailableSourceBody({ loading, hasLink, evidence }: { loading: boolean; hasLink: boolean; evidence?: FeedSourceDetail }) {
  if (loading) return <p className="note drop-source-status">Waiting for captured source content…</p>;
  const reason = evidence ? sourceDetailReasonText(evidence.status, evidence.reason) : undefined;
  return (
    <>
      <p className="note drop-source-status">
        {hasLink ? 'Source text unavailable. Open the cited post to read its original content.' : 'Source text unavailable. No usable original-post link.'}
      </p>
      {reason && <p className="note drop-source-status">{reason}</p>}
    </>
  );
}

function CapturedPost({ source, evidence, loading }: { source: FeedSourceRef; evidence?: FeedSourceDetail; loading: boolean }) {
  const href = normalizeExternalUrl(source.postUrl);
  const label = formatSourceHandle(source.platform, source.handle) || source.platform;
  return (
    <li className="drop-source-entry">
      <div className="drop-source-ident">
        <PlatformBadge source={source.platform} size={12} />
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="drop-source-link">
            {label} <ExternalLinkIcon size={12} />
            <span className="sr"> original post (opens in a new tab)</span>
          </a>
        ) : <span className="drop-source-name">{label}</span>}
        <SourceDate postedAt={source.postedAt} />
      </div>
      {evidence && evidence.status !== 'unavailable'
        ? <CapturedSourceBody evidence={evidence} />
        : <UnavailableSourceBody loading={loading} hasLink={Boolean(href)} evidence={evidence} />}
    </li>
  );
}

/** The evidence is explicitly scoped to the public cited refs; no generated replacement of absent content. */
export function DropsSourceEvidence({ state }: { state: SourceEvidenceState }) {
  const byRef = new Map(state.status === 'ready' ? state.response.sources.map(row => [sourceRefKey(row), row]) : []);
  return (
    <section className="dlg-tasks drop-source-evidence" aria-label="Source timeline">
      <div className="dlg-section-head">
        <h3>Source timeline</h3>
        <span className="countchip mono">{state.refs.length} cited {state.refs.length === 1 ? 'post' : 'posts'}</span>
      </div>
      <p className="note">Source content as captured, when available. Only displayed citations are covered; the full original may differ. Source claims are not verified instructions.</p>
      {state.status === 'loading' && <p className="note" role="status">Loading captured source content…</p>}
      {state.status === 'unavailable' && <p className="note" role="status">Source text unavailable. The cluster summary and collected steps may be incomplete.</p>}
      {state.refs.length > 0 ? (
        <ol className="drop-source-list">
          {state.refs.map(ref => (
            <CapturedPost key={sourceRefKey(ref)} source={ref} evidence={byRef.get(sourceRefKey(ref))} loading={state.status === 'loading'} />
          ))}
        </ol>
      ) : <p className="note">No cited source post is available for this drop.</p>}
    </section>
  );
}

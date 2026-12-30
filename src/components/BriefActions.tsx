import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import { briefPresentation, describeBrief, RISK_BLOCKED_MESSAGE, type BriefDescriptor } from '../lib/agentBrief';
import { downloadMarkdown } from '../lib/clipboard';
import { buildPageBrief } from '../hooks/useCopyBriefController';
import { CopyIcon, DownloadIcon, EyeIcon, EyeOffIcon, InfoIcon, ShieldAlertIcon, ShieldCheckIcon } from './Icons';

interface Props<T extends FeedItem | Card> {
  target: T;
  profile: AgentProfile;
  slug: string;
  showBrief: boolean;
  onToggleBrief: () => void;
  onCopyBrief: (target: T) => void;
}

/**
 * Which brief Copy produces for an item that is not RISK: a reviewed playbook,
 * or report-only notes built from item data. Show it only next to a working Copy action.
 */
export function BriefBadge({ descriptor, className }: { descriptor: BriefDescriptor; className?: string }) {
  const { verified, badge, label } = descriptor;
  const Icon = verified ? ShieldCheckIcon : InfoIcon;
  const classes = `brief-badge ${verified ? 'is-verified' : 'is-unverified'}${className ? ` ${className}` : ''}`;
  return (
    <span className={classes} title={label}>
      <Icon size={12} />
      <span>{badge}</span>
    </span>
  );
}

/** Copy, preview, and download controls for an agent brief, or the RISK guardrail notice. */
export function BriefActions<T extends FeedItem | Card>({
  target,
  profile,
  slug,
  showBrief,
  onToggleBrief,
  onCopyBrief,
}: Props<T>) {
  const descriptor = describeBrief(target);
  if (descriptor.blocked) {
    return (
      <div className="dlg-risk-callout">
        <ShieldAlertIcon size={15} className="dlg-risk-icon" />
        <p className="note risk-blocked">{RISK_BLOCKED_MESSAGE}</p>
      </div>
    );
  }

  const presentation = briefPresentation(descriptor);
  return (
    <div className="dlg-brief-bar">
      <button type="button" className="btn" onClick={() => onCopyBrief(target)}>
        <CopyIcon size={14} />
        <span>{presentation.copy}</span>
      </button>
      <button type="button" className="chip" aria-expanded={showBrief} onClick={onToggleBrief}>
        {showBrief ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
        <span>{showBrief ? 'Hide preview' : presentation.preview}</span>
      </button>
      <button
        type="button"
        className="chip"
        onClick={() => {
          // Same context as Copy and Preview, so all three produce the same bytes.
          const md = buildPageBrief(target, profile);
          if (md) downloadMarkdown(`${slug}-${presentation.suffix}.md`, md);
        }}
      >
        <DownloadIcon size={14} />
        <span>{presentation.download} (.md)</span>
      </button>
      <BriefBadge descriptor={descriptor} />
    </div>
  );
}

import { useState } from 'react';
import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import {
  cleanFeedSteps,
  dedupeFeedSources,
  dedupeStrings,
  formatProjectTitle,
  formatRiskReasons,
  matchRadarCard,
  prepareFeedLinks,
} from '../lib/feedDisplay';
import { resolveEntityVisual, type ProjectLogoIndex } from '../lib/visualAssets';
import { buildPageBrief, type CopyStatus as CopyOutcome } from '../hooks/useCopyBriefController';
import { BriefActions } from './BriefActions';
import { CopyStatusBanner, type CopyStatus } from './CopyStatusBanner';
import { DropsDetailHeader } from './DropsDetailHeader';
import { DropsDetailMeta } from './DropsDetailMeta';
import {
  DropsDetailLinks,
  DropsDetailRadarLink,
  DropsDetailSafety,
  DropsDetailSteps,
} from './DropsDetailSections';
import { ModalDrawer } from './ModalDrawer';
import { DropsSourceEvidence } from './DropsSourceEvidence';
import { useDropSourceDetails } from '../hooks/useDropSourceDetails';
import { sourceDetailIdentity } from '../lib/dropSourceDetails';
import { RecapContext } from './RecapContext';
import { TrackerStatusControl } from './TrackerStatusControl';
import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';

const EMPTY_INDEX: ReadonlyMap<string, Card> = new Map();

interface Props {
  item: FeedItem | null;
  sourceDetailsLive?: boolean;
  /** Optional independently validated roundup review artifact; absent means no disclosure. */
  recapContext?: unknown;
  /** Curated cards keyed by id, used to resolve the Radar cross-link. */
  radarIndex?: ReadonlyMap<string, Card>;
  profile: AgentProfile;
  /** Any active copy outcome, whatever region it was addressed to; only the detail one is shown here. */
  copyStatus: CopyOutcome | null;
  /** Tracker feedback shown inside the top-layer dialog when no copy outcome is active. */
  trackerStatus?: CopyStatus | null;
  logoIndex?: ProjectLogoIndex | null;
  onCopyBrief: (item: FeedItem) => void;
  /** Switches to the Airdrops tab and opens the matched curated card. */
  onOpenRadar: (card: Card) => void;
  onClose: () => void;
  trackerEntry?: TrackerEntry;
  onTrackToggle?: () => void;
  onStatusChange?: (status: TrackerStatus) => void;
}

interface BodyProps {
  item: FeedItem;
  sourceDetailsLive: boolean;
  recapContext?: unknown;
  radarIndex: ReadonlyMap<string, Card>;
  profile: AgentProfile;
  logoIndex?: ProjectLogoIndex | null;
  copyStatus: CopyStatus | null;
  onCopyBrief: (item: FeedItem) => void;
  onOpenRadar: (card: Card) => void;
  onDismiss: () => void;
  trackerEntry?: TrackerEntry;
  onTrackToggle?: () => void;
  onStatusChange?: (status: TrackerStatus) => void;
}

function SourceEvidenceForDrop({ item, live }: { item: FeedItem; live: boolean }) {
  const state = useDropSourceDetails(item, live ? undefined : '');
  return <DropsSourceEvidence state={state} />;
}

function DropsDetailBody({
  item,
  sourceDetailsLive,
  recapContext,
  radarIndex,
  profile,
  logoIndex,
  copyStatus,
  onCopyBrief,
  onOpenRadar,
  onDismiss,
  trackerEntry,
  onTrackToggle,
  onStatusChange,
}: BodyProps) {
  const [showBrief, setShowBrief] = useState(false);
  const title = formatProjectTitle(item.project);
  const steps = cleanFeedSteps(item.steps, Number.POSITIVE_INFINITY);
  const riskNotes = formatRiskReasons(item);
  const links = prepareFeedLinks(item, { max: item.links.length });
  const chains = dedupeStrings(item.chains);
  const taskTypes = dedupeStrings(item.taskTypes);
  const radarCard = matchRadarCard(item, radarIndex);
  const visual = resolveEntityVisual({
    name: title,
    logo: item.logo,
    ticker: item.ticker,
    domain: item.domain,
    url: links[0]?.url,
    chain: chains[0],
    source: dedupeFeedSources(item.sources)[0]?.platform,
    sectionId: 'drops',
    logoIndex,
    allowReviewedMark: item.risk.level !== 'risk',
  });
  const renderedBrief = showBrief ? buildPageBrief(item, profile) : null;
  const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drop'}-drop`;

  return (
    <div className="dlg-inner">
      <DropsDetailHeader item={item} title={title} visual={visual} riskNotes={riskNotes} onDismiss={onDismiss} />

      <div className="dlg-scroll-body">
        <CopyStatusBanner status={copyStatus} />

        {onTrackToggle && onStatusChange && (
          <div className="dlg-tracker-bar">
            <TrackerStatusControl
              entry={trackerEntry}
              tracked={Boolean(trackerEntry)}
              onToggleTrack={onTrackToggle}
              onChangeStatus={onStatusChange}
              name={title}
            />
          </div>
        )}

        <BriefActions<FeedItem>
          target={item}
          profile={profile}
          slug={slug}
          showBrief={showBrief}
          onToggleBrief={() => setShowBrief(v => !v)}
          onCopyBrief={onCopyBrief}
        />

        {showBrief && renderedBrief && <pre className="brief-preview mono">{renderedBrief}</pre>}

        {item.summary.trim() && (
          <div className="dlg-summary">
            <h3 className="drop-summary-heading">Cluster summary</h3>
            <p className="note">Collected summary, not the original post; it may be incomplete.</p>
            <p className="dlg-description drop-source-text" dir="auto">{item.summary}</p>
          </div>
        )}

        <DropsDetailMeta item={item} title={title} chains={chains} taskTypes={taskTypes} />
        <SourceEvidenceForDrop key={JSON.stringify([sourceDetailsLive, sourceDetailIdentity(item)])} item={item} live={sourceDetailsLive} />
        <DropsDetailSteps steps={steps} />
        <DropsDetailLinks links={links} />
        <RecapContext report={recapContext} itemSources={item.sources} />
        <DropsDetailSafety level={item.risk.level} notes={riskNotes} />
        {radarCard && <DropsDetailRadarLink card={radarCard} onOpen={() => onOpenRadar(radarCard)} />}
      </div>
    </div>
  );
}

/** Right-side drawer with everything known about a single live drop. */
export function DropsDetailDialog({
  item,
  sourceDetailsLive = true,
  recapContext,
  radarIndex = EMPTY_INDEX,
  profile,
  copyStatus,
  trackerStatus = null,
  logoIndex,
  onCopyBrief,
  onOpenRadar,
  onClose,
  trackerEntry,
  onTrackToggle,
  onStatusChange,
}: Props) {
  return (
    <ModalDrawer id="drops-detail" labelledBy="drops-detail-title" open={item !== null} onClose={onClose}>
      {dismiss =>
        item && (
          <DropsDetailBody
            key={item.id}
            item={item}
            sourceDetailsLive={sourceDetailsLive}
            recapContext={recapContext}
            radarIndex={radarIndex}
            profile={profile}
            logoIndex={logoIndex}
            copyStatus={(copyStatus?.target === 'detail' ? copyStatus : null) ?? trackerStatus}
            onCopyBrief={onCopyBrief}
            onOpenRadar={onOpenRadar}
            onDismiss={dismiss}
            trackerEntry={trackerEntry}
            onTrackToggle={onTrackToggle}
            onStatusChange={onStatusChange}
          />
        )
      }
    </ModalDrawer>
  );
}

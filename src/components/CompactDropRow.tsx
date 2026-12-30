import type { Card, FeedItem } from '../../shared/types';
import {
  buildFeedMeta,
  cleanFeedSteps,
  dedupeFeedSources,
  hasFeedSourcePlatform,
  dedupeStrings,
  describeDeadline,
  formatProjectTitle,
  formatRiskReasons,
  matchRadarCard,
  prepareFeedLinks,
  type FeedMetaId,
} from '../lib/feedDisplay';
import { resolveEntityVisual, type ProjectLogoIndex } from '../lib/visualAssets';
import { ChainBadge, EntityAvatar, PlatformBadge } from './EntityVisual';
import { DomainPill } from './DomainPill';
import { RiskBadge } from './RiskBadge';
import { briefPresentation, describeBrief } from '../lib/agentBrief';
import { trackerKeyForDrop } from '../lib/trackerStorage';
import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';
import {
  ChevronRightIcon,
  CopyIcon,
  LockIcon,
  RadarIcon,
  TagIcon,
} from './Icons';
import { TrackerStatusControl } from './TrackerStatusControl';

const META_COLUMN: readonly FeedMetaId[] = ['reward', 'cost'];

function DeadlineChip({ item, value }: { item: FeedItem; value: string | undefined }) {
  if (!value) return <span className="compact-empty">—</span>;
  const { state, countdown } = describeDeadline(item.deadline, Date.now(), item.deadlineAt);
  return (
    <span className="typetip compact-chip" title={`Deadline: ${value}`}>
      {state === 'past' ? `Ended ${countdown}` : (countdown ?? value)}
    </span>
  );
}

interface RowProps {
  item: FeedItem;
  logoIndex?: ProjectLogoIndex;
  radarIndex: ReadonlyMap<string, Card>;
  onDetails: (item: FeedItem) => void;
  onCopyBrief: (item: FeedItem) => void;
  onOpenRadar: (card: Card) => void;
  trackerEntry?: TrackerEntry;
  onTrackToggle?: () => void;
  onStatusChange?: (status: TrackerStatus) => void;
}

const EMPTY_INDEX: ReadonlyMap<string, Card> = new Map();

function CompactDropRow({
  item,
  logoIndex,
  radarIndex,
  onDetails,
  onCopyBrief,
  onOpenRadar,
  trackerEntry,
  onTrackToggle,
  onStatusChange,
}: RowProps) {
  const title = formatProjectTitle(item.project);
  const chains = dedupeStrings(item.chains);
  const sources = dedupeFeedSources(item.sources);
  const links = prepareFeedLinks(item, { max: 3 });
  const meta = new Map(buildFeedMeta(item).map(pill => [pill.id, pill.value]));
  const stepCount = cleanFeedSteps(item.steps).length;
  const isRisk = item.risk.level === 'risk';
  const brief = describeBrief(item);
  const copyLabel = briefPresentation(brief).copy;
  const radarCard = matchRadarCard(item, radarIndex);
  const visual = resolveEntityVisual({
    name: title,
    logo: item.logo,
    ticker: item.ticker,
    domain: item.domain,
    url: links[0]?.url,
    chain: chains[0],
    source: sources[0]?.platform,
    sectionId: 'drops',
    logoIndex,
    allowReviewedMark: item.risk.level !== 'risk',
  });

  return (
    <tr className={isRisk ? 'is-risk' : undefined}>
      <th scope="row">
        <div className="compact-entity">
          <EntityAvatar name={title} resolved={visual} size={26} />
          <div className="compact-entity-text">
            <button type="button" className="compact-name-btn" onClick={() => onDetails(item)}>
              {title}
            </button>
            <span className="compact-sub mono">
              {visual.resolvedTicker ?? 'Pre-token'}
              {item.domain ? ` · ${item.domain}` : ''}
            </span>
            {hasFeedSourcePlatform(item.sources, 'x') && (
              <PlatformBadge source="x" label="X source" size={11} className="compact-x-source" />
            )}
          </div>
        </div>
      </th>

      {META_COLUMN.map(id => (
        <td key={id} className="td-num compact-meta mono">
          {meta.get(id) ?? '—'}
        </td>
      ))}

      <td className="compact-deadline">
        <DeadlineChip item={item} value={meta.get('deadline')} />
      </td>

      <td className="td-chain">
        {chains.length > 0 ? (
          <div className="market-chain-list">
            {chains.slice(0, 2).map(chain => (
              <ChainBadge key={chain} chain={chain} size={13} />
            ))}
            {chains.length > 2 && <span className="market-chain-overflow mono">+{chains.length - 2}</span>}
          </div>
        ) : (
          <span className="compact-empty">—</span>
        )}
      </td>

      <td className="compact-trust">
        <DomainPill verified={item.verifiedDomain} domain={item.domain} />
        <RiskBadge level={item.risk.level} notes={formatRiskReasons(item)} />
      </td>

      <td className="compact-steps">
        {stepCount > 0 ? (
          <span className="compact-chip-inline">
            <TagIcon size={11} />
            <span className="mono">{stepCount} steps</span>
          </span>
        ) : (
          <span className="compact-empty">—</span>
        )}
      </td>

      <td className="td-num mono compact-score">{item.curated ? 'Reviewed' : item.score.toFixed(2)}</td>

      <td className="compact-actions">
        {radarCard && (
          <button
            type="button"
            className="iconbtn"
            title="Open the matched Curated Radar project"
            aria-label={`Open ${title} on Curated Radar`}
            onClick={() => onOpenRadar(radarCard)}
          >
            <RadarIcon size={14} />
          </button>
        )}
        {onTrackToggle && onStatusChange && (
          <TrackerStatusControl
            entry={trackerEntry}
            tracked={Boolean(trackerEntry)}
            onToggleTrack={onTrackToggle}
            onChangeStatus={onStatusChange}
            name={title}
          />
        )}
        {isRisk ? (
          <span className="iconbtn is-blocked" title="Brief blocked: high risk" role="img" aria-label="Brief blocked: high risk">
            <LockIcon size={14} />
          </span>
        ) : (
          <button
            type="button"
            className="iconbtn"
            title={`${copyLabel} (${brief.label})`}
            aria-label={`${copyLabel} for ${title} (${brief.label})`}
            onClick={() => onCopyBrief(item)}
          >
            <CopyIcon size={14} />
          </button>
        )}
        <button
          type="button"
          className="iconbtn"
          title="Open details"
          aria-label={`Details for ${title}`}
          onClick={() => onDetails(item)}
        >
          <ChevronRightIcon size={14} />
        </button>
      </td>
    </tr>
  );
}

interface TableProps {
  items: readonly FeedItem[];
  logoIndex?: ProjectLogoIndex;
  /** Curated cards keyed by id, to resolve each row's Radar cross-link. */
  radarIndex?: ReadonlyMap<string, Card>;
  onDetails: (item: FeedItem) => void;
  onCopyBrief: (item: FeedItem) => void;
  onOpenRadar: (card: Card) => void;
  /** Tracker entries keyed by `trackerKeyForDrop`; absent means untracked. */
  trackerEntries?: Readonly<Record<string, TrackerEntry>>;
  onTrackDrop?: (item: FeedItem) => void;
  onUntrack?: (key: string) => void;
  onSetStatus?: (key: string, status: TrackerStatus) => void;
}

/** Dense one-line-per-drop table used by the Compact view. */
export function CompactDropsTable({
  items,
  logoIndex,
  radarIndex,
  onDetails,
  onCopyBrief,
  onOpenRadar,
  trackerEntries,
  onTrackDrop,
  onUntrack,
  onSetStatus,
}: TableProps) {
  return (
    <div tabIndex={0} role="region" aria-label="Live drops table" className="table-wrap compact-table-wrap">
      <table className="demo compact-table">
        <caption className="sr">
          Live drops, one row per project. Open a row's Details action for its steps, links, and sources.
        </caption>
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col" className="th-num">Reward pool</th>
            <th scope="col" className="th-num">Cost</th>
            <th scope="col">Deadline</th>
            <th scope="col">Chains</th>
            <th scope="col">Trust</th>
            <th scope="col">Steps</th>
            <th scope="col" className="th-num">Score</th>
            <th scope="col">
              <span className="sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => {
            const index = radarIndex ?? EMPTY_INDEX;
            const key = trackerKeyForDrop(item, index);
            return (
              <CompactDropRow
                key={item.id}
                item={item}
                logoIndex={logoIndex}
                radarIndex={index}
                onDetails={onDetails}
                onCopyBrief={onCopyBrief}
                onOpenRadar={onOpenRadar}
                trackerEntry={trackerEntries?.[key]}
                onTrackToggle={
                  trackerEntries && onTrackDrop && onUntrack
                    ? () => {
                        if (trackerEntries[key]) onUntrack(key);
                        else onTrackDrop(item);
                      }
                    : undefined
                }
                onStatusChange={onSetStatus ? status => onSetStatus(key, status) : undefined}
              />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

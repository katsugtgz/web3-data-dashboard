import { ParticipationFacts } from './ParticipationFacts';
import { cardStatusLabel } from '../lib/labels';
import type { Card } from '../../shared/types';
import {
  cardLegacyStorageKey,
  cardStorageKey,
  getCardTaskKeyPairs,
  getCardTasks,
  isCardSaved,
  isTaskKeyDone,
} from '../hooks/useWatchlist';
import { buildCardMeta } from '../lib/feedDisplay';
import { briefPresentation, describeBrief } from '../lib/agentBrief';
import { hostnameLabel, normalizeExternalUrl } from '../lib/format';
import { trackerKeyForCard } from '../lib/trackerStorage';
import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';
import { extractTickerFallback, type ProjectLogoIndex } from '../lib/visualAssets';
import { DomainPill } from './DomainPill';
import { ChevronRightIcon, CopyIcon, LockIcon, StarIcon } from './Icons';
import { Avatar, BadgeChip } from './ProjectCard';
import { TrackerStatusControl } from './TrackerStatusControl';

interface RowProps {
  card: Card;
  saved: boolean;
  doneTasks: Set<string>;
  logoIndex?: ProjectLogoIndex;
  onToggleSaved: (key: string, legacyKey?: string) => void;
  onDetails: (card: Card) => void;
  onCopyBrief: (card: Card) => void;
  trackerEntry?: TrackerEntry;
  onTrackToggle?: () => void;
  onStatusChange?: (status: TrackerStatus) => void;
}

function CompactProjectRow({
  card: c,
  saved,
  doneTasks,
  logoIndex,
  onToggleSaved,
  onDetails,
  onCopyBrief,
  trackerEntry,
  onTrackToggle,
  onStatusChange,
}: RowProps) {
  const chains = c.chains?.length ? c.chains : c.chain ? [c.chain] : [];
  const resolvedTicker = extractTickerFallback(c.n, c.t);
  const isRisk = c.b.includes('risk');
  const brief = describeBrief(c);
  const copyLabel = briefPresentation(brief).copy;
  const tasks = getCardTasks(c);
  const doneCount = getCardTaskKeyPairs(c, tasks).filter(pair => isTaskKeyDone(doneTasks, pair)).length;
  const meta = new Map(buildCardMeta(c).map(pill => [pill.id, pill.value]));
  const projectHost = normalizeExternalUrl(c.url);
  const cell = (id: 'tvl' | 'apy' | 'deadline' | 'reward') => meta.get(id) ?? '—';
  // The tracker control owns the star once it is wired; the legacy Save button is the fallback.
  const trackerWired = Boolean(onTrackToggle && onStatusChange);

  return (
    <tr className={isRisk ? 'is-risk' : undefined}>
      <th scope="row">
        <div className="compact-entity">
          <Avatar name={c.n} allowReviewedMark={!isRisk} src={c.img} ticker={resolvedTicker} url={c.url} chain={chains[0]} source={c.source} logoIndex={logoIndex} size={26} />
          <div className="compact-entity-text">
            <button type="button" className="compact-name-btn" onClick={() => onDetails(c)}>
              <span className="sr">Rank {c.r}: </span>
              {c.n}
            </button>
            <span className="compact-sub mono">
              {resolvedTicker ?? (cardStatusLabel(c))}
              {doneCount > 0 ? ` · ${doneCount}/${tasks.length} done` : ''}
            </span>
          </div>
        </div>
      </th>
      <td>
        <span className={`gradetip tier-pill ${c.g}`} title={`Tier ${c.g}`}>
          {c.g}
        </span>
      </td>
      <td className="td-num mono">{cell('tvl')}</td>
      <td className="td-num mono">{cell('apy')}</td>
      <td className="mono">{cell('deadline')}</td>
      <td className="td-num mono">{cell('reward')}</td>
      <td className="td-num mono">{c.f}</td>
      <td className="td-num mono">{c.tk}</td>
      <td className="compact-trust">
        <DomainPill verified={c.verifiedDomain} domain={projectHost ? hostnameLabel(projectHost) : null} />
        {isRisk && <BadgeChip k="risk" riskLabel={c.riskLabel} />}
      </td>
      <td className="td-num mono">{c.sc}</td>
      <td className="compact-actions">
        <ParticipationFacts card={c} />
        {!trackerWired && (
          <button
            type="button"
            className="iconbtn starbtn"
            aria-pressed={saved}
            aria-label={`Save ${c.n} to watchlist`}
            title={saved ? 'Remove from watchlist' : 'Save to watchlist'}
            onClick={() => onToggleSaved(cardStorageKey(c), cardLegacyStorageKey(c))}
          >
            <StarIcon size={14} fill={saved ? 'currentColor' : 'none'} />
          </button>
        )}
        {trackerWired && (
          <TrackerStatusControl
            entry={trackerEntry}
            tracked={Boolean(trackerEntry)}
            onToggleTrack={onTrackToggle!}
            onChangeStatus={onStatusChange!}
            name={c.n}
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
            aria-label={`${copyLabel} for ${c.n} (${brief.label})`}
            onClick={() => onCopyBrief(c)}
          >
            <CopyIcon size={14} />
          </button>
        )}
        <button type="button" className="iconbtn" title="Open details" aria-label={`Details for ${c.n}`} onClick={() => onDetails(c)}>
          <ChevronRightIcon size={14} />
        </button>
      </td>
    </tr>
  );
}

interface TableProps {
  cards: readonly Card[];
  saved: Set<string>;
  doneTasks: Set<string>;
  logoIndex?: ProjectLogoIndex;
  onToggleSaved: (key: string, legacyKey?: string) => void;
  onDetails: (card: Card) => void;
  onCopyBrief: (card: Card) => void;
  /** Tracker entries keyed by `airdrop:<storageKey>`; absent means untracked. */
  trackerEntries?: Readonly<Record<string, TrackerEntry>>;
  onTrackCard?: (card: Card) => void;
  onUntrack?: (key: string) => void;
  onSetStatus?: (key: string, status: TrackerStatus) => void;
}

const NUMERIC_COLS = new Set(['TVL', 'APY', 'Reward pool', 'Funding', 'Tasks', 'Score']);
/** Must stay in the same order as the cells of CompactProjectRow. */
const COLUMNS = ['Project', 'Tier', 'TVL', 'APY', 'Deadline', 'Reward pool', 'Funding', 'Tasks', 'Trust', 'Score', 'Actions'] as const;
const ICON_ONLY_COLS = new Set(['Tier', 'Actions']);

/** Dense one-line-per-project table used by the Compact view on the Airdrops tab. */
export function CompactProjectsTable({
  cards,
  saved,
  doneTasks,
  logoIndex,
  onToggleSaved,
  onDetails,
  onCopyBrief,
  trackerEntries,
  onTrackCard,
  onUntrack,
  onSetStatus,
}: TableProps) {
  return (
    <div tabIndex={0} role="region" aria-label="Airdrop projects table" className="table-wrap compact-table-wrap">
      <table className="demo compact-table compact-projects">
        <caption className="sr">Curated projects, one row each. Open a row's Details action for all tasks.</caption>
        <thead>
          <tr>
            {COLUMNS.map(label => (
              <th key={label} scope="col" className={NUMERIC_COLS.has(label) ? 'th-num' : undefined}>
                {ICON_ONLY_COLS.has(label) ? <span className="sr">{label}</span> : label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cards.map(card => {
            const key = trackerKeyForCard(card);
            return (
              <CompactProjectRow
                key={cardStorageKey(card)}
                card={card}
                saved={isCardSaved(saved, card)}
                doneTasks={doneTasks}
                logoIndex={logoIndex}
                onToggleSaved={onToggleSaved}
                onDetails={onDetails}
                onCopyBrief={onCopyBrief}
                trackerEntry={trackerEntries?.[key]}
                onTrackToggle={
                  trackerEntries && onTrackCard && onUntrack
                    ? () => {
                        if (trackerEntries[key]) onUntrack(key);
                        else onTrackCard(card);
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

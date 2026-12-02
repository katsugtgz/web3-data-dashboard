import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';
import { TRACKER_STATUSES, TRACKER_STATUS_LABEL } from '../lib/trackerTypes';
import { StarIcon } from './Icons';

interface Props {
  entry: TrackerEntry | undefined;
  /** False when the item is not tracked yet; the star starts tracking. */
  tracked: boolean;
  onToggleTrack: () => void;
  onChangeStatus: (status: TrackerStatus) => void;
  /** Names the entity in accessible labels. */
  name: string;
}

/**
 * Track star plus color-coded status select, shared by cards, compact rows, and
 * detail dialogs. Untracked items show only the star. The label stays constant;
 * `aria-pressed` carries the tracked state.
 */
export function TrackerStatusControl({ entry, tracked, onToggleTrack, onChangeStatus, name }: Props) {
  const status = entry?.status ?? 'pending';
  return (
    <span className="tracker-control">
      <button
        type="button"
        className={`iconbtn starbtn${tracked ? ' is-tracked' : ''}`}
        aria-pressed={tracked}
        aria-label={`Track ${name}`}
        title={tracked ? 'Stop tracking' : 'Track in Tracker'}
        onClick={onToggleTrack}
      >
        <StarIcon size={14} fill={tracked ? 'currentColor' : 'none'} />
      </button>
      {tracked && (
        <select
          className={`tracker-status-select status-${status}`}
          value={status}
          aria-label={`Status for ${name}`}
          title={TRACKER_STATUS_LABEL[status]}
          onChange={event => onChangeStatus(event.target.value as TrackerStatus)}
        >
          {TRACKER_STATUSES.map(value => (
            <option key={value} value={value}>
              {TRACKER_STATUS_LABEL[value]}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

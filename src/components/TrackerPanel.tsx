import { useMemo, useRef, useState, type RefObject } from 'react';
import type { TrackedSnapshot, TrackerEntry, TrackerPriority, TrackerStatus } from '../lib/trackerTypes';
import { TRACKER_PRIORITIES, TRACKER_PRIORITY_LABEL, TRACKER_STATUSES, TRACKER_STATUS_LABEL } from '../lib/trackerTypes';
import { entryProgress } from '../lib/trackerStorage';
import { formatRelativeTime } from '../lib/format';
import { buildTrackerViewRows, useTrackerFilters, type TrackerViewRow } from '../hooks/useTrackerFilters';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

export interface TrackerPanelProps {
  entries: readonly TrackerEntry[];
  searchRef: RefObject<HTMLInputElement | null>;
  onSetStatus: (key: string, status: TrackerStatus) => void;
  /** Clears a manual status so the checklist drives it again. */
  onResetStatus: (key: string) => void;
  onSetPriority: (key: string, priority: TrackerPriority) => void;
  onSetWalletTag: (key: string, tag: string) => void;
  onSetNotes: (key: string, notes: string) => void;
  onToggleTask: (key: string, taskKey: string, snapshot: TrackedSnapshot) => void;
  onAddCustomTask: (key: string, title: string) => void;
  onToggleCustomTask: (key: string, id: string) => void;
  onRemoveCustomTask: (key: string, id: string) => void;
  onRemoveEntry: (key: string) => void;
  onOpenExport: (scope: 'tracked' | 'filtered' | 'all') => void;
  onBackup: () => void;
  onRestore: () => void;
  onGoAirdrops: () => void;
  onGoDrops: () => void;
}

/** Closed catalog tasks cannot be ticked, so they stay out of the progress totals. */
function progressFor(entry: TrackerEntry) {
  const open = (entry.snapshot.tasks ?? []).filter(task => !task.closed);
  return entryProgress({ ...entry, snapshot: { ...entry.snapshot, tasks: open } }, new Set(), open.length);
}

/** Status dropdown. A manual pick adds an Auto option that hands status back to the checklist. */
function StatusSelect({ entry, name, onChange, onReset }: { entry: TrackerEntry; name: string; onChange: (status: TrackerStatus) => void; onReset: () => void }) {
  return (
    <select
      className={`tracker-status-select status-${entry.status}`}
      value={entry.status}
      aria-label={`Status for ${name}`}
      onChange={event => {
        if (event.target.value === 'auto') onReset();
        else onChange(event.target.value as TrackerStatus);
      }}
    >
      {entry.statusManual && <option value="auto">Auto</option>}
      {TRACKER_STATUSES.map(value => (
        <option key={value} value={value}>
          {TRACKER_STATUS_LABEL[value]}
        </option>
      ))}
    </select>
  );
}

function PrioritySelect({ entry, name, onChange }: { entry: TrackerEntry; name: string; onChange: (priority: TrackerPriority) => void }) {
  return (
    <select
      className="tracker-priority-select"
      value={entry.priority}
      aria-label={`Priority for ${name}`}
      onChange={event => onChange(event.target.value as TrackerPriority)}
    >
      <option value="">—</option>
      {TRACKER_PRIORITIES.map(value => (
        <option key={value} value={value}>
          {TRACKER_PRIORITY_LABEL[value]}
        </option>
      ))}
    </select>
  );
}

function InlineText({
  value,
  label,
  placeholder,
  onCommit,
  maxLength,
}: {
  value: string;
  label: string;
  placeholder: string;
  onCommit: (next: string) => void;
  maxLength: number;
}) {
  const [draft, setDraft] = useState(value);
  const [focus, setFocus] = useState(false);
  // Set by Escape: blur() fires onBlur before React re-renders, so onBlur would commit the draft.
  const reverted = useRef(false);
  const shown = focus ? draft : value;
  return (
    <input
      type="text"
      className="tracker-inline-input"
      value={shown}
      placeholder={placeholder}
      aria-label={label}
      maxLength={maxLength}
      onFocus={() => {
        setDraft(value);
        setFocus(true);
      }}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => {
        setFocus(false);
        if (reverted.current) {
          reverted.current = false;
          return;
        }
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          reverted.current = true;
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Checklist({ row, props }: { row: TrackerViewRow; props: TrackerPanelProps }) {
  const { entry } = row;
  const [draft, setDraft] = useState('');
  const catalog = entry.snapshot.tasks ?? [];
  const doneKeys = new Set(entry.doneTaskKeys);

  const submit = () => {
    const title = draft.trim();
    if (!title) return;
    props.onAddCustomTask(entry.key, title);
    setDraft('');
  };

  return (
    <div className="tracker-checklist">
      {catalog.length > 0 && (
        <ul className="task-list">
          {catalog.map(task => (
            <li key={task.key} className={`task-item${task.closed ? ' is-closed' : ''}${doneKeys.has(task.key) ? ' is-done' : ''}`}>
              <label className="task-check">
                <input
                  type="checkbox"
                  checked={doneKeys.has(task.key)}
                  disabled={task.closed}
                  onChange={() => props.onToggleTask(entry.key, task.key, entry.snapshot)}
                />
                <span className="task-meta">
                  <span className="task-title">{task.title}</span>
                  <span className="task-sub">
                    {task.type && <span className="typetip">{task.type}</span>}
                    {task.closed && <span className="task-status closed">Closed</span>}
                  </span>
                </span>
              </label>
              {task.url && (
                <a className="task-link" href={task.url} target="_blank" rel="noopener noreferrer">
                  <span>View</span>
                  <ExternalLinkIcon size={12} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      {entry.customTasks.length > 0 && (
        <ul className="task-list tracker-custom-tasks">
          {entry.customTasks.map(task => (
            <li key={task.id} className={`task-item${task.done ? ' is-done' : ''}`}>
              <label className="task-check">
                <input type="checkbox" checked={task.done} onChange={() => props.onToggleCustomTask(entry.key, task.id)} />
                <span className="task-meta">
                  <span className="task-title">{task.title}</span>
                  <span className="task-sub">
                    <span className="typetip">Custom</span>
                  </span>
                </span>
              </label>
              <button
                type="button"
                className="iconbtn tracker-task-remove"
                aria-label={`Remove custom task ${task.title}`}
                title="Remove custom task"
                onClick={() => props.onRemoveCustomTask(entry.key, task.id)}
              >
                <TrashIcon size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="tracker-add-task">
        <input
          type="text"
          value={draft}
          placeholder="Add custom task"
          aria-label={`Add a custom task for ${entry.snapshot.name}`}
          maxLength={200}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') submit();
          }}
        />
        <button type="button" className="chip" onClick={submit} disabled={!draft.trim()}>
          <PlusIcon size={13} />
          <span>Add</span>
        </button>
      </div>
    </div>
  );
}

function TrackerRow({ row, props, expanded, onToggleExpanded }: { row: TrackerViewRow; props: TrackerPanelProps; expanded: boolean; onToggleExpanded: () => void }) {
  const { entry, progress } = row;
  const archived = entry.snapshot.capturedAt === 0;
  return (
    <>
      <tr className={`tracker-row${entry.status === 'skipped' ? ' is-skipped' : ''}`}>
        <td className="tracker-expand-cell">
          <button
            type="button"
            className="iconbtn tracker-expand-btn"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} checklist for ${entry.snapshot.name}`}
            onClick={onToggleExpanded}
          >
            {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          </button>
        </td>
        <th scope="row">
          <div className="tracker-project">
            <span className="tracker-project-name">
              {entry.snapshot.url ? (
                <a href={entry.snapshot.url} target="_blank" rel="noopener noreferrer">
                  {entry.snapshot.name}
                </a>
              ) : (
                entry.snapshot.name
              )}
            </span>
            <span className="tracker-project-sub mono">
              {entry.snapshot.ticker ?? (entry.kind === 'airdrop' ? 'Airdrop' : 'Drop')}
              {entry.snapshot.chains.length > 0 ? ` · ${entry.snapshot.chains.slice(0, 2).join(', ')}` : ''}
              {entry.snapshot.riskLevel === 'risk' && <span className="badge badge-risk">RISK</span>}
              {archived && <span className="typetip">Archived</span>}
            </span>
          </div>
        </th>
        <td>
          <StatusSelect
            entry={entry}
            name={entry.snapshot.name}
            onChange={status => props.onSetStatus(entry.key, status)}
            onReset={() => props.onResetStatus(entry.key)}
          />
        </td>
        <td>
          <PrioritySelect entry={entry} name={entry.snapshot.name} onChange={priority => props.onSetPriority(entry.key, priority)} />
        </td>
        <td className="tracker-progress-cell">
          <button type="button" className="tracker-progress-btn" onClick={onToggleExpanded} aria-label={`Show checklist for ${entry.snapshot.name}`}>
            <span className="tracker-progress-bar" aria-hidden="true">
              <span className="tracker-progress-fill" style={{ width: `${progress.percent}%` }} />
            </span>
            <span className="mono tracker-progress-text">
              {progress.done}/{progress.total}
            </span>
          </button>
        </td>
        <td className="td-num mono">{entry.snapshot.tier ?? '—'}</td>
        <td>
          <InlineText
            value={entry.walletTag}
            label={`Wallet tag for ${entry.snapshot.name}`}
            placeholder="Wallet"
            maxLength={40}
            onCommit={next => props.onSetWalletTag(entry.key, next)}
          />
        </td>
        <td>
          <InlineText
            value={entry.notes}
            label={`Notes for ${entry.snapshot.name}`}
            placeholder="Notes"
            maxLength={1000}
            onCommit={next => props.onSetNotes(entry.key, next)}
          />
        </td>
        <td className="mono tracker-updated">{formatRelativeTime(entry.updatedAt)}</td>
        <td className="tracker-actions">
          {entry.snapshot.url && (
            <a className="iconbtn" href={entry.snapshot.url} target="_blank" rel="noopener noreferrer" title="Open project" aria-label={`Open ${entry.snapshot.name}`}>
              <ExternalLinkIcon size={14} />
            </a>
          )}
          <button
            type="button"
            className="iconbtn"
            title="Stop tracking"
            aria-label={`Stop tracking ${entry.snapshot.name}`}
            onClick={() => props.onRemoveEntry(entry.key)}
          >
            <TrashIcon size={14} />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="tracker-detail-row">
          <td colSpan={10}>
            <Checklist row={row} props={props} />
          </td>
        </tr>
      )}
    </>
  );
}

function KpiCard({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`kpi-card tracker-kpi ${tone}${active ? ' is-active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="kpi-label">{label}</span>
      <strong className="kpi-val mono">{value}</strong>
    </button>
  );
}

/** Dedicated Tracker tab: KPI strip, filters, and the inline spreadsheet. */
export function TrackerPanel(props: TrackerPanelProps) {
  const rows = useMemo(() => buildTrackerViewRows(props.entries, progressFor), [props.entries]);
  const filters = useTrackerFilters(rows);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [showTelemetry, setShowTelemetry] = useState(false);

  const isEmpty = rows.length === 0;

  return (
    <section role="tabpanel" id="panel-tracker" aria-labelledby="tab-tracker">
      <div className="kpi-strip kpi-strip-5 tracker-kpi-strip" role="group" aria-label="Tracker overview">
        <KpiCard label="Tracked" value={filters.counts.total} tone="tone-total" active={filters.status === 'all'} onClick={() => filters.setStatus('all')} />
        <KpiCard label="Pending" value={filters.counts.pending} tone="tone-pending" active={filters.status === 'pending'} onClick={() => filters.setStatus(filters.status === 'pending' ? 'all' : 'pending')} />
        <KpiCard label="Ongoing" value={filters.counts.ongoing} tone="tone-ongoing" active={filters.status === 'ongoing'} onClick={() => filters.setStatus(filters.status === 'ongoing' ? 'all' : 'ongoing')} />
        <KpiCard label="Done" value={filters.counts.done} tone="tone-done" active={filters.status === 'done'} onClick={() => filters.setStatus(filters.status === 'done' ? 'all' : 'done')} />
        <KpiCard label="Claimed" value={filters.counts.claimed} tone="tone-claimed" active={filters.status === 'claimed'} onClick={() => filters.setStatus(filters.status === 'claimed' ? 'all' : 'claimed')} />
      </div>

      <div className="section-head">
        <div>
          <h2 className="section">Tracker</h2>
          <p className="note">
            Personal checklist saved in this browser. Status changes and task ticks stay local; exports never leave your machine.
          </p>
        </div>
      </div>

      <div className="tracker-toolbar">
        <label className="tracker-search">
          <SearchIcon size={14} />
          <input
            ref={props.searchRef}
            type="search"
            value={filters.query}
            placeholder="Search projects, chains, wallets, notes"
            aria-label="Search tracked projects"
            onChange={event => filters.setQuery(event.target.value)}
          />
        </label>

        <select className="tracker-filter" value={filters.source} aria-label="Filter by source" onChange={event => filters.setSource(event.target.value as typeof filters.source)}>
          <option value="all">All sources</option>
          <option value="airdrop">Airdrops</option>
          <option value="drop">Drops</option>
        </select>

        <select className="tracker-filter" value={filters.priority} aria-label="Filter by priority" onChange={event => filters.setPriority(event.target.value as typeof filters.priority)}>
          <option value="all">All priorities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="unset">Unset</option>
        </select>

        {filters.walletTags.length > 0 && (
          <select className="tracker-filter" value={filters.wallet} aria-label="Filter by wallet tag" onChange={event => filters.setWallet(event.target.value)}>
            <option value="">All wallets</option>
            {filters.walletTags.map(tag => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        )}

        <select className="tracker-filter" value={filters.sort} aria-label="Sort tracked projects" onChange={event => filters.setSort(event.target.value as typeof filters.sort)}>
          <option value="updated">Recently updated</option>
          <option value="status">Status</option>
          <option value="priority">Priority</option>
          <option value="progress">Progress</option>
          <option value="score">Score</option>
          <option value="name">Name</option>
        </select>

        <div className="tracker-toolbar-actions">
          <button type="button" className="btn btn-sm" onClick={() => props.onOpenExport('tracked')}>
            <DownloadIcon size={14} />
            <span>Export</span>
          </button>
          <button type="button" className="chip" onClick={props.onBackup}>
            <DownloadIcon size={13} />
            <span>Backup</span>
          </button>
          <button type="button" className="chip" onClick={props.onRestore}>
            <UploadIcon size={13} />
            <span>Restore</span>
          </button>
          <button
            type="button"
            className="link-btn"
            aria-expanded={showTelemetry}
            onClick={() => setShowTelemetry(v => !v)}
          >
            <span>{showTelemetry ? 'Hide' : 'Show'} all fields</span>
          </button>
        </div>
      </div>

      <div className="results-bar">
        <p className="note" role="status">
          Showing <strong className="mono">{filters.visible.length}</strong>
          {filters.visible.length < rows.length ? ` of ${rows.length} tracked` : ' tracked'} · {filters.counts.skipped} skipped
        </p>
        {filters.hasAnyFilter && (
          <button type="button" className="link-btn" onClick={filters.resetFilters}>
            Reset filters
          </button>
        )}
      </div>

      {isEmpty ? (
        <div className="empty tracker-empty" role="status">
          <p>No tracked projects yet. Star any project on Airdrops or Drops to start a local checklist.</p>
          <div className="tracker-empty-actions">
            <button type="button" className="btn btn-sm" onClick={props.onGoAirdrops}>
              Browse Airdrops
            </button>
            <button type="button" className="btn btn-sm btn-subtle" onClick={props.onGoDrops}>
              Browse Drops
            </button>
            <button type="button" className="chip" onClick={props.onRestore}>
              <UploadIcon size={13} />
              <span>Restore backup</span>
            </button>
          </div>
        </div>
      ) : filters.visible.length === 0 ? (
        <div className="empty" role="status">
          <p>No tracked projects match your filters.</p>
          <button type="button" className="btn empty-action" onClick={filters.resetFilters}>
            Reset filters
          </button>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label="Tracked projects table" className="table-wrap tracker-table-wrap">
          <table className={`tracker-table${showTelemetry ? '' : ' hide-telemetry'}`}>
            <caption className="sr">Tracked projects, one row each. Expand a row to see its checklist.</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr">Expand</span>
                </th>
                <th scope="col">Project</th>
                <th scope="col">Status</th>
                <th scope="col">Priority</th>
                <th scope="col" className="th-progress">
                  Progress
                </th>
                <th scope="col" className="th-num">
                  Tier
                </th>
                <th scope="col">Wallet</th>
                <th scope="col">Notes</th>
                <th scope="col" className="th-updated">
                  Updated
                </th>
                <th scope="col">
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filters.visible.map(row => (
                <TrackerRow
                  key={row.entry.key}
                  row={row}
                  props={props}
                  expanded={expandedKey === row.entry.key}
                  onToggleExpanded={() => setExpandedKey(prev => (prev === row.entry.key ? null : row.entry.key))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="note tracker-foot-note">
        <ClockIcon size={12} />
        <span>Everything is stored offline in this browser. Use Backup to keep a copy.</span>
      </p>
    </section>
  );
}

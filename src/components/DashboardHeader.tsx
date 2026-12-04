import { useEffect, useRef } from 'react';
import { describeStatus } from '../lib/feedStatus';
import type { NavGroup } from '../hooks/useDashboardTabs';
import { formatRelativeTime } from '../lib/format';
import { BotIcon, MoonIcon, RefreshCwIcon, ShieldCheckIcon, SunIcon } from './Icons';

interface Props {
  activeTabLabel: string;
  activeSectionGroup: NavGroup;
  cardCount: number;
  fetchedAt: number | null;
  loading: boolean;
  failed: boolean;
  isLiveApi: boolean;
  isStale?: boolean;
  isMarketTab?: boolean;
  /** The tab shows local state (Tracker): the pill gives the count, not a feed status. */
  localOnly?: boolean;
  resolvedTheme: 'light' | 'dark';
  onRefresh: () => void;
  onOpenContribution: () => void;
  onOpenProfile: () => void;
  onToggleTheme: () => void;
}

type FeedPillProps = Pick<Props, 'cardCount' | 'fetchedAt' | 'failed' | 'isLiveApi' | 'loading'> & { isStale: boolean };

function compactStatus({ fetchedAt, failed, isLiveApi, isStale }: FeedPillProps, label: string) {
  if (!fetchedAt) return label;
  const origin = isLiveApi ? 'Live' : 'Fallback';
  return failed || isStale ? `${origin} stale` : origin;
}

function feedPillView(props: FeedPillProps) {
  const { cardCount, fetchedAt, failed, isLiveApi, isStale, loading } = props;
  const label = !fetchedAt && loading && !failed ? 'Syncing…' : describeStatus(fetchedAt, isLiveApi, isStale, failed);
  const age = fetchedAt ? formatRelativeTime(fetchedAt) : null;
  const title = age ? `${label} · ${cardCount} items · updated ${age}` : label;
  const warn = failed || isStale || (!fetchedAt && !loading);
  return { age, title, warn, live: isLiveApi && age && !warn, compact: compactStatus(props, label) };
}

function FeedStatusPill(props: FeedPillProps) {
  const { age, title, warn, live, compact } = feedPillView(props);
  return (
    <div className={`feed-pill${live ? ' is-live' : ''}${warn ? ' is-warn' : ''}`}
      role="status" aria-live="polite" aria-label={title} title={title}>
      <span className="status-dot" aria-hidden="true" />
      <span aria-hidden="true">
        <span className="feed-pill-verbose">{title}</span>
        <span className="feed-pill-mobile-status">{compact}</span>
        {age && <span className="feed-pill-mobile-age mono"> · {age}</span>}
      </span>
    </div>
  );
}

function ThemeButton({ resolvedTheme, onToggleTheme }: Pick<Props, 'resolvedTheme' | 'onToggleTheme'>) {
  const dark = resolvedTheme === 'dark';
  const title = dark ? 'Switch to light theme' : 'Switch to dark theme';
  const Icon = dark ? SunIcon : MoonIcon;
  return (
    <button type="button" className="ctrl-btn" onClick={onToggleTheme} aria-label={title} title={title}>
      <Icon size={15} />
      <span className="ctrl-label">{dark ? 'Light' : 'Dark'}</span>
    </button>
  );
}

export function DashboardHeader({
  activeTabLabel,
  activeSectionGroup,
  cardCount,
  fetchedAt,
  loading,
  failed,
  isLiveApi,
  isStale = false,
  localOnly = false,
  resolvedTheme,
  onRefresh,
  onOpenContribution,
  onOpenProfile,
  onToggleTheme,
}: Props) {
  const isMeta = activeSectionGroup === 'META';
  const headerRef = useRef<HTMLElement>(null);

  // Publish the topbar's rendered height so the sticky mobile tab strip sits directly beneath it.
  useEffect(() => {
    const header = headerRef.current;
    const shell = header?.closest<HTMLElement>('.app-shell');
    if (!header || !shell || typeof ResizeObserver === 'undefined') return;
    let lastHeight = 0;
    const observer = new ResizeObserver(entries => {
      const entry = entries[0];
      if (!entry) return;
      const height = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
      if (height > 0 && height !== lastHeight) {
        lastHeight = height;
        shell.style.setProperty('--topbar-offset', `${height}px`);
      }
    });
    observer.observe(header);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--topbar-offset');
    };
  }, []);

  return (
    <header className="top" ref={headerRef}>
      <h1 className="sr">Web3 Radar · {activeTabLabel}</h1>
      <div className="top-inner">
        <div className="top-left">
          <div className="top-mobile-brand">
            <img
              className="logo"
              src={`${import.meta.env.BASE_URL}icon.svg`}
              alt=""
              width={26}
              height={26}
              decoding="async"
            />
            <span className="mobile-brand-title">Web3 Radar</span>
          </div>

          <div className="top-context" aria-hidden="true">
            <span className="top-group-pill">{activeSectionGroup}</span>
            <span className="top-section-title">{activeTabLabel}</span>
          </div>
        </div>

        <div className="top-controls">
          {isMeta ? (
            <div className="feed-pill">Curated</div>
          ) : localOnly ? (
            <div className="feed-pill" role="status">
              {cardCount} tracked
            </div>
          ) : (
            <FeedStatusPill
              cardCount={cardCount}
              fetchedAt={fetchedAt}
              failed={failed}
              isLiveApi={isLiveApi}
              isStale={isStale}
              loading={loading}
            />
          )}

          <div className="top-actions">
            {!isMeta && (
              <button
                type="button"
                className="ctrl-btn"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Refresh feeds"
                title="Refresh feeds"
              >
                <RefreshCwIcon size={15} className={loading ? 'spin' : undefined} />
                <span className="ctrl-label">Refresh</span>
              </button>
            )}

            <button
              type="button"
              className="ctrl-btn"
              onClick={onOpenProfile}
              aria-label="Configure agent profile"
              title="Configure agent environment profile"
            >
              <BotIcon size={15} />
              <span className="ctrl-label">Agent profile</span>
            </button>

            {/* Short visible label avoids crowding the status pill at 721-1120px; aria-label gives the full spec name. */}
            <button
              type="button"
              className="ctrl-btn"
              onClick={onOpenContribution}
              aria-label="Validate contribution"
              title="Validate task run JSON contribution"
            >
              <ShieldCheckIcon size={15} />
              <span className="ctrl-label">Validate</span>
            </button>

            <ThemeButton resolvedTheme={resolvedTheme} onToggleTheme={onToggleTheme} />
          </div>
        </div>
      </div>
    </header>
  );
}

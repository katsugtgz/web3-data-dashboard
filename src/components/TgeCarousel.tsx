import { useMemo, useRef, useState } from 'react';
import type { Tge } from '../../shared/types';
import { describeTgeDate } from '../lib/feedDisplay';
import { isReportedTgeDateConflict, normalizeExternalUrl } from '../lib/format';
import { formatTgeStatus } from '../lib/labels';
import { extractTickerFallback, type ProjectLogoIndex } from '../lib/visualAssets';
import { CryptoTickerPill, EntityAvatar, PlatformBadge } from './EntityVisual';
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DollarSignIcon,
  ExternalLinkIcon,
} from './Icons';

type TgeFilter = 'all' | 'claimable' | 'verify' | 'other';

export function TgeCarousel({ items, logoIndex }: { items: Tge[]; logoIndex?: ProjectLogoIndex }) {
  const [filter, setFilter] = useState<TgeFilter>('all');
  const railRef = useRef<HTMLDivElement>(null);

  // The dashboard already re-renders each minute; include its current clock
  // observation so an unchanged items reference cannot freeze TGE date labels.
  const now = Date.now();
  const normalized = useMemo(() => {
    const seen = new Map<string, number>();
    return items.map(it => {
      const st = formatTgeStatus(it.s);
      const dateConflict = isReportedTgeDateConflict(it.s, it.d, now);
      // Split inline "$TICKER" from snapshot names like "predict.fun $PREDICT"
      let name = it.n;
      let explicitTicker = it.t;
      const inlineMatch = name.match(/^(.*?)\s+\$([A-Za-z0-9._-]+)$/);
      if (inlineMatch) {
        name = inlineMatch[1].trim();
        if (!explicitTicker) {
          explicitTicker = inlineMatch[2];
        }
      }
      const ticker = extractTickerFallback(it.n, explicitTicker) ?? '';
      const baseKey = `${name}-${ticker}-${it.d}-${it.source ?? ''}`;
      const occ = seen.get(baseKey) ?? 0;
      seen.set(baseKey, occ + 1);
      return {
        ...it,
        name,
        ticker,
        safeUrl: normalizeExternalUrl(it.url),
        itemKey: `${baseKey}-${occ}`,
        statusLabel: dateConflict ? `${st.label} · date conflict` : st.label,
        statusKind: st.kind,
        claimable: st.claimable,
        date: dateConflict
          ? { dateLabel: it.d, state: 'unknown' as const, countdown: null, sortKey: Number.MAX_SAFE_INTEGER }
          : describeTgeDate(it.d, now),
      };
    });
  }, [items, now]);

  const claimableCount = useMemo(() => normalized.filter(i => i.statusKind === 'claimable').length, [normalized]);
  const verifyCount = useMemo(() => normalized.filter(i => i.statusKind === 'verify').length, [normalized]);
  const otherCount = normalized.length - claimableCount - verifyCount;
  const activeFilter: TgeFilter = filter === 'other' && otherCount === 0 ? 'all' : filter;

  const visible = useMemo(() => {
    const matching =
      activeFilter === 'claimable'
        ? normalized.filter(i => i.statusKind === 'claimable')
        : activeFilter === 'verify'
          ? normalized.filter(i => i.statusKind === 'verify')
          : activeFilter === 'other'
            ? normalized.filter(i => i.statusKind === 'other')
            : normalized;
    // Chronological, soonest event first; undated events close the timeline in source order.
    return [...matching].sort((a, b) => a.date.sortKey - b.date.sortKey);
  }, [normalized, activeFilter]);

  if (items.length === 0) return null;

  const scrollBy = (dir: -1 | 1) => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy({ left: dir * Math.max(280, rail.clientWidth * 0.75), behavior: 'smooth' });
  };

  return (
    <div className="tge-section">
      <div className="tge-toolbar">
        <div className="chipline" role="group" aria-label="Filter TGE status">
          <button type="button" className="chip" aria-pressed={activeFilter === 'all'} onClick={() => setFilter('all')}>
            <span>All</span>
            <span className="chip-count mono">{normalized.length}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={activeFilter === 'claimable'}
            onClick={() => setFilter('claimable')}
          >
            <span>Claimable</span>
            <span className="chip-count mono">{claimableCount}</span>
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={activeFilter === 'verify'}
            onClick={() => setFilter('verify')}
          >
            <span>Eligibility check</span>
            <span className="chip-count mono">{verifyCount}</span>
          </button>
          {otherCount > 0 && (
            <button
              type="button"
              className="chip"
              aria-pressed={activeFilter === 'other'}
              onClick={() => setFilter('other')}
            >
              <span>Other</span>
              <span className="chip-count mono">{otherCount}</span>
            </button>
          )}
        </div>
        <div className="tge-nav">
          <button type="button" className="iconbtn" onClick={() => scrollBy(-1)} aria-label="Scroll TGE list left">
            <ChevronLeftIcon size={15} />
          </button>
          <button type="button" className="iconbtn" onClick={() => scrollBy(1)} aria-label="Scroll TGE list right">
            <ChevronRightIcon size={15} />
          </button>
        </div>
      </div>
      {visible.length > 0 ? (
        <div
          className="tge-rail"
          ref={railRef}
          role="region"
          aria-label="Upcoming TGE and claimable airdrops"
          tabIndex={0}
        >
          {visible.map(it => (
            <article key={it.itemKey} className="tge-card">
              <div className={`tge-timeline is-${it.date.state}`}>
                <span className={`tge-node is-${it.date.state}`} aria-hidden="true" />
                <span className="tge-date tt mono">
                  <CalendarIcon size={11} />
                  <span>{it.date.dateLabel}</span>
                </span>
                {it.date.countdown && (
                  <span
                    className={`tge-countdown mono is-${it.date.state}`}
                    title={`${it.date.dateLabel}: ${it.date.countdown}`}
                  >
                    {it.date.countdown}
                  </span>
                )}
              </div>
              <div className="tge-card-top">
                <EntityAvatar
                  name={it.name}
                  logo={it.logo}
                  url={it.url}
                  ticker={it.ticker || null}
                  source={it.source}
                  logoIndex={logoIndex}
                  size={34}
                />
                <div className="tge-card-title">
                  <span className="tn">{it.name}</span>
                  {it.ticker && <CryptoTickerPill ticker={it.ticker} size={12} className="tge-ticker-pill" />}
                </div>
                {it.tier && (
                  <span className={`gradetip tier-pill ${it.tier}`} title={`Tier ${it.tier}`}>
                    Tier {it.tier}
                  </span>
                )}
              </div>
              <div className="tge-card-meta">
                <span className={it.claimable ? 'badge badge-live' : 'badge'}>{it.statusLabel}</span>
                {it.raise && (
                  <span className="tge-funding tt mono" title={`Funding raised: ${it.raise}`}>
                    <DollarSignIcon size={11} />
                    <span>{it.raise}</span>
                    <span className="sr"> raised</span>
                  </span>
                )}
                {it.source && <PlatformBadge source={it.source} size={12} />}
              </div>
              {it.safeUrl && (
                <a className="tge-link" href={it.safeUrl} target="_blank" rel="noopener noreferrer">
                  <span>Open link</span>
                  <span className="sr"> for {it.name} (opens in a new tab)</span>
                  <ExternalLinkIcon size={12} />
                </a>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="note" role="status">
          No TGE events match this filter.
        </p>
      )}
    </div>
  );
}

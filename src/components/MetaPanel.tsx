import { useEffect, useState, type RefObject } from 'react';
import {
  ETHBEAT_BASE_FALLBACK,
  formatEthbeatTimestamp,
  formatEthbeatTvs,
  type EthbeatProjectSnapshot,
} from '../../shared/ethbeat';
import { filterMetaPrograms } from '../../shared/metaPrograms';
import { API_BASE, resolveApiPrefix } from '../lib/api';
import { EntityAvatar } from './EntityVisual';
import { ExternalLinkIcon, SearchIcon } from './Icons';
import { TestnetStatusChips, useTestnetStatus } from './TestnetStatusChips';

interface Props {
  searchRef: RefObject<HTMLInputElement | null>;
}

export function MetaPanel({ searchRef }: Props) {
  const [query, setQuery] = useState('');
  const [ethbeatBase, setEthbeatBase] = useState<EthbeatProjectSnapshot>(ETHBEAT_BASE_FALLBACK);
  const programs = filterMetaPrograms(query);
  const testnets = useTestnetStatus();

  useEffect(() => {
    const prefix = resolveApiPrefix(API_BASE);
    if (prefix === null) return;
    const ctrl = new AbortController();
    fetch(`${prefix}/meta/ethbeat-base.json`, { signal: ctrl.signal })
      .then(res => (res.ok ? (res.json() as Promise<EthbeatProjectSnapshot>) : null))
      .then(data => {
        if (data && data.id === 'base' && typeof data.stage === 'string' && typeof data.isUnderReview === 'boolean') {
          setEthbeatBase(data);
        }
      })
      .catch(() => {
        // Keep static fallback when Worker cache is unreachable or offline.
      });
    return () => ctrl.abort();
  }, []);

  return (
    <div className="meta-panel">
      <div className="section-head">
        <div>
          <h2 className="section">Agent opportunities &amp; Meta</h2>
          <p className="note">Curated skill-based bounty boards, L2 risk pilot, and network upgrade watchlist. Not a live listings feed.</p>
        </div>
        <a className="link-btn" href={`${import.meta.env.BASE_URL}data/meta.json`}>View JSON directory</a>
      </div>

      <label className="search-box meta-search">
        <SearchIcon size={16} className="search-icon" />
        <span className="sr">Search Meta programs</span>
        <input
          type="search"
          ref={searchRef}
          placeholder="Search programs"
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
      </label>

      <p className="note meta-results" role="status">
        {programs.length === 0 ? 'No matching programs.' : `${programs.length} ${programs.length === 1 ? 'program' : 'programs'}`}
      </p>

      {programs.length > 0 && (
        <ul className="meta-grid">
          {programs.map(program => (
            <li key={program.id} className="meta-card">
              <div className="meta-card-tags">
                <span className="countchip">{program.category}</span>
                {program.kind === 'watchlist' && <span className="countchip">Watchlist</span>}
                {program.kind === 'pilot' && <span className="countchip">Pilot</span>}
              </div>
              <div className="meta-identity">
                <EntityAvatar name={program.name} url={program.source.url} size={36} />
                <h3>{program.name}</h3>
              </div>
              {(program.id === 'zenith-evm' || program.id === 'iceroot-testnet') && (
                <TestnetStatusChips id={program.id} status={testnets} />
              )}
              {program.id === 'ethbeat-base' && (
                <div className="meta-card-tags" aria-label="ETHBEAT Base L2 metrics">
                  <span className="countchip">L2: {ethbeatBase.stage}</span>
                  <span className="countchip">
                    {ethbeatBase.isUnderReview ? 'Under review' : 'Not under review'}
                  </span>
                  <span className="countchip">
                    ETHBEAT TVS: {formatEthbeatTvs(ethbeatBase.tvsUsd)}
                  </span>
                  <span className="countchip">
                    Data: {formatEthbeatTimestamp(ethbeatBase.dataTimestamp)}
                  </span>
                </div>
              )}
              <p>{program.summary}</p>
              <p className="note">{program.caveat}</p>
              <a className="link-btn meta-source" href={program.source.url} target="_blank" rel="noopener noreferrer">
                {program.source.label}
                <ExternalLinkIcon size={14} />
                <span className="sr"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

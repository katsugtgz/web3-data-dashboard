import { useState, type RefObject } from 'react';
import { filterMetaPrograms } from '../../shared/metaPrograms';
import { EntityAvatar } from './EntityVisual';
import { ExternalLinkIcon, SearchIcon } from './Icons';

interface Props {
  searchRef: RefObject<HTMLInputElement | null>;
}

export function MetaPanel({ searchRef }: Props) {
  const [query, setQuery] = useState('');
  const programs = filterMetaPrograms(query);

  return (
    <div className="meta-panel">
      <div className="section-head">
        <div>
          <h2 className="section">Agent opportunities</h2>
          <p className="note">Curated skill-based bounty boards and AI research to watch. Not a live listings feed.</p>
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
              </div>
              <div className="meta-identity">
                <EntityAvatar name={program.name} url={program.source.url} size={36} />
                <h3>{program.name}</h3>
              </div>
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

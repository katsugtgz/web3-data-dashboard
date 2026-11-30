import type { SourceHealth } from '../../shared/types';
import { DatabaseIcon } from './Icons';
import { SourcesHealthPopover } from './SourcesHealthPopover';

interface Props {
  preCount: number;
  dropsCount: number;
  sources: SourceHealth[];
  sourcesLoading: boolean;
  sourcesIsLiveApi: boolean;
  sourcesFailed: boolean;
}

/** Data-attribution footer with the sources-health popover. */
export function DashboardFooter({
  preCount,
  dropsCount,
  sources,
  sourcesLoading,
  sourcesIsLiveApi,
  sourcesFailed,
}: Props) {
  return (
    <footer className="app-footer">
      <div className="footer-inner">
        <div className="footer-row">
          <p className="footer-copy">
            <DatabaseIcon size={14} className="footer-brand-icon" />{' '}
            Web3 Radar · <span className="mono">{preCount}</span> curated pre-token projects &amp;{' '}
            <span className="mono">{dropsCount}</span> live drops · Keyless data from{' '}
            <a href="https://cryptorank.io" target="_blank" rel="noopener noreferrer">
              CryptoRank
              <span className="sr"> (opens in a new tab)</span>
            </a>
            ,{' '}
            <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">
              CoinGecko
              <span className="sr"> (opens in a new tab)</span>
            </a>
            ,{' '}
            <a href="https://defillama.com" target="_blank" rel="noopener noreferrer">
              DefiLlama
              <span className="sr"> (opens in a new tab)</span>
            </a>
            , and public Telegram channels. Built on Cloudflare Workers &amp; GitHub Pages. Original dashboard by{' '}
            <a href="https://x.com/ASSO7878/" target="_blank" rel="noopener noreferrer">
              @ASSO7878<span className="sr"> (opens in a new tab)</span>
            </a>
            .
          </p>
          <SourcesHealthPopover
            sources={sources}
            loading={sourcesLoading}
            isLiveApi={sourcesIsLiveApi}
            failed={sourcesFailed}
          />
        </div>
        <section className="footer-disclaimer" aria-labelledby="footer-disclaimer-title">
          <h2 id="footer-disclaimer-title" className="footer-disclaimer-title">
            Legal disclaimer
          </h2>
          <ul className="footer-disclaimer-list" role="list">
            <li>
              <strong>Independent aggregator.</strong> Web3 Radar is not affiliated with, sponsored by, or endorsed by
              any featured project. Project names, logos, and trademarks belong to their respective owners and are
              shown for identification and informational purposes only.
            </li>
            <li>
              <strong>Icons and privacy.</strong> When a project supplies no logo, Web3 Radar shows that
              project&apos;s own published favicon, loaded at runtime through a public favicon cache (Google). Your
              browser sends the requested project domain names and your IP address to Google. When no trustworthy icon
              exists, a generic emblem is shown instead.
            </li>
            <li>
              <strong>Information only.</strong> Content on this site is not financial, investment, legal, or tax
              advice and is not a recommendation to act. No airdrop, reward, or eligibility is guaranteed. Do your own
              research.
            </li>
            <li>
              <strong>No warranty.</strong> Data comes from third-party sources and may be inaccurate, incomplete, or
              out of date. It is provided &quot;as is&quot; without warranty of any kind.
            </li>
            <li>
              <strong>Your risk and third-party links.</strong> Airdrops, testnet tasks, and token claims can expose
              you to loss, scams, and phishing. Never share a seed phrase or private key. Confirm every link through
              the project&apos;s official channels before you connect a wallet or sign anything. Linked sites are
              operated by third parties and are not controlled by Web3 Radar. To the maximum extent permitted by law,
              the operator of this site is not liable for any loss resulting from your use of it.
            </li>
          </ul>
        </section>
      </div>
    </footer>
  );
}

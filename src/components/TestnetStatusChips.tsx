import { useEffect, useState } from 'react';
import { formatEthbeatTimestamp } from '../../shared/ethbeat';
import { parseTestnetStatus, type TestnetStatus } from '../../shared/testnetStatus';
import { zenithSampleState } from '../../shared/zenith';
import { API_BASE, resolveApiPrefix } from '../lib/api';
import { IceRootStatus } from './IceRootStatus';

export function useTestnetStatus(): TestnetStatus | null {
  const [status, setStatus] = useState<TestnetStatus | null>(null);
  useEffect(() => {
    const prefix = resolveApiPrefix(API_BASE);
    if (prefix === null) return;
    const ctrl = new AbortController();
    let mounted = true;
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    void fetch(prefix + '/meta/testnet-status.json', { signal: ctrl.signal })
      .then(async res => res.ok ? parseTestnetStatus(await res.json()) : parseTestnetStatus(null))
      .then(value => { if (mounted) setStatus(value); })
      .catch(() => { if (mounted) setStatus(parseTestnetStatus(null)); })
      .finally(() => clearTimeout(timer));
    return () => { mounted = false; clearTimeout(timer); ctrl.abort(); };
  }, []);
  return status;
}
export function TestnetStatusChips({id, status}: {id: 'zenith-evm' | 'iceroot-testnet'; status:TestnetStatus | null}) {
  const [viewedAt] = useState(() => Date.now());
  if (!status) return <p className="note">Daily network sample not loaded.</p>;
  const sample = id === 'iceroot-testnet' ? status.iceroot : status.zenith;
  const failedAt = sample.refreshFailed && sample.lastAttemptAt
    ? <p className="note">Last attempt: {formatEthbeatTimestamp(sample.lastAttemptAt)}</p> : null;
  if (id === 'iceroot-testnet') return <><IceRootStatus {...status.iceroot} />{failedAt}</>;
  const {snapshot,refreshFailed} = status.zenith;
  return <><div className="meta-card-tags" aria-label="Zenith testnet observation">
    <span className="countchip">{zenithSampleState(snapshot, refreshFailed, viewedAt)}</span>
    {snapshot && <>
      <span className="countchip">Chain {snapshot.chainId}</span>
      <span className="countchip">Block #{snapshot.blockNumber.toLocaleString('en-US')}</span>
      <span className="countchip">Block time: {formatEthbeatTimestamp(snapshot.blockTimestamp)}</span>
      <span className="countchip">Checked: {formatEthbeatTimestamp(snapshot.fetchedAt)}</span>
    </>}
  </div>{failedAt}</>;
}

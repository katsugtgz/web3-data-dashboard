import { useState } from 'react';
import { describeIceRootSample, type IceRootTestnetSnapshot } from '../../shared/iceRoot';

function utc(ts: number): string {
  return new Date(ts).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function IceRootStatus({
  snapshot,
  refreshFailed,
}: {
  snapshot: IceRootTestnetSnapshot | null;
  refreshFailed: boolean;
}) {
  const [viewedAt] = useState(() => Date.now());
  if (!snapshot) {
    return (
      <p className="note">
        {refreshFailed ? 'Daily status refresh failed; no valid sample yet.' : 'No cached daily status available.'}
      </p>
    );
  }

  return (
    <>
      <div className="meta-card-tags" aria-label="IceRoot testnet status">
        <span className="countchip">{describeIceRootSample(snapshot, refreshFailed, viewedAt)}</span>
        <span className="countchip">Chain {snapshot.chainId}</span>
        <span className="countchip">Protocol {snapshot.protocolVersion}</span>
        <span className="countchip">Node {snapshot.release}</span>
        <span className="countchip">Tip #{snapshot.tipHeight.toLocaleString('en-US')}</span>
        <span className="countchip">Finalized #{snapshot.finalizedHeight.toLocaleString('en-US')}</span>
        <span className="countchip" title={snapshot.genesisHash}>Genesis #{snapshot.genesisHeight}: {snapshot.genesisHash.slice(0, 8)}</span>
      </div>
      <p className="note">Tip time: {utc(snapshot.blockTimestamp)}. Checked: {utc(snapshot.fetchedAt)}.</p>
    </>
  );
}

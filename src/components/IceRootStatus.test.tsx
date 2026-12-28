import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ICEROOT_TESTNET_GENESIS_HASH, type IceRootTestnetSnapshot } from '../../shared/iceRoot';
import { IceRootStatus } from './IceRootStatus';

test('renders unavailable status without inventing a daily sample', () => {
  const html = renderToStaticMarkup(<IceRootStatus snapshot={null} refreshFailed={false} />);
  expect(html).toContain('No cached daily status available');
  expect(html).not.toContain('Tip #');
  const failed = renderToStaticMarkup(<IceRootStatus snapshot={null} refreshFailed />);
  expect(failed).toContain('Daily status refresh failed');
});

test('renders distinct heights and marks a last valid sample after fetch failure', () => {
  const snapshot: IceRootTestnetSnapshot = {
    chainId: 17_668, protocolVersion: 3, release: 'v0.2.2-testnet.1',
    genesisHeight: 1, genesisHash: ICEROOT_TESTNET_GENESIS_HASH,
    tipHeight: 176_520, tipHash: 'a'.repeat(64), finalizedHeight: 176_442,
    blockTimestamp: 1_798_437_704_000, fetchedAt: 1_798_437_720_000, nodeSynced: true,
  };
  const html = renderToStaticMarkup(<IceRootStatus snapshot={snapshot} refreshFailed />);
  for (const fact of [
    'last valid sample', 'Tip #176,520', 'Finalized #176,442', 'Genesis #1: 355df584', 'Chain 17668',
    'Tip time:', 'Checked:', 'v0.2.2-testnet.1',
  ]) {
    expect(html).toContain(fact);
  }
  expect(html).not.toContain('Live');
});

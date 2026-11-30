import type { Card } from '../../shared/types';
import { participationFor } from '../../shared/participation';

function formatFee(fee: ReturnType<typeof participationFor>['fee']) {
  return fee.kind !== 'unknown' && Number.isFinite(fee.usd) && fee.usd >= 0
      ? (fee.kind === 'estimate' ? 'Estimate: ' : fee.kind === 'official' ? 'Official: ' : 'Reported: ') +
        '$' +
        fee.usd
      : 'Tidak diketahui';
}

function formatStatus(c: Card) {
  const status = c.tasks?.find((t) => t.title === c.best.n && t.type === c.best.ty)?.status?.trim();
  return status?.toUpperCase() === 'OPEN'
      ? 'Open'
      : status?.toUpperCase() === 'CLOSED'
        ? 'Closed'
        : status || 'Not confirmed';
}

/** Same short decision facts beside the action across all three views. */
export function ParticipationFacts({ card: c }: { card: Card }) {
  const p = participationFor(c);
  return (
    <div className="participation-facts" aria-label="Participation facts">
      <span>
        <b>Entry fee:</b> {formatFee(p.fee)}
      </span>
      {p.gas && (
        <span>
          <b>Network gas:</b> Variable
        </span>
      )}
      {p.device && (
        <span>
          <b>Device:</b> {p.device}
        </span>
      )}
      {p.asset && (
        <span>
          <b>Asset:</b> Deposit or stake required
        </span>
      )}
      {!p.device && !p.asset && (
        <span>
          <b>Eligibility:</b> {c.opportunity?.eligibility || 'Not specified'}
        </span>
      )}
      <span>
        <b>Source:</b> {c.source || 'Unknown'}
      </span>
      <span>
        <b>Status:</b> {formatStatus(c)}
      </span>
    </div>
  );
}

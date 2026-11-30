import type { Card } from '../../shared/types';
import { participationFor } from '../../shared/participation';

/** Same short decision facts beside the action across all three views. */
export function ParticipationFacts({ card: c }: { card: Card }) {
  const p = participationFor(c);
  const fee =
    p.fee.kind !== 'unknown' && Number.isFinite(p.fee.usd) && p.fee.usd >= 0
      ? (p.fee.kind === 'estimate' ? 'Estimate: ' : p.fee.kind === 'official' ? 'Official: ' : 'Reported: ') +
        '$' +
        p.fee.usd
      : 'Tidak diketahui';
  const status = c.tasks?.find((t) => t.title === c.best.n && t.type === c.best.ty)?.status?.trim();
  const textStatus =
    status?.toUpperCase() === 'OPEN'
      ? 'Open'
      : status?.toUpperCase() === 'CLOSED'
        ? 'Closed'
        : status || 'Not confirmed';
  return (
    <div className="participation-facts" aria-label="Participation facts">
      <span>
        <b>Entry fee:</b> {fee}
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
        <b>Status:</b> {textStatus}
      </span>
    </div>
  );
}

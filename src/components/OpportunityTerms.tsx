import type { Opportunity } from '../../shared/opportunities';

const flag = (value: boolean | null) => (value === null ? 'Unknown' : value ? 'Yes' : 'No');
export function OpportunityTerms({ value: v }: { value: Opportunity }) {
  const rows: [string, string][] = [
    ['Type', v.kind],
    ['Eligibility', v.eligibility ?? 'Unknown'],
    ['Region', v.region ?? 'Unknown'],
    ['Deadline', v.deadline ?? 'Not confirmed'],
    ...(v.category === 'other'
      ? ([
          ['Duration', v.durationDays === null ? 'Not specified' : v.durationDays + ' days'],
          ['Card required', flag(v.cardRequired)],
          ['Auto-renews', flag(v.autoRenews)],
          ['After trial', v.postTrialPrice ?? 'Not specified'],
        ] as [string, string][])
      : []),
    ['Issuer terms reviewed', v.reviewedAt],
  ];
  return (
    <section className="dlg-specs" aria-label="Verified opportunity">
      <h3>{v.category === 'other' ? 'Offer terms' : 'Campaign details'}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <a className="link-btn" href={v.evidenceUrl} target="_blank" rel="noopener noreferrer">
        Issuer evidence: {v.issuer}
      </a>
      {v.sourcePost && (
        <a className="link-btn" href={v.sourcePost} target="_blank" rel="noopener noreferrer">
          Discovery post
        </a>
      )}
    </section>
  );
}

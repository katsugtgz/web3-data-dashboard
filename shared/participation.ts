import type { Card } from './types';

/** The best task's entry fee is not the price/value of the hardware, capital, or network gas. */
export interface Participation {
  fee: { kind: 'unknown' } | { kind: 'reported' | 'estimate' | 'official'; usd: number };
  gas?: boolean;
  asset?: boolean;
  device?: string;
}

const UNKNOWN = { kind: 'unknown' } as const;
const validUsd = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const feeAmount = (value: Participation) =>
  (value.fee.kind === 'reported' || value.fee.kind === 'official') && validUsd(value.fee.usd)
    ? value.fee.usd
    : undefined;

// Mask explicitly negated phrases, not entire sentences: "no deposit but
// stake required" still has a staking requirement.
export function affirmativeAssetText(task: string): string {
  return task
    .replace(/\b(?:no|without)\s+(?:an?\s+)?(?:deposit|stake|staking|collateral)(?:\s+or\s+(?:deposit|stake|staking|collateral))*(?:\s+(?:is\s+)?(?:required|needed))?\b/gi, ' ')
    .replace(/\b(?:deposit|stake|staking|collateral)(?:\s+or\s+(?:deposit|stake|staking|collateral))*\s+(?:(?:is|are)\s+)?not\s+(?:required|needed)\b/gi, ' ');
}

/** Only parse an affirmative, standalone USD fee clause; never treat a reward, deposit, or token amount as a fee. */
export function sheetParticipation(task: string, zero: boolean): Participation {
  const out: Participation = { fee: UNKNOWN };
  const requirements = affirmativeAssetText(task);
  const device =
    /\b(?:own(?:ing)?|pre[- ]order(?:ing)?|hold(?:ing)?|require[sd]?)\s+(?:a[n]?\s+|the\s+)?(?:Solana\s+)?Seeker(?:\s+(?:device|phone))?\b/i.test(
      task,
    );
  if (device) out.device = 'Solana Seeker';
  else if (/\b(?:own(?:ing)?|purchase|buy) (?:an? |the )?(?:device|phone|hardware wallet)\b/i.test(task))
    out.device = 'Hardware required';
  if (
    /\b(?:stake|staking|restake|deposit|supply liquidity|provide liquidity|collateral)\b/i.test(requirements)
  )
    out.asset = true;
  if (
    /\b(?:gas only|plus gas|network gas|pay (?:the )?gas|gas fees?)\b/i.test(task) &&
    !/\b(?:no gas|gas[- ]free|gasless|sponsored gas)\b/i.test(task)
  )
    out.gas = true;
  const match = task
    .trim()
    .match(
      /^(estimated\s+)?(?:participation|entry|registration) fee\s*:\s*\$([0-9]+(?:\.[0-9]{1,2})?)\s*[.]?$/i,
    );
  if (match && validUsd(Number(match[2])))
    out.fee = { kind: match[1] ? 'estimate' : 'reported', usd: Number(match[2]) };
  else if (zero && !out.device && !out.asset && !out.gas) out.fee = { kind: 'reported', usd: 0 };
  return out;
}

/** Old Worker/Pages wire values from these adapters were defaults, not a quote. */
function legacyTerms(source: string, label: string, task: string): Participation | undefined {
  switch (source.toLowerCase()) {
    // The old Surf importer coerced missing/null fees to Free; only newly typed
    // zeroes or explicit non-zero historical amounts have trustworthy numeric evidence.
    case 'surf':
      return /^free$/i.test(label) ? { fee: UNKNOWN } : undefined;
    case 'arndxt':
      return sheetParticipation(task, false);
    case 'asso7878':
      return {
        fee: UNKNOWN,
        ...(label === 'Gas only' && { gas: true }),
        ...(/deposit/i.test(label) && { asset: true }),
      };
    case 'merkl':
    case 'pendle':
      return { fee: UNKNOWN, asset: true };
    case 'defillama':
    case 'galxe':
    case 'airdropalert':
      return { fee: UNKNOWN };
    default:
      return undefined;
  }
}

export function participationFor(c: Card): Participation {
  if (c.participation) return c.participation;
  const legacy = legacyTerms(c.source ?? '', c.best.c, c.best.n);
  if (legacy) return legacy;
  const label = c.best.c.trim();
  if (/^free$/i.test(label) && (c.costNum == null || c.costNum === 0))
    return { fee: { kind: 'reported', usd: 0 } };
  const explicit = label.match(/^\$([0-9]+(?:\.[0-9]+)?)$/);
  if (explicit && validUsd(Number(explicit[1])) && (c.costNum == null || c.costNum === Number(explicit[1])))
    return { fee: { kind: 'reported', usd: Number(explicit[1]) } };
  return { fee: UNKNOWN };
}

export function feeSortValue(c: Card): number {
  return feeAmount(participationFor(c)) ?? Number.POSITIVE_INFINITY;
}

export function isZeroEntry(c: Card): boolean {
  const terms = participationFor(c);
  return feeAmount(terms) === 0 && !terms.asset && !terms.device && !terms.gas;
}

/** Normalize legacy snapshots once at the shared public boundary, before UI/CLI consume them.
 * -1 is the existing CardTask wire sentinel for unknown; costNum is omitted. */
export function normalizeLegacyParticipation(card: Card): Card {
  if (!card.best) return card; // Minimal legacy catalog rows carry no task/fee fields.
  const p = card.participation ?? legacyTerms(card.source ?? '', card.best.c, card.best.n);
  // Secondary cards from an editable sheet can have been merged into a legacy primary card.
  let tasksChanged = false;
  const tasks = card.tasks?.map((t) => {
    if (t.participation) return t;
    // The old Surf default only affected zero, not explicit paid tasks on the same card.
    if ((t.source || card.source)?.toLowerCase() === 'surf' && t.cost > 0) return t;
    const secondary = t.source && t.source.toLowerCase() !== card.source?.toLowerCase();
    const terms = secondary ? legacyTerms(t.source!, '', t.title) : p;
    // A reported fee is scoped to the best task, not unrelated tasks on a merged card.
    if (
      !terms ||
      (card.participation && !secondary) ||
      (feeAmount(terms) !== undefined && t.title !== card.best.n)
    )
      return t;
    const cost = feeAmount(terms) ?? -1;
    if (t.cost === cost) return t;
    tasksChanged = true;
    return { ...t, cost };
  });
  if (!p || card.participation) {
    const removeZero = !isZeroEntry(card) && (card.b?.includes('zero') || card.fit?.includes('zero'));
    if (!removeZero && !tasksChanged) return card;
    return {
      ...card,
      ...(removeZero
        ? { b: card.b.filter((b) => b !== 'zero'), fit: card.fit?.filter((k) => k !== 'zero') ?? [] }
        : {}),
      ...(tasksChanged ? { tasks } : {}),
    };
  }
  const amount = feeAmount(p);
  return {
    ...card,
    participation: p,
    best: { ...card.best, c: amount === undefined ? 'Unknown' : amount === 0 ? 'Free' : '$' + amount },
    costNum: amount,
    b: card.b.filter((b) => b !== 'zero' || amount === 0),
    fit: card.fit.filter((k) => k !== 'zero' && !(k === 'small' && card.source?.toLowerCase() === 'arndxt')),
    ...(tasksChanged ? { tasks } : {}),
  };
}

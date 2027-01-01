import { createHash } from 'node:crypto';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const MODEL = '@cf/cloudflare/clef-flash';
export const POLICY_VERSION = 'radar-watchdog-clef-shadow-v2';
export const MAX_CANDIDATES = 10;
export const MAX_REQUEST_BYTES = 6_000;
// Official model context: cloud model docs list 24,576 tokens, not rounded 24K.
export const MAX_MODEL_INPUT_TOKENS = 24_576;
export const RESERVED_NEURONS = Math.ceil(MAX_MODEL_INPUT_TOKENS * 3_455 / 1_000_000); // 85, conservative estimate.
const MAX_REPORT_BYTES = 2 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024;
const MAX_PRIOR_DIGESTS = 4_096; // Same bound as ai-history.py.
const MAX_PRIOR_BYTES = 320 * 1024;
const MAX_REPORT_AGE_MS = 60 * 60_000;
const MIN_PROBABILITY = .85;
const MIN_MARGIN = .20;
const REPOSITORY = 'katsugtgz/web3-data-dashboard';
const FEED_SURFACES = ['live:feed:score', 'live:feed:new', 'snapshot:feed'] as const;
const RULES = ['free_fee_conflict', 'policy_candidate', 'historical_policy_review'] as const;
const LABELS = ['concern_supported', 'concern_not_supported', 'insufficient'] as const;
type Rule = typeof RULES[number];
type Surface = typeof FEED_SURFACES[number];
type Label = typeof LABELS[number];
type Env = Readonly<Record<string, string | undefined>>;
type Call = (url: string, init: RequestInit) => Promise<Response>;

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
function member<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
const isId = (value: unknown): value is string => typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/.test(value);
const isDigest = (value: unknown): value is string => typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);
const probability = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

// Only named, prewritten signals leave the process. Do not send project names,
// raw excerpts, URLs, handles, identifiers, pricing amounts, or free text.
// Keep qualifier signals separate; a match is not a policy conclusion.
const SIGNALS = [
  ['explicit_usd_fee_clause', /\b(?:entry|registration|participation)\s+(?:fee|cost)\s*[:=]\s*(?:USD\s*)?\$\s*[1-9]\d*(?:[.,]\d+)?\b/i],
  ['payment_requirement_language', /\b(?:must pay|payment required|need to pay|required (?:paid |to purchase)|purchase required|must (?:buy|purchase)|requires? (?:a |an )?(?:purchase|payment|paid|entry fee))\b/i],
  ['payment_negation_language', /\b(?:no (?:entry |registration |participation )?(?:payment|purchase|fee)|without (?:payment|purchase|paying)|no cost to enter|not required to pay|free (?:entry|to enter|to participate))\b/i],
  ['conditional_draw_language', /\b(?:must|need to|required to|eligible (?:after|if)|complete[d]?\s+(?:at least\s+)?(?:\d+|one|two|three)|only if)\b[^.!?\n]{0,60}\b(?:draws?|pulls?|spins?|packs?)\b/i],
  ['paid_draw_language', /\bpaid\s+(?:draws?|pulls?|spins?|packs?|raffle)\b/i],
  ['draw_language', /\b(?:gacha|draws?|pulls?|spins?|raffle|loot boxes?)\b/i],
  ['pack_language', /\b(?:packs?|loot boxes?)\b/i],
  ['redemption_language', /\b(?:redeem|redemption|voucher|claim code)\b/i],
  ['reward_language', /\b(?:reward|prize|giveaway|bonus|airdrop|token allocation)\b/i],
  ['appraisal_language', /\b(?:worth|valued at|retail price|market value|prize value|reward value)\b/i],
  ['historic_language', /\b(?:previously|in the past|ended|expired|last (?:season|week|month)|prior to)\b/i],
  ['prediction_market_language', /\b(?:prediction markets?|predict(?:ing|ions?)\s+(?:outcome|markets?)|yes\s*(?:\/|or)\s*no outcome)\b/i],
  ['betting_language', /\b(?:betting|wagers?|gambling|casino|sportsbook|real.money bets?)\b/i],
  ['mentions_published_prediction_platform', /\b(?:polymarket|kalshi)\b/i],
  ['testnet_or_demo_language', /\b(?:testnet|test tokens?|sandbox|demo mode|paper trading|simulation|play money|mock tokens?)\b/i],
] as const;
type Signal = typeof SIGNALS[number][0] | 'published_cost_label_free' | 'published_cost_label_paid';

const SENSITIVE = /\b(?:seed phrase|secret recovery phrase|private key|api[ _-]?key|api[ _-]?token|password|mnemonic|bearer\s+[\w.-]+|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[a-z0-9]{12,})\b|[\w.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\b(?:\+\d[\d ().-]{8,}\d)\b/i;
const policySignals = new Set<Signal>(['conditional_draw_language','paid_draw_language','draw_language',
  'prediction_market_language','betting_language','mentions_published_prediction_platform']);
const feeSignals = new Set<Signal>(['explicit_usd_fee_clause','payment_requirement_language','paid_draw_language']);

function projectEvidence(rule: Rule, evidence: unknown): Signal[] | undefined {
  const e = record(evidence);
  const raw = e?.summary_excerpt;
  const cost = e?.cost;
  if (e?.untrusted_source_text !== true || typeof raw !== 'string' || !raw.trim() || raw.length > 600 ||
      (typeof cost === 'string' && cost.length > 160) ||
      SENSITIVE.test(raw) || (typeof cost === 'string' && SENSITIVE.test(cost))) return undefined;
  const evidenceText = raw.normalize('NFKC');
  if (SENSITIVE.test(evidenceText)) return undefined;
  const signals: Signal[] = SIGNALS.filter(([, re]) => re.test(evidenceText)).map(([signal]) => signal);
  if (typeof cost === 'string' && /^\s*free\s*$/i.test(cost)) signals.push('published_cost_label_free');
  if (typeof cost === 'string' && /^\s*(?:paid|\$\s*[1-9]\d*(?:\.\d+)?)\s*$/i.test(cost)) signals.push('published_cost_label_paid');
  if (rule === 'free_fee_conflict' ? !signals.some(s => feeSignals.has(s)) : !signals.some(s => policySignals.has(s)))
    return undefined;
  return signals;
}

type Candidate = {
  rule: Rule;
  item_id: string;
  surfaces: Surface[];
  content_digest: string;
  // Separate surface projections preserve differences instead of combining an
  // isolated qualifier from one surface with an allegation from another.
  signals: { surface: Surface; signals: Signal[] }[];
};

type Question = {
  type: 'choice';
  instructions: string;
  criteria: Record<Label, string>;
};
type Batch = {
  model: 'clef-flash';
  state: { cases: Record<string, { rule: Rule; evidence_signals: Candidate['signals'] }> };
  questions: Record<string, Question>;
};
type Review = {
  rule: Rule;
  item_id: string;
  surfaces: Surface[];
  content_digest: string;
  status: 'advisory' | 'abstain';
  choice: Label | null;
  probabilities: Record<Label, number> | null;
  confidence: number | null;
};
type Result = {
  schema_version: 1;
  mode: 'shadow_only';
  policy_version: typeof POLICY_VERSION;
  model: typeof MODEL;
  observed_at: string;
  run_status: 'disabled' | 'untrusted_run' | 'budget_not_admitted' | 'invalid_config' |
    'invalid_report' | 'invalid_history' | 'no_candidates' | 'provider_error' | 'invalid_response' | 'reviewed';
  attempted: boolean;
  reserved_neurons_estimate: number;
  usage: { input_tokens: number | null; neurons: number | null };
  reviewed_digests: string[];
  reviews: Review[];
};

function verifiedReport(input: unknown, env: Env, now: number) {
  const r = record(input);
  const ts = typeof r?.observed_at === 'string' ? Date.parse(r.observed_at) : NaN;
  if (!r || r.schema_version !== 1 || r.mode !== 'read_only' || r.revision !== env.GITHUB_SHA ||
      !Number.isFinite(ts) || ts > now + 120_000 || now - ts > MAX_REPORT_AGE_MS ||
      !member(['pass','review'], r.status) ||
      !Array.isArray(r.findings) || r.findings.length > 20_000 || !Array.isArray(r.checks) || r.checks.length > 100 ||
      r.findings.some(f=>['fail','unavailable'].includes(String(record(f)?.severity))) ||
      r.checks.some(c=>record(c)?.status !== 'observed'))
    return undefined;
  return r as {findings: unknown[]; checks: unknown[]};
}

function select(report: {findings: unknown[]; checks: unknown[]}, prior: ReadonlySet<string>): Candidate[] {
  const observed = new Set(report.checks.map(record).filter(c => c?.status === 'observed' &&
    member(FEED_SURFACES, c.surface) && isDigest(c.sha256)).map(c => c?.surface));
  const findings = report.findings.map(record);
  const excludedIds = new Set(findings.filter(f => f?.severity === 'fail' && isId(f.key)).map(f => f?.key));
  const staleSurfaces = new Set(findings.filter(f=>f?.rule==='stale_data' && member(FEED_SURFACES,f.surface)).map(f=>f?.surface));
  const groups = new Map<string, {rule: Rule; item_id: string; signals: Map<Surface, Signal[]>; conflict: boolean}>();
  for (const f of findings) {
    if (f?.severity !== 'review' || !member(RULES, f.rule) || !member(FEED_SURFACES, f.surface) ||
        !observed.has(f.surface) || staleSurfaces.has(f.surface) || !isId(f.key) || excludedIds.has(f.key)) continue;
    const signals = projectEvidence(f.rule, f.evidence);
    if (!signals) continue;
    const groupKey = f.rule + ':' + f.key;
    let group = groups.get(groupKey);
    if (!group) {
      group = { rule:f.rule, item_id:f.key, signals:new Map(), conflict:false };
      groups.set(groupKey, group);
    }
    const priorSurface=group.signals.get(f.surface);
    if(priorSurface && JSON.stringify(priorSurface)!==JSON.stringify(signals)) group.conflict=true;
    group.signals.set(f.surface, signals);
  }
  const candidates: Candidate[] = [];
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!;
    if(group.conflict) continue;
    const surfaces = FEED_SURFACES.filter(s => group.signals.has(s));
    const signals = surfaces.map(surface=>({surface,signals:group.signals.get(surface)!}));
    // Surface names preserve provenance, but identical signal sets are the
    // same model evidence even when a bounded scan later finds another copy.
    const contentSignals = [...new Set(signals.map(x=>JSON.stringify(x.signals)))].sort();
    const content_digest = hash(JSON.stringify([POLICY_VERSION, MODEL, key, contentSignals]));
    if (prior.has(content_digest)) continue;
    candidates.push({rule:group.rule,item_id:group.item_id,surfaces,signals,content_digest});
    if (candidates.length >= MAX_CANDIDATES) break;
  }
  return candidates;
}

function buildBatch(candidates: Candidate[]): string {
  const batch: Batch = {model:'clef-flash',state:{cases:{}},questions:{}};
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    const q = 'c'+(i+1);
    batch.state.cases[q] = {rule:c.rule,evidence_signals:c.signals};
    batch.questions[q] = {
      type:'choice',
      instructions:`Assess case ${q} only. Surface labels are provenance only. Each signal list is separate evidence. Do not merge qualifiers between surfaces or invent facts.`,
      criteria:{
        concern_supported: c.rule === 'free_fee_conflict'
          ? 'Current entry requires payment despite a free label.'
          : 'Current paid chance or real-money betting, not incidental wording.',
        concern_not_supported:'Benign: prize value, redemption, or testnet only.',
        insufficient:'Missing, contradictory, historical, or unclear.',
      },
    };
    if (Buffer.byteLength(JSON.stringify(batch)) > MAX_REQUEST_BYTES) {
      delete batch.state.cases[q]; delete batch.questions[q];
      candidates.length = i;
      break;
    }
  }
  return JSON.stringify(batch);
}

async function readResponse(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(()=>{});
    throw new Error('provider unavailable');
  }
  const reader = response.body.getReader();
  let count = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      count += value.length;
      if (count > MAX_RESPONSE_BYTES) throw new Error('response too large');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(()=>{}); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function parseChoice(value: unknown) {
  const a = record(value), p = record(a?.probabilities);
  if (a?.type !== 'choice' || !member(LABELS,a.choice) || !probability(a.confidence) ||
      !p || Object.keys(p).length !== LABELS.length) return undefined;
  const values = LABELS.map(l => p[l]);
  if (!values.every(probability) || Math.abs(values.reduce((s,x)=>s+x,0)-1) > .01) return undefined;
  const probabilities = {concern_supported: values[0]!,concern_not_supported: values[1]!,insufficient: values[2]!};
  const top = probabilities[a.choice];
  const runnerUp = Math.max(...LABELS.filter(l=>l!==a.choice).map(l=>probabilities[l]));
  if (top < runnerUp) return undefined;
  return {choice:a.choice, probabilities, confidence:a.confidence,
    advisory: a.choice !== 'insufficient' && top >= MIN_PROBABILITY && top-runnerUp >= MIN_MARGIN};
}

function priorDigests(input: unknown): Set<string> | undefined {
  if (input === undefined) return new Set();
  if (!Array.isArray(input) || input.length > MAX_PRIOR_DIGESTS || !input.every(isDigest)) return undefined;
  return new Set(input);
}

export async function runShadow(input: unknown, env: Env, read: Call = fetch, prior?: unknown, now = Date.now()): Promise<Result> {
  const r: Result = {schema_version:1,mode:'shadow_only',policy_version:POLICY_VERSION,model:MODEL,
    observed_at:new Date(now).toISOString(),run_status:'disabled',attempted:false,reserved_neurons_estimate:0,
    usage:{input_tokens:null,neurons:null},reviewed_digests:[],reviews:[]};
  if (env.RADAR_AI_SHADOW_ENABLED !== 'yes' || env.RADAR_WORKERS_FREE_VERIFIED !== 'yes') return r;
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== REPOSITORY ||
      !(env.GITHUB_EVENT_NAME === 'schedule' || (env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.RADAR_AI_MANUAL_SMOKE === 'yes')) || env.GITHUB_REF !== 'refs/heads/master' || env.GITHUB_RUN_ATTEMPT !== '1' ||
      !isId(env.GITHUB_SHA)) return {...r,run_status:'untrusted_run'};
  if (env.RADAR_AI_BUDGET_ADMITTED !== 'yes') return {...r,run_status:'budget_not_admitted'};
  const account = env.RADAR_CF_ACCOUNT_ID, token = env.RADAR_CF_AI_TOKEN;
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !token || !/^[A-Za-z0-9_-]{20,256}$/.test(token))
    return {...r,run_status:'invalid_config'};
  const report = verifiedReport(input, env, now);
  if (!report) return {...r,run_status:'invalid_report'};
  const remembered = priorDigests(prior);
  if (!remembered) return {...r,run_status:'invalid_history'};
  const candidates = select(report,remembered);
  const body = buildBatch(candidates);
  if (!candidates.length) return {...r,run_status:'no_candidates'};

  r.attempted = true;
  r.reserved_neurons_estimate = RESERVED_NEURONS;
  let envelope: Record<string, unknown> | undefined;
  try {
    const response = await read('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+MODEL, {
      method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},
      body, credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(10_000),
    });
    envelope = record(await readResponse(response));
  } catch {
    // No raw error, model reply, URL or credential ever enters the report.
    return {...r,run_status:'provider_error'};
  }
  const result = record(envelope?.result), answers = record(result?.answers);
  if (envelope?.success !== true || (result?.model !== MODEL && result?.model !== 'clef-flash') || !answers)
    return {...r,run_status:'invalid_response'};
  const usage = record(result.usage);
  if (typeof usage?.input_tokens === 'number' && Number.isSafeInteger(usage.input_tokens) && usage.input_tokens > 0)
    r.usage.input_tokens = usage.input_tokens;
  if (typeof usage?.neurons === 'number' && Number.isFinite(usage.neurons) && usage.neurons >= 0)
    r.usage.neurons = usage.neurons;
  const parsedAnswers = candidates.map((_,i)=>parseChoice(answers['c'+(i+1)]));
  // A malformed/partial batch must not authorize more provider calls or
  // enter the successful history. Valid low-confidence answers still abstain.
  const complete = Object.keys(answers).length === candidates.length && parsedAnswers.every(x=>x!==undefined);
  r.run_status = complete ? 'reviewed' : 'invalid_response';
  candidates.forEach((c,i) => {
    const parsed = parsedAnswers[i];
    const advisory = complete && parsed?.advisory === true;
    // A complete valid abstention was also reviewed; don't burn capacity on
    // unchanged signals. It remains unresolved for human/independent review.
    if (complete) r.reviewed_digests.push(c.content_digest);
    r.reviews.push({rule:c.rule,item_id:c.item_id,surfaces:c.surfaces,content_digest:c.content_digest,
      status:advisory?'advisory':'abstain',choice:parsed?.choice??null,
      probabilities:parsed?.probabilities??null,confidence:parsed?.confidence??null});
  });
  return r;
}

// Bounded reads even on a concurrently modified file. Never follow external
// URLs or use report contents as arguments. Existing outputs are not replaced.
async function readJsonFile(path: string, limit: number) {
  const file = await open(path,'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('invalid input file');
    const data = Buffer.alloc(limit + 1);
    let size = 0;
    while (size <= limit) {
      const {bytesRead} = await file.read(data,size,data.length-size,size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw new Error('invalid input size');
    return JSON.parse(data.subarray(0,size).toString('utf8')) as unknown;
  } finally { await file.close(); }
}

if (import.meta.main) {
  const [reportPath,outPath,priorPath,...extra] = process.argv.slice(2);
  if (!reportPath || !outPath || extra.length || resolve(reportPath) === resolve(outPath)) {
    console.error('Usage: bun watchdog/ai-shadow.ts report.json review.json [prior-digests.json]');
    process.exitCode = 2;
  } else {
    try {
      const report = await readJsonFile(reportPath,MAX_REPORT_BYTES);
      const history = priorPath ? await readJsonFile(priorPath,MAX_PRIOR_BYTES) : undefined;
      const result = await runShadow(report,process.env,fetch,history);
      await mkdir(dirname(outPath),{recursive:true});
      await writeFile(outPath,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
      console.log(JSON.stringify({mode:result.mode,run_status:result.run_status,attempted:result.attempted,
        review_count:result.reviews.length}));
    } catch {
      console.error('Radar AI shadow input/output unavailable; deterministic report unchanged.');
      process.exitCode = 1;
    }
  }
}

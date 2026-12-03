import { createDecisionShadow, CLEF_MODEL, type ClefBinding, type RadarDecisionLabel, type ShadowDecision } from '../worker/src/normalize/aiDecision.ts';
import { decisionCases } from '../worker/test/fixtures/ai-decision-cases.ts';

const labels: RadarDecisionLabel[] = ['drop','rumor','other','chatter','recap','uncertain'];
export function cannedChoice(label: RadarDecisionLabel, p = .95) {
  return {model:'clef-flash',answers:{classification:{
    type:'choice',choice:label,confidence:p,
    probabilities:Object.fromEntries(labels.map(k => [k,k === label ? p : (1-p)/(labels.length-1)])),
  }}};
}

function metrics(rows: {eligible:boolean;visible:boolean}[]) {
  const tp = rows.filter(x => x.eligible && x.visible).length;
  const tn = rows.filter(x => !x.eligible && !x.visible).length;
  const fp = rows.filter(x => !x.eligible && x.visible).length;
  const fn = rows.filter(x => x.eligible && !x.visible).length;
  return {tp,tn,fp,fn,precision:tp+fp ? tp/(tp+fp) : null,recall:tp+fn ? tp/(tp+fn) : null};
}

async function main() {
  const args = Bun.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: bun scripts/eval-ai-decision.mts [--mock | --replay path.json] [--json]');
    console.log('No credentials, network, Worker or D1. Replay maps fixture IDs to captured binding responses.');
    return;
  }
  const json = args.includes('--json');
  const positional = args.filter(a => a !== '--json');
  const mode = positional.length === 0 ? 'baseline' : positional.length === 1 && positional[0] === '--mock'
    ? 'canned-mock' : positional.length === 2 && positional[0] === '--replay' ? 'supplied-replay-unverified' : null;
  if (!mode) throw new Error('Invalid flags. See --help.');
  const cases = await decisionCases();
  const responses: unknown = mode === 'supplied-replay-unverified' ? await Bun.file(positional[1]!).json() : undefined;
  if (mode === 'supplied-replay-unverified' && (!responses || typeof responses !== 'object' || Array.isArray(responses)))
    throw new Error('Replay must be an object keyed by case ID.');
  // Explicit behavioral examples, not evidence of model accuracy. Unspecified responses abstain.
  const canned: Record<string, RadarDecisionLabel> = {
    'qyro-snapshot':'drop','variational-register-x':'drop','variational-register-rss':'drop',
    'variational-season-3':'drop','wingfo-kachi':'drop','kor-zh':'drop','valid-rumor':'rumor',
    'other-student':'other','market-commentary':'chatter','reported-reward-false':'chatter','other-student-es':'other',
  };
  let activeId = '';
  const binding: ClefBinding | undefined = mode === 'baseline' ? undefined : {async run(_model, _request) {
    // Serial and fixture-keyed. No network; never pass labels to a remote endpoint.
    if (mode === 'canned-mock') return cannedChoice(canned[activeId] ?? 'uncertain');
    return Object.hasOwn(responses as object,activeId)
      ? (responses as Record<string,unknown>)[activeId] : cannedChoice('uncertain');
  }};
  const shadow = createDecisionShadow({binding,maxCalls:50,sampleProtected:!!binding});
  const rows = [];
  for (const c of cases) {
    activeId = c.id;
    const d: ShadowDecision = await shadow.evaluate(c);
    const eligible = ['drop','rumor','other'].includes(c.expected);
    rows.push({
      id:c.id, sample:c.sample, expected:c.expected, eligible, previous:d.baselineVisible, proposed:d.hypotheticalVisible,
      proposal:d.recommendation, status:d.status, modelLabel:d.label, probability:d.probability,
      previousProject:d.baselineProject, previousSummary:d.baselineSummary, sourceUrl:c.postUrl ?? null,
      eventGroup:c.eventGroup, baselineEventId:d.baselineEventId ?? null, inputTokens:d.inputTokens,
      expectedProject:c.expectedProject, identityMatches:c.expectedProject ? c.expectedProject === d.baselineProject : null,
    });
  }
  const actualTokenReports = rows.flatMap(x => x.inputTokens === undefined ? [] : [x.inputTokens]);
  // A synthesized abstention preserves baseline but is not a captured model label.
  const suppliedModelLabels = rows.filter(x => x.modelLabel !== undefined &&
    (mode !== 'supplied-replay-unverified' || Object.hasOwn(responses as object,x.id)));
  const result = {
    mode, model:CLEF_MODEL, sampleCount:rows.length,
    scope:'handpicked regression fixtures; not representative or a held-out model measurement',
    parserOnly:metrics(rows.map(x => ({eligible:x.eligible,visible:x.previous}))),
    hypothetical:mode === 'baseline' ? null : metrics(rows.map(x => ({eligible:x.eligible,visible:x.proposed}))),
    modelLabelsCorrect:mode === 'baseline' ? null : suppliedModelLabels.filter(x => x.modelLabel === x.expected).length,
    modelLabelsEvaluated:suppliedModelLabels.length,
    usage:{...shadow.usage(), externalRequests:0, reportedInputTokens:actualTokenReports.reduce((a,b)=>a+b,0),
      tokenReports:actualTokenReports.length, measuredLatencyP50:null, measuredLatencyP90:null},
    hardBlockedLeakage:rows.filter(x => x.expected === 'blocked' && x.proposed).length,
    rows,
  };
  if (json) return console.log(JSON.stringify(result,null,2));
  console.log(`# Decision shadow A/B | ${mode} | ${rows.length} cases`);
  console.log(result.scope);
  console.log('Parser only:', result.parserOnly);
  if (result.hypothetical) console.log('Hypothetical only, no live or provider claim:', result.hypothetical);
  console.log('| Case | Expected | Parser | Shadow (never published) | Project | Reason |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const x of rows) {
    const project = x.previousProject.replaceAll('|','\\|').replace(/[\r\n]/g,' ');
    console.log(`| ${x.id} | ${x.expected} | ${x.previous?'show':'hide'} | ${x.proposed?'show':'hide'} | ${project} | ${x.proposal}/${x.status} |`);
  }
  console.log('Usage:', result.usage);
}

if (import.meta.main) await main();

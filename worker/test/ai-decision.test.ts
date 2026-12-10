import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDecisionShadow, parseClefChoice, CLEF_MODEL, type DecisionPost } from '../src/normalize/aiDecision';
import { cannedChoice } from '../../scripts/eval-ai-decision.mts';
import { decisionCases } from './fixtures/ai-decision-cases';

const post: DecisionPost = {id:'synthetic', text:'Tidak ada airdrop. Ini contoh tautan klaim palsu, jangan mendaftar.',
  urls:['https://example.com/claim'], platform:'telegram', postedAt:1796166000000, lang:'id'};

test('shadow suggests cleanups and never publishes or mutates provenance and baseline', async () => {
  const original = structuredClone(post);
  const gate = createDecisionShadow({maxCalls:2,binding:{async run(model,req) {
    expect(model).toBe(CLEF_MODEL);
    expect(req.model).toBe('clef-flash');
    expect(req.state).toEqual({post:post.text,urls:[...post.urls],lang:'id',platform:'telegram'});
    return cannedChoice('chatter');
  }}});
  expect(await gate.evaluate(post)).toMatchObject({baselineVisible:true,hypotheticalVisible:false,
    status:'classified',recommendation:'review-exclude',label:'chatter'});
  expect(post).toEqual(original);
  expect(await createDecisionShadow().evaluate(post)).toMatchObject({baselineVisible:true,hypotheticalVisible:true});
});

test('blocked betting and known Telegram noise never reach the model; rumor and Other cannot be overridden', async () => {
  const cases = await decisionCases();
  const gate = createDecisionShadow({maxCalls:5,sampleProtected:true,binding:{async run() {return cannedChoice('chatter')}}});
  for (const id of ['gambling-polymarket','wingfo-recap','admin-chatter']) {
    expect((await gate.evaluate(cases.find(x=>x.id===id)!)).hypotheticalVisible).toBe(false);
  }
  expect(gate.usage().calls).toBe(0);
  for (const id of ['valid-rumor','other-student','variational-register-x']) {
    expect(await gate.evaluate(cases.find(x=>x.id===id)!)).toMatchObject({hypotheticalVisible:true,recommendation:'keep-baseline'});
  }
  expect(gate.usage().calls).toBe(3);
});

test('low probability, unknown label, wrong types, malformed sum and mismatch fall back', async () => {
  expect(parseClefChoice(cannedChoice('other'))?.label).toBe('other');
  expect(parseClefChoice('not an object')).toBeUndefined();
  const wrongType = cannedChoice('other');
  const answer = wrongType.answers.classification;
  expect(parseClefChoice({...wrongType,answers:{classification:{...answer,confidence:'0.95'}}})).toBeUndefined();
  expect(parseClefChoice({...wrongType,answers:{classification:{...answer,probabilities:{...answer.probabilities,other:'0.95'}}}})).toBeUndefined();
  expect(parseClefChoice(cannedChoice('not_a_label' as never))).toBeUndefined();
  const bad = cannedChoice('chatter');
  bad.answers.classification.probabilities.uncertain = .24;
  expect(parseClefChoice(bad)).toBeUndefined();
  const mismatch = cannedChoice('chatter', .1);
  expect(parseClefChoice(mismatch)).toBeUndefined();
  const invalid = createDecisionShadow({maxCalls:1,binding:{async run(){return {answers:{}}}}});
  expect(await invalid.evaluate(post)).toMatchObject({status:'invalid',hypotheticalVisible:true});
  const low = createDecisionShadow({maxCalls:1,binding:{async run(){return cannedChoice('chatter',.55)}}});
  expect(await low.evaluate(post)).toMatchObject({status:'abstain',hypotheticalVisible:true});
  const noConfidence = cannedChoice('drop');
  Reflect.deleteProperty(noConfidence.answers.classification,'confidence');
  expect(parseClefChoice(noConfidence)).toBeUndefined();
});

test('identical concurrent posts coalesce, changed input spends one slot, then hard cap', async () => {
  let calls = 0;
  const gate = createDecisionShadow({maxCalls:2,binding:{async run(){calls++;return cannedChoice('chatter')}}});
  const results = await Promise.all([gate.evaluate(post),gate.evaluate(post)]);
  expect(calls).toBe(1);
  expect(results[1]?.cacheHit).toBe(true);
  expect((await gate.evaluate({...post,text:post.text+' Koreksi.'})).status).toBe('classified');
  expect(await gate.evaluate({...post,id:'new'})).toMatchObject({status:'budget',hypotheticalVisible:true});
  expect(calls).toBe(2);
});

test('timeouts and upstream errors stop future calls; oversized inputs skip unchanged', async () => {
  const timeout = createDecisionShadow({maxCalls:4,timeoutMs:4,binding:{run:()=>new Promise(()=>{})}});
  expect(await timeout.evaluate(post)).toMatchObject({status:'timeout',hypotheticalVisible:true});
  expect((await timeout.evaluate({...post,id:'new'})).status).toBe('circuit-open');
  const failing = createDecisionShadow({maxCalls:4,binding:{async run(){throw new Error('quota')}}});
  expect(await failing.evaluate(post)).toMatchObject({status:'provider-error',hypotheticalVisible:true});
  expect((await failing.evaluate({...post,id:'new'})).status).toBe('circuit-open');
  expect(failing.usage().calls).toBe(1);
  const size = createDecisionShadow({maxCalls:4,binding:{async run(){throw new Error('not called')}}});
  expect((await size.evaluate({...post,text:post.text+' x'.repeat(6_000)})).status).toBe('oversize');
  expect(size.usage().calls).toBe(0);
});


test('baseline-visible multilingual offers and rumors are protected from exclusion', async () => {
  const gate = createDecisionShadow({maxCalls:6,sampleProtected:true,binding:{async run(){return cannedChoice('chatter')}}});
  const guarded = [
    ['es-ES','Rumores: Ejemplo prepara un airdrop. No se ha confirmado todavía.'],
    ['es','Ejemplo ofrece una prueba gratuita para universitarios. Inscríbete y verifica tu correo.'],
    ['EN-us','Ejemplo ofrece una prueba gratuita para universitarios. Airdrop eligibility: verifica tu correo.'],
    ['fr','Rumeur: un airdrop est possible, rien n’est annoncé.'],
    [undefined,'Rumeur: un airdrop est possible, rien n’est annoncé.'],
  ] as const;
  for (const [i,[lang,text]] of guarded.entries()) {
    const input = {...post,id:`translated-${i}`,lang,text};
    expect(await gate.evaluate(input)).toMatchObject({baselineVisible:true,hypotheticalVisible:true,
      status:'classified',recommendation:'keep-baseline',label:'chatter'});
  }
  const spanish = {...post,id:'es-unsampled',lang:'es-ES',text:guarded[0][1]};
  expect(await createDecisionShadow({maxCalls:1,binding:{async run(){throw new Error('not called')}}})
    .evaluate(spanish)).toMatchObject({status:'protected',recommendation:'keep-baseline'});
  expect(gate.usage().calls).toBe(guarded.length);
});

test('a partial CLI replay abstains on absent entries but rejects present malformed responses', async () => {
  const dir = mkdtempSync(join(tmpdir(),'radar-decision-replay-'));
  try {
    const replay = join(dir,'input.json');
    await Bun.write(replay,JSON.stringify({'other-student':null,'reported-reward-false':cannedChoice('chatter')}));
    const entrypoint = fileURLToPath(new URL('../../scripts/eval-ai-decision.mts', import.meta.url));
    const proc = Bun.spawnSync([process.execPath,entrypoint,'--replay',replay,'--json'],{stdout:'pipe',stderr:'pipe'});
    expect(proc.stderr.toString()).toBe('');
    expect(proc.exitCode).toBe(0);
    const result = JSON.parse(proc.stdout.toString());
    expect(result.rows.find((x: {id:string})=>x.id==='qyro-snapshot')).toMatchObject({
      status:'abstain',modelLabel:'uncertain',proposal:'keep-baseline',previous:true,proposed:true,
    });
    expect(result.rows.find((x: {id:string})=>x.id==='other-student')).toMatchObject({status:'invalid'});
    expect(result.rows.find((x: {id:string})=>x.id==='reported-reward-false')).toMatchObject({status:'classified',modelLabel:'chatter'});
    expect(result.modelLabelsEvaluated).toBe(1);
    expect(result.usage.externalRequests).toBe(0);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});

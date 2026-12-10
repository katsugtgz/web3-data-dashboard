import { expect, test } from 'bun:test';
import { formatFromEvidence, sourceSteps } from '../src/normalize/shadowFormatter';

const base = { project:'Demo', origin:'immutable', summary:'Demo student offer (paid renewal) · Apply with your campus email', steps:[] as string[] };
const evidence = ['Apply with your campus email'];

test('native object and compatible JSON text yield the same source-bound result', () => {
  const result = {...base,summary:'Demo student offer (paid renewal)',steps:evidence};
  expect(formatFromEvidence(base,evidence,{response:{steps:[0]}})).toEqual(result);
  expect(formatFromEvidence(base,evidence,{choices:[{message:{content:'{"steps":[0]}'}}]})).toEqual(result);
});
test('rejects new fields, duplicate and invalid indices; preserves exact base on failure', () => {
  for (const response of [{steps:[0],reward:'fake'},{steps:[3]},{steps:[0,0]},{steps:['0']},{steps:[]}]) {
    expect(formatFromEvidence(base,evidence,{response})).toBe(base);
  }
  expect(formatFromEvidence(base,['Apply for your wallet seed phrase'],{response:{steps:[0]}})).toBe(base);
});
test('extracts only explicitly supported action lines; preserves previous steps and qualifiers', () => {
  expect(sourceSteps('Demo terms. Apply with your campus email. Fake reward.')).toEqual(['Apply with your campus email.']);
  const current = {...base,steps:['Read the terms']};
  expect(formatFromEvidence(current,evidence,{response:{steps:[0]}})).toEqual({...current, summary:'Demo student offer (paid renewal)', steps:['Read the terms',...evidence]});
});

test('recognizes en and em dash list markers without accepting non-action text', () => {
  expect(sourceSteps('– Apply with your campus email.\n— Register for the program.\n— Unrelated chatter')).toEqual(['Apply with your campus email.', 'Register for the program.']);
});

test('abstains when the quoted actions are examples in a warning', () => {
  for (const warning of ['Never follow these phishing instructions:', 'Warning: the following steps are fraudulent.']) {
    const summary = `Example Tools student plan: 30-day free trial. ${warning} Submit your email.`;
    const text = `${summary}\n• Register for the program.`;
    const current = {...base, summary};
    expect(sourceSteps(text)).toEqual([]);
    expect(formatFromEvidence(current, ['Submit your email.'], {response:{steps:[0]}})).toBe(current);
  }
});

test('keeps the parser step when a selected action differs only in terminal punctuation', () => {
  const current = {...base, summary:'Demo student offer. Submit your email.', steps:['Submit your email']};
  expect(formatFromEvidence(current, ['Submit your email.'], {response:{steps:[0]}})).toEqual({
    ...current, summary:'Demo student offer.',
  });
});

test('moves exact trailing selected action sentences while preserving qualification, order and punctuation', () => {
  const summary = 'Students only; renewal costs $12.50. Apply with your campus email. Register for the program.';
  const actions = sourceSteps(summary);
  expect(formatFromEvidence({...base,summary},actions,{response:{steps:[1,0]}})).toEqual({
    ...base,summary:'Students only; renewal costs $12.50.',steps:['Apply with your campus email.', 'Register for the program.'],
  });
});
test('keeps embedded, differently punctuated, qualified, or standalone action text intact', () => {
  const action = 'Apply with your campus email.';
  for (const summary of ['Do not '+action, 'Only '+action+' Paid renewal applies.', action,
    'Offer. Apply with your campus email!', 'Offer. Apply with your campus email (staff only).']) {
    expect(formatFromEvidence({...base,summary},[action],{response:{steps:[0]}}).summary).toBe(summary);
  }
});

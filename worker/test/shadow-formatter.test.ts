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
  expect(formatFromEvidence(current,evidence,{response:{steps:[0]}}).steps).toEqual(['Read the terms',...evidence]);
});

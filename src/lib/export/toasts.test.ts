import { describe, expect, test } from 'bun:test';
import { exportFailureToast, restoreToast } from './toasts';

describe('exportFailureToast', () => {
  test('returns scope guidance for file export failures', () => {
    expect(exportFailureToast('file')).toEqual({
      message: 'Export failed. Try a smaller scope.',
      tone: 'warn',
    });
  });

  test('returns clipboard guidance when browser blocks clipboard access', () => {
    expect(exportFailureToast('clipboard')).toEqual({
      message: 'Copy failed. The browser blocked clipboard access. Download the file instead.',
      tone: 'warn',
    });
  });
});

describe('restoreToast', () => {
  test('reports full restore as ok when nothing is skipped', () => {
    expect(restoreToast(5, 'merge', 0)).toEqual({
      message: 'Restored 5 entries (merge).',
      tone: 'ok',
    });
    expect(restoreToast(3, 'replace', 0)).toEqual({
      message: 'Restored 3 entries (replace).',
      tone: 'ok',
    });
  });

  test('reports partial restore as warn with restored and skipped counts', () => {
    expect(restoreToast(10, 'merge', 3)).toEqual({
      message: 'Restored 7 of 10 entries (merge). 3 skipped because the tracker is at its entry limit.',
      tone: 'warn',
    });
  });

  test('reports zero restored when all entries are skipped', () => {
    expect(restoreToast(4, 'replace', 4)).toEqual({
      message: 'Restored 0 of 4 entries (replace). 4 skipped because the tracker is at its entry limit.',
      tone: 'warn',
    });
  });

  test('clamps restored count at zero if skipped exceeds total', () => {
    expect(restoreToast(2, 'merge', 5)).toEqual({
      message: 'Restored 0 of 2 entries (merge). 5 skipped because the tracker is at its entry limit.',
      tone: 'warn',
    });
  });
});

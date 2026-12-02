import * as React from 'react';
import type { ReactNode } from 'react';
import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import * as exportModel from '../lib/export/model';
import { ExportModal, ReplaceConfirm, type ExportModalProps } from './ExportModal';
import { exportFailureToast, restoreToast } from '../lib/export/toasts';

const noop = () => {};
const emptyBackup = { schema: 'web3-radar-tracker-v1' as const, exportedAt: '', entries: [] };

const renderModal = (over: Partial<ExportModalProps> = {}) =>
  renderToStaticMarkup(
    <ExportModal
      open
      onClose={noop}
      entries={[]}
      cards={[]}
      drops={[]}
      toast={noop}
      onExportBackup={() => emptyBackup}
      onImportBackup={() => 0}
      {...over}
    />,
  );

const RISK_LABEL = 'Include RISK-flagged catalog items';

// Counts renders that build the export dataset during render.
const datasetBuilds = { count: 0 };
const realBuildDataset = exportModel.buildDataset;
mock.module('../lib/export/model', () => ({
  ...exportModel,
  buildDataset: (input: exportModel.BuildDatasetInput) => {
    datasetBuilds.count += 1;
    return realBuildDataset(input);
  },
}));

type AnyProps = Record<string, any>;

interface RenderedElement {
  type: string;
  props: AnyProps;
  text: string;
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<AnyProps>(node)) return textOf(node.props.children);
  return '';
}

/**
 * Minimal hook + effect runner for interactive ExportModal tests without a DOM.
 * Gives each rendered function component its own hook slot store, runs changed
 * effects after render, and wires element ref objects to focus-recording stubs.
 */
function createInteractiveModal(props: ExportModalProps) {
  const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const stores = new Map<Function, unknown[]>();
  const pendingEffects: { slots: unknown[]; index: number; fn: () => void | (() => void); deps?: readonly unknown[] }[] = [];
  const focused: string[] = [];

  const same = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

  function renderComponent(comp: (p: AnyProps) => ReactNode, compProps: AnyProps): ReactNode {
    let slots = stores.get(comp);
    if (!slots) {
      slots = [];
      stores.set(comp, slots);
    }
    const targetSlots = slots;
    let cursor = 0;
    const memo = (fn: () => unknown, deps: readonly unknown[]) => {
      const i = cursor++;
      const prev = targetSlots[i] as { deps: readonly unknown[]; value: unknown } | undefined;
      if (!prev || !same(prev.deps, deps)) targetSlots[i] = { deps, value: fn() };
      return (targetSlots[i] as { value: unknown }).value;
    };
    const dispatcher = {
      useState(init: unknown) {
        const i = cursor++;
        if (!(i in targetSlots)) targetSlots[i] = typeof init === 'function' ? (init as () => unknown)() : init;
        return [
          targetSlots[i],
          (next: unknown) => {
            targetSlots[i] = typeof next === 'function' ? (next as (v: unknown) => unknown)(targetSlots[i]) : next;
          },
        ];
      },
      useRef(init: unknown) {
        const i = cursor++;
        return (targetSlots[i] ??= { current: init });
      },
      useMemo: memo,
      useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
      useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
        const i = cursor++;
        const prev = targetSlots[i] as { deps?: readonly unknown[]; cleanup?: void | (() => void) } | undefined;
        if (!prev || !deps || !prev.deps || !same(prev.deps, deps)) {
          pendingEffects.push({ slots: targetSlots, index: i, fn, deps });
        }
      },
    };
    const prev = internals.H;
    internals.H = dispatcher;
    try {
      return comp(compProps);
    } finally {
      internals.H = prev;
    }
  }

  let activeRefs = new Set<{ current: unknown }>();
  let mountedComps = new Set<Function>();
  let elements: RenderedElement[] = [];

  const collect = (
    node: ReactNode,
    nextRefs: Set<{ current: unknown }>,
    nextComps: Set<Function>,
    out: RenderedElement[],
  ) => {
    if (Array.isArray(node)) {
      node.forEach(child => collect(child, nextRefs, nextComps, out));
      return;
    }
    if (!React.isValidElement<AnyProps>(node)) return;
    const { type, props: elProps } = node;
    if (typeof type === 'function') {
      if (type.name === 'ModalDrawer' && typeof elProps.children === 'function') {
        collect(elProps.children(noop), nextRefs, nextComps, out);
      } else if (type.name === 'CopyStatusBanner') {
        return;
      } else {
        nextComps.add(type);
        collect(renderComponent(type as (p: AnyProps) => ReactNode, elProps), nextRefs, nextComps, out);
      }
      return;
    }
    if (typeof type === 'string') {
      const label = type === 'textarea' ? 'textarea' : textOf(elProps.children).trim();
      out.push({ type, props: elProps, text: label });
      if (elProps.ref && typeof elProps.ref === 'object' && 'current' in elProps.ref) {
        const refObj = elProps.ref as { current: unknown };
        nextRefs.add(refObj);
        refObj.current = {
          disabled: Boolean(elProps.disabled),
          focus: () => {
            focused.push(`${type}:${label}`);
          },
        };
      }
      collect(elProps.children, nextRefs, nextComps, out);
      return;
    }
    collect(elProps.children, nextRefs, nextComps, out);
  };

  const render = () => {
    pendingEffects.length = 0;
    const nextRefs = new Set<{ current: unknown }>();
    const nextComps = new Set<Function>([ExportModal]);
    const nextElements: RenderedElement[] = [];
    const tree = renderComponent(ExportModal as (p: AnyProps) => ReactNode, props);
    collect(tree, nextRefs, nextComps, nextElements);
    for (const oldComp of mountedComps) {
      if (!nextComps.has(oldComp)) stores.delete(oldComp);
    }
    mountedComps = nextComps;
    for (const oldRef of activeRefs) {
      if (!nextRefs.has(oldRef)) oldRef.current = null;
    }
    activeRefs = nextRefs;
    elements = nextElements;
    for (const effect of pendingEffects) {
      const prevSlot = effect.slots[effect.index] as { cleanup?: void | (() => void) } | undefined;
      prevSlot?.cleanup?.();
      const cleanup = effect.fn();
      effect.slots[effect.index] = { deps: effect.deps, cleanup };
    }
    return elements;
  };

  const find = (pred: (el: RenderedElement) => boolean) => {
    const found = elements.find(pred);
    if (!found) throw new Error('expected element not found');
    return found;
  };

  return { render, find, focused };
}

describe('export failure toast', () => {
  test('a failed export is a warning, not a success toast', () => {
    expect(exportFailureToast('file')).toEqual({ message: 'Export failed. Try a smaller scope.', tone: 'warn' });
  });

  test('a clipboard failure gets its own message without the smaller-scope advice', () => {
    const toast = exportFailureToast('clipboard');
    expect(toast.tone).toBe('warn');
    expect(toast.message).not.toContain('smaller scope');
    expect(toast.message).not.toBe(exportFailureToast('file').message);
  });
});

describe('replace restore confirmation', () => {
  test('states what replace deletes and how many entries the backup brings, with a way back', () => {
    const html = renderToStaticMarkup(
      <ReplaceConfirm trackedCount={3} backupCount={5} onConfirm={noop} onCancel={noop} />,
    );
    expect(html).toContain('Replace deletes all 3 tracked projects and their checklists.');
    expect(html).toContain('It restores 5 entries from the backup.');
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('>Replace everything<');
    expect(html).toContain('>Cancel<');
  });

  test('returns focus to the Restore button on cancel and to the textarea after confirming replace', async () => {
    const validBackupJson = JSON.stringify({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-01-01T00:00:00.000Z',
      entries: [],
    });

    const cancelFlow = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'button' && el.text === 'Replace').props.onClick();
    cancelFlow.render();
    await cancelFlow.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    cancelFlow.render();
    cancelFlow.find(el => el.type === 'button' && el.text === 'Cancel').props.onClick();
    cancelFlow.render();
    expect(cancelFlow.focused).toEqual(['button:Cancel', 'button:Restore']);

    const confirmFlow = createInteractiveModal({
      open: true,
      onClose: noop,
      entries: [],
      cards: [],
      drops: [],
      initialTab: 'backup',
      toast: noop,
      onExportBackup: () => emptyBackup,
      onImportBackup: () => 0,
    });
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'textarea').props.onChange({ target: { value: validBackupJson } });
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'button' && el.text === 'Replace').props.onClick();
    confirmFlow.render();
    await confirmFlow.find(el => el.type === 'button' && el.text === 'Restore').props.onClick();
    confirmFlow.render();
    confirmFlow.find(el => el.type === 'button' && el.text === 'Replace everything').props.onClick();
    confirmFlow.render();
    expect(confirmFlow.focused).toEqual(['button:Cancel', 'textarea:textarea']);
  });
});

describe('export scope options', () => {
  test('the RISK checkbox shows only for catalog scopes, where it filters rows', () => {
    expect(renderModal({ initialScope: 'tracked' })).not.toContain(RISK_LABEL);
    expect(renderModal({ initialScope: 'filtered' })).toContain(RISK_LABEL);
    expect(renderModal({ initialScope: 'all' })).toContain(RISK_LABEL);
  });

  test('a tracked-scope render does not build the catalog dataset for the risk note', () => {
    datasetBuilds.count = 0;
    renderModal({ initialScope: 'tracked' });
    expect(datasetBuilds.count).toBe(0);
    renderModal({ initialScope: 'all' });
    expect(datasetBuilds.count).toBe(1);
  });

  test('omits Current view and falls back to Tracked when hasCurrentView is false', () => {
    expect(renderModal()).toContain('>Current view<');

    datasetBuilds.count = 0;
    const html = renderModal({ hasCurrentView: false, initialScope: 'filtered' });
    expect(html).not.toContain('Current view');
    expect(html).not.toContain(RISK_LABEL);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Tracked \(0\)<\/button>/);
    expect(datasetBuilds.count).toBe(0);

    const allHtml = renderModal({ hasCurrentView: false, initialScope: 'all' });
    expect(allHtml).not.toContain('Current view');
    expect(allHtml).toContain(RISK_LABEL);
    expect(allHtml).toMatch(/aria-pressed="true"[^>]*>All loaded<\/button>/);
  });
});

describe('export status banner inside modal', () => {
  test('renders ok and warn export status messages inside the dialog body', () => {
    const okHtml = renderModal({ status: { message: 'Excel workbook downloaded.', tone: 'ok' } });
    expect(okHtml).toContain('copy-status-ok');
    expect(okHtml).toContain('Excel workbook downloaded.');

    const warnHtml = renderModal({ status: { message: 'Export failed. Try a smaller scope.', tone: 'warn' } });
    expect(warnHtml).toContain('copy-status-warn');
    expect(warnHtml).toContain('Export failed. Try a smaller scope.');

    const emptyHtml = renderModal({ status: null });
    expect(emptyHtml).not.toContain('copy-status-ok');
    expect(emptyHtml).not.toContain('copy-status-warn');
  });
});

describe('export dialog tabs', () => {
  test('opens on the Excel / Sheets tab by default and on the backup tab on request', () => {
    const sheets = renderModal();
    expect(sheets).toContain('Download styled .xlsx');
    expect(sheets).not.toContain('Download JSON backup');
    const backup = renderModal({ initialTab: 'backup' });
    expect(backup).toContain('Download JSON backup');
    expect(backup).not.toContain('Download styled .xlsx');
  });
});

describe('restore toast', () => {
  test('confirms the restored count and mode', () => {
    expect(restoreToast(5, 'merge', 0)).toEqual({ message: 'Restored 5 entries (merge).', tone: 'ok' });
  });

  test('warns when the tracker skipped entries at its limit', () => {
    expect(restoreToast(5, 'replace', 2)).toEqual({
      message: 'Restored 3 of 5 entries (replace). 2 skipped because the tracker is at its entry limit.',
      tone: 'warn',
    });
  });
});

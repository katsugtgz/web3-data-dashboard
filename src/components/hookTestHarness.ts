import * as React from 'react';
import type { ReactNode } from 'react';

type AnyProps = Record<string, any>;
type Cleanup = void | (() => void);

interface EffectSlot {
  kind: 'effect';
  deps?: readonly unknown[];
  cleanup?: Cleanup;
}

interface PendingEffect {
  slots: unknown[];
  index: number;
  fn: () => Cleanup;
  deps?: readonly unknown[];
}

export interface RenderedElement {
  type: string;
  props: AnyProps;
  text: string;
}

export interface TreeRenderOptions {
  /** Component names to skip recursing into. */
  skipComponents?: readonly string[];
  /** Component names whose `children` render-prop should be invoked with a noop. */
  unwrapRenderProp?: readonly string[];
}

const sameDeps = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/** Plain text content of a React element tree. */
export function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<AnyProps>(node)) return textOf(node.props.children);
  return '';
}

function getInternals(): { H: unknown } {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE?: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  if (!internals) throw new Error('React client internals unavailable in test environment');
  return internals;
}

function runSlotCleanups(slots: readonly unknown[]): void {
  for (const slot of slots) {
    if (slot && typeof slot === 'object' && (slot as EffectSlot).kind === 'effect') {
      const effectSlot = slot as EffectSlot;
      if (typeof effectSlot.cleanup === 'function') {
        effectSlot.cleanup();
        effectSlot.cleanup = undefined;
      }
    }
  }
}

/**
 * Shared hook/effect runner for component and hook tests without a DOM runtime.
 * Isolates React's internal dispatcher shim to one module and runs effect
 * cleanups whenever a component unmounts or `unmount()` is called.
 */
export function createHookHarness() {
  const stores = new Map<object, unknown[]>();
  const singleKey = {};
  const pendingEffects: PendingEffect[] = [];
  let mountedComps = new Set<object>();
  let activeRefs = new Set<{ current: unknown }>();
  const focused: string[] = [];

  function runWithSlots<T>(key: object, fn: () => T): T {
    let slots = stores.get(key);
    if (!slots) {
      slots = [];
      stores.set(key, slots);
    }
    const target = slots;
    let cursor = 0;

    const memo = (factory: () => unknown, deps: readonly unknown[]) => {
      const i = cursor++;
      const prev = target[i] as { deps: readonly unknown[]; value: unknown } | undefined;
      if (!prev || !sameDeps(prev.deps, deps)) target[i] = { deps, value: factory() };
      return (target[i] as { value: unknown }).value;
    };

    const dispatcher = {
      useState(init: unknown) {
        const i = cursor++;
        if (!(i in target)) target[i] = typeof init === 'function' ? (init as () => unknown)() : init;
        return [
          target[i],
          (next: unknown) => {
            target[i] = typeof next === 'function' ? (next as (v: unknown) => unknown)(target[i]) : next;
          },
        ];
      },
      useRef(init: unknown) {
        const i = cursor++;
        return (target[i] ??= { current: init });
      },
      useMemo: memo,
      useCallback: (cb: unknown, deps: readonly unknown[]) => memo(() => cb, deps),
      useEffectEvent: (cb: unknown) => cb,
      useEffect(effect: () => Cleanup, deps?: readonly unknown[]) {
        const i = cursor++;
        const prev = target[i] as EffectSlot | undefined;
        if (!prev || !deps || !prev.deps || !sameDeps(prev.deps, deps)) {
          pendingEffects.push({ slots: target, index: i, fn: effect, deps });
        }
      },
    };

    const internals = getInternals();
    const prev = internals.H;
    internals.H = dispatcher;
    try {
      return fn();
    } finally {
      internals.H = prev;
    }
  }

  function flushEffects(): { cleanupsRegistered: number } {
    let cleanupsRegistered = 0;
    const queued = pendingEffects.splice(0, pendingEffects.length);
    for (const effect of queued) {
      const prevSlot = effect.slots[effect.index] as EffectSlot | undefined;
      if (typeof prevSlot?.cleanup === 'function') prevSlot.cleanup();
      const cleanup = effect.fn();
      if (typeof cleanup === 'function') cleanupsRegistered += 1;
      effect.slots[effect.index] = { kind: 'effect', deps: effect.deps, cleanup } satisfies EffectSlot;
    }
    return { cleanupsRegistered };
  }

  /** Runs a single hook or component function once, flushing any changed effects. */
  function render<T>(fn: () => T): T {
    pendingEffects.length = 0;
    mountedComps.add(singleKey);
    const result = runWithSlots(singleKey, fn);
    flushEffects();
    return result;
  }

  /** Runs a single component function and returns both its output and whether its effects armed a cleanup. */
  function renderWithEffectInfo<T>(fn: () => T): { result: T; cleanupsRegistered: number } {
    pendingEffects.length = 0;
    mountedComps.add(singleKey);
    const result = runWithSlots(singleKey, fn);
    const { cleanupsRegistered } = flushEffects();
    return { result, cleanupsRegistered };
  }

  /** Renders a component tree with per-component hook stores, ref focus stubs, and unmount cleanups. */
  function renderTree<P extends AnyProps>(
    rootComp: (props: P) => ReactNode,
    rootProps: P,
    options: TreeRenderOptions = {},
  ): { elements: RenderedElement[]; find: (pred: (el: RenderedElement) => boolean) => RenderedElement } {
    pendingEffects.length = 0;
    const skip = new Set(options.skipComponents ?? []);
    const unwrap = new Set(options.unwrapRenderProp ?? []);
    const nextRefs = new Set<{ current: unknown }>();
    const nextComps = new Set<object>([rootComp]);
    const elements: RenderedElement[] = [];

    const collect = (node: ReactNode) => {
      if (Array.isArray(node)) {
        node.forEach(collect);
        return;
      }
      if (!React.isValidElement<AnyProps>(node)) return;
      const { type, props: elProps } = node;
      if (typeof type === 'function') {
        if (unwrap.has(type.name) && typeof elProps.children === 'function') {
          collect(elProps.children(() => {}));
        } else if (!skip.has(type.name)) {
          nextComps.add(type);
          collect(runWithSlots(type, () => (type as (p: AnyProps) => ReactNode)(elProps)));
        }
        return;
      }
      if (typeof type === 'string') {
        const label = type === 'textarea' ? 'textarea' : textOf(elProps.children).trim();
        elements.push({ type, props: elProps, text: label });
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
        collect(elProps.children);
        return;
      }
      collect(elProps.children);
    };

    collect(runWithSlots(rootComp, () => rootComp(rootProps)));

    for (const oldComp of mountedComps) {
      if (!nextComps.has(oldComp)) {
        const oldSlots = stores.get(oldComp);
        if (oldSlots) runSlotCleanups(oldSlots);
        stores.delete(oldComp);
      }
    }
    mountedComps = nextComps;
    for (const oldRef of activeRefs) {
      if (!nextRefs.has(oldRef)) oldRef.current = null;
    }
    activeRefs = nextRefs;
    flushEffects();

    const find = (pred: (el: RenderedElement) => boolean) => {
      const found = elements.find(pred);
      if (!found) throw new Error('expected element not found');
      return found;
    };
    return { elements, find };
  }

  /** Runs all pending/active effect cleanups and resets hook state. */
  function unmount(): void {
    for (const slots of stores.values()) runSlotCleanups(slots);
    stores.clear();
    mountedComps.clear();
    for (const ref of activeRefs) ref.current = null;
    activeRefs.clear();
    pendingEffects.length = 0;
  }

  return { render, renderWithEffectInfo, renderTree, unmount, focused };
}

/** Props of every host element in tree order, expanding plain function components. */
export function hostProps(node: ReactNode, out: AnyProps[] = []): AnyProps[] {
  if (Array.isArray(node)) node.forEach(child => hostProps(child, out));
  else if (React.isValidElement<AnyProps>(node)) {
    const { type, props } = node;
    if (typeof type === 'function') hostProps((type as (p: AnyProps) => ReactNode)(props), out);
    else {
      out.push(props);
      hostProps(props.children, out);
    }
  }
  return out;
}

/** Props of the first host element matching `pick`; throws when it is not rendered. */
export function firstProps(node: ReactNode, pick: (p: AnyProps) => boolean): AnyProps {
  const found = hostProps(node).find(pick);
  if (!found) throw new Error('element not rendered');
  return found;
}

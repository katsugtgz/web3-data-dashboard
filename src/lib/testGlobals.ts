/**
 * Saves and restores globals under test. Bun's `Object.defineProperty` leaves a
 * property readonly unless `writable` is set, which then breaks every later
 * test that assigns to it, so always go through these helpers.
 */

type GlobalKey =
  | 'window'
  | 'document'
  | 'navigator'
  | 'localStorage'
  | 'crypto'
  | 'history'
  | 'fetch'
  | 'requestAnimationFrame'
  | 'cancelAnimationFrame';

interface SavedGlobal {
  descriptor: PropertyDescriptor | undefined;
}

export type SavedGlobals = Record<string, SavedGlobal>;

/** Captures the current property descriptors so `restoreGlobal` can put them back. */
export function saveGlobals(keys: readonly GlobalKey[]): SavedGlobals {
  const saved: SavedGlobals = {};
  for (const key of keys) saved[key] = { descriptor: Object.getOwnPropertyDescriptor(globalThis, key) };
  return saved;
}

/** Defines a writable, configurable override on `globalThis`. */
export function setGlobal(key: GlobalKey, value: unknown): void {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

/** Restores the descriptor captured by `saveGlobals`, deleting when it was absent. */
export function restoreGlobal(key: GlobalKey, saved: SavedGlobal): void {
  if (saved.descriptor === undefined) {
    delete (globalThis as Record<string, unknown>)[key];
    return;
  }
  Object.defineProperty(globalThis, key, saved.descriptor);
}

/** Restores every key captured in one `saveGlobals` call. */
export function restoreGlobals(saved: SavedGlobals): void {
  for (const [key, entry] of Object.entries(saved)) restoreGlobal(key as GlobalKey, entry);
}

import { parseIceRootTestnetSnapshot, type IceRootTestnetSnapshot } from './iceRoot';
import { parseZenithTestnetSnapshot, type ZenithTestnetSnapshot } from './zenith';

export interface TestnetSample<T> {
  snapshot: T | null;
  refreshFailed: boolean;
  lastAttemptAt: number | null;
}
export interface TestnetStatus {
  zenith: TestnetSample<ZenithTestnetSnapshot>;
  iceroot: TestnetSample<IceRootTestnetSnapshot>;
}
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
export function parseTestnetStatus(raw: unknown): TestnetStatus {
  function lane<T>(value: unknown, parse: (raw: unknown) => T | null): TestnetSample<T> {
    if (!object(value) || typeof value.refreshFailed !== 'boolean') return { snapshot: null, refreshFailed: true, lastAttemptAt: null };
    const snapshot = parse(value.snapshot);
    const stamp = value.lastAttemptAt;
    const lastAttemptAt = typeof stamp === 'number' && Number.isSafeInteger(stamp) && stamp >= Date.UTC(2026, 11, 11) && stamp <= 8.64e15 ? stamp : null;
    return { snapshot, lastAttemptAt, refreshFailed: value.refreshFailed || (value.snapshot !== null && snapshot === null) };
  }
  const obj = object(raw) ? raw : {};
  return { zenith: lane(obj.zenith, parseZenithTestnetSnapshot), iceroot: lane(obj.iceroot, parseIceRootTestnetSnapshot) };
}

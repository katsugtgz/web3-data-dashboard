import { describe, expect, test } from 'bun:test';
import { buildZip, crc32, utf8 } from './zip';

// DOS date word: bits 15-9 year offset from 1980, 8-5 month, 4-0 day.
function dosDate(bytes: Uint8Array, offset: number): { year: number; month: number; day: number } {
  const word = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
  return { year: 1980 + (word >>> 9), month: (word >>> 5) & 0x0f, day: word & 0x1f };
}

// DOS time word: bits 15-11 hours, 10-5 minutes, 4-0 two-second ticks.
function dosTime(bytes: Uint8Array, offset: number): { hours: number; minutes: number; seconds: number } {
  const word = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
  return { hours: word >>> 11, minutes: (word >>> 5) & 0x3f, seconds: (word & 0x1f) * 2 };
}

const entry = { path: 'a.txt', data: utf8('a') };

describe('buildZip modified time', () => {
  test('a pre-1980 date is stamped 1980-01-01, not wrapped into a later year', () => {
    const bytes = buildZip([entry], new Date(0));
    expect(dosDate(bytes, 12)).toEqual({ year: 1980, month: 1, day: 1 });
    // Central directory follows the 30-byte local header, 5-byte name "a.txt", and 1 byte of data.
    expect(dosDate(bytes, 36 + 14)).toEqual({ year: 1980, month: 1, day: 1 });
  });

  test('an invalid date falls back to 1980-01-01', () => {
    const bytes = buildZip([entry], new Date(Number.NaN));
    expect(dosDate(bytes, 12)).toEqual({ year: 1980, month: 1, day: 1 });
  });

  test('a date after 2107 is clamped to 2107-12-31', () => {
    const bytes = buildZip([entry], new Date(Date.UTC(2150, 0, 1)));
    expect(dosDate(bytes, 12)).toEqual({ year: 2107, month: 12, day: 31 });
  });

  test('a date in range is stamped in UTC regardless of local timezone', () => {
    const bytes = buildZip([entry], new Date(Date.UTC(2026, 10, 1, 20, 35, 42)));
    expect(dosDate(bytes, 12)).toEqual({ year: 2026, month: 11, day: 1 });
    expect(dosTime(bytes, 10)).toEqual({ hours: 20, minutes: 35, seconds: 42 });
    expect(dosDate(bytes, 36 + 14)).toEqual({ year: 2026, month: 11, day: 1 });
    expect(dosTime(bytes, 36 + 12)).toEqual({ hours: 20, minutes: 35, seconds: 42 });
  });
});

describe('crc32', () => {
  test('matches the CRC-32 of "123456789"', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
  });
});

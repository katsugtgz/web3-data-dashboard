import { describe, expect, test } from 'bun:test';
import { isEndedDrop, resolveDeadline } from './deadline';

// A Friday.
const POSTED = Date.parse('2026-12-18T17:15:00Z');
const iso = (raw: string, posted: number | null = POSTED) => {
  const at = resolveDeadline(raw, posted);
  return at === null ? null : new Date(at).toISOString().slice(0, 16);
};

describe('resolveDeadline', () => {
  test('counts relative text from the post, not from now', () => {
    expect(iso('10 Hours')).toBe('2026-12-19T03:15');
    expect(iso('24h')).toBe('2026-12-19T17:15');
    expect(iso('1 DAY')).toBe('2026-12-19T17:15');
    expect(iso('Ends today')).toBe('2026-12-18T23:59');
    expect(iso('Closes tomorrow')).toBe('2026-12-19T23:59');
    expect(iso('Closes Friday')).toBe('2026-12-18T23:59');
    expect(iso('Until Sunday')).toBe('2026-12-20T23:59');
    expect(iso('Next Friday')).toBe('2026-12-25T23:59');
    expect(iso('End of month')).toBe('2026-12-31T23:59');
  });

  test('does not trust a year that ended long before the post', () => {
    expect(iso('Jan 23, 2025')).toBeNull();
    expect(iso('Dec 10, 2026')).toBe('2026-12-10T23:59');
  });

  test('ends a date with its day and finds the year from the post', () => {
    expect(iso('December 24th')).toBe('2026-12-24T23:59');
    expect(iso('31 December 2026')).toBe('2026-12-31T23:59');
    expect(iso('Jan 5')).toBe('2027-01-05T23:59');
    expect(iso('Feb 10, 2027', null)).toBe('2027-02-10T23:59');
    expect(iso('Dec 28', Date.parse('2027-01-03T00:00:00Z'))).toBe('2026-12-28T23:59');
    expect(iso('2026-12-04T14:00:00Z')).toBe('2026-12-04T14:00');
    expect(iso('2026-12-04T14:00:00+07:00')).toBe('2026-12-04T07:00');
  });

  test('quarters end with the quarter, or before it', () => {
    expect(iso('By Q2 2027')).toBe('2027-06-30T23:59');
    expect(iso('Before Q1 2027')).toBe('2026-12-31T23:59');
  });

  test('stays silent when the text does not give one end', () => {
    for (const raw of ['', 'TBA', 'few days', '30 days', 'Before this month', 'Feb 30, 2027', '2026-02-30']) {
      expect([raw, iso(raw)]).toEqual([raw, null]);
    }
    // Without a post time these could be any day.
    for (const raw of ['24 hours', 'tomorrow', 'Dec 22']) expect(iso(raw, null)).toBeNull();
    // Seven weeks ago or ten months ahead: both are plausible.
    expect(iso('Dec 31', Date.parse('2027-02-20T00:00:00Z'))).toBeNull();
  });
});

test('a drop has ended only when nothing newer was posted about it', () => {
  const deadlineAt = POSTED;
  expect(isEndedDrop({ deadlineAt, lastSeen: POSTED - 1 }, POSTED + 1)).toBe(true);
  expect(isEndedDrop({ deadlineAt, lastSeen: POSTED - 1 }, POSTED - 1)).toBe(false);
  expect(isEndedDrop({ deadlineAt, lastSeen: POSTED + 1 }, POSTED + 2)).toBe(false);
  expect(isEndedDrop({ lastSeen: 0 }, POSTED)).toBe(false);
});

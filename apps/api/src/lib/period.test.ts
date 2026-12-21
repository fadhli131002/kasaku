import { describe, expect, it } from 'vitest';
import { getPeriodMonthKeyForDate, getPeriodRangeForMonth } from './period.js';

describe('period calculator (PRD 6.14)', () => {
  it('handles standard calendar month (periodStartDay = 1)', () => {
    const r = getPeriodRangeForMonth('2026-02', 1);
    expect(r.startDate).toBe('2026-02-01');
    expect(r.endDate).toBe('2026-02-28');

    const leap = getPeriodRangeForMonth('2028-02', 1);
    expect(leap.endDate).toBe('2028-02-29');
  });

  it('handles payday period starting day 25 (May -> May 25 to June 24)', () => {
    const r = getPeriodRangeForMonth('2026-05', 25);
    expect(r.startDate).toBe('2026-05-25');
    expect(r.endDate).toBe('2026-06-24');
  });

  it('handles year rollover on December with periodStartDay = 25', () => {
    const r = getPeriodRangeForMonth('2026-12', 25);
    expect(r.startDate).toBe('2026-12-25');
    expect(r.endDate).toBe('2027-01-24');
  });

  it('maps a date to the right period monthKey', () => {
    expect(getPeriodMonthKeyForDate('2026-05-25', 25)).toBe('2026-05');
    expect(getPeriodMonthKeyForDate('2026-06-24', 25)).toBe('2026-05');
    expect(getPeriodMonthKeyForDate('2026-06-25', 25)).toBe('2026-06');
    expect(getPeriodMonthKeyForDate('2027-01-10', 25)).toBe('2026-12');
  });
});

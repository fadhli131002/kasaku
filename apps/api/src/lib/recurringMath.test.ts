import { describe, expect, it } from 'vitest';
import { advanceRecurringDate } from './recurringMath.js';

describe('recurring date advancement (FR-REC-03)', () => {
  it('advances daily and weekly accurately', () => {
    expect(advanceRecurringDate('2026-12-31', 'daily')).toBe('2027-01-01');
    expect(advanceRecurringDate('2026-12-28', 'weekly')).toBe('2027-01-04');
  });

  it('clamps monthly day 31 to last day of shorter months and restores 31 on 31-day months', () => {
    const feb = advanceRecurringDate('2026-01-31', 'monthly', 31);
    expect(feb).toBe('2026-02-28');

    const mar = advanceRecurringDate(feb, 'monthly', 31);
    expect(mar).toBe('2026-03-31');

    const apr = advanceRecurringDate(mar, 'monthly', 31);
    expect(apr).toBe('2026-04-30');

    const may = advanceRecurringDate(apr, 'monthly', 31);
    expect(may).toBe('2026-05-31');
  });

  it('handles leap year Feb 29 for yearly recurrence', () => {
    expect(advanceRecurringDate('2028-02-29', 'yearly', 29)).toBe('2029-02-28');
  });
});

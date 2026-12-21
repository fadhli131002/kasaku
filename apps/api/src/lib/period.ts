// WIB (UTC+7) date and custom monthly period calculator per PRD 6.14

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getTodayWibString(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateOnly(dateStr: string): Date {
  // Stored as UTC midnight for @db.Date
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateOnly(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export interface PeriodRange {
  monthKey: string; // YYYY-MM (named by start month per PRD 6.14)
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD inclusive
  startUtc: Date;
  endUtc: Date;
}

/**
 * Computes monthly period date range for a given YYYY-MM key and periodStartDay (1-28).
 * Example: periodStartDay=25, monthKey="2026-05" -> 2026-05-25 to 2026-06-24.
 * Example: periodStartDay=1, monthKey="2026-05" -> 2026-05-01 to 2026-05-31.
 */
export function getPeriodRangeForMonth(monthKey: string, periodStartDay: number): PeriodRange {
  const safeDay = Math.min(28, Math.max(1, Math.trunc(periodStartDay)));
  const [year, month] = monthKey.split('-').map(Number);

  const startUtc = new Date(Date.UTC(year, month - 1, safeDay));

  let endUtc: Date;
  if (safeDay === 1) {
    const lastDay = daysInMonth(year, month);
    endUtc = new Date(Date.UTC(year, month - 1, lastDay));
  } else {
    // Next month, day (safeDay - 1)
    const nextMonthYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    endUtc = new Date(Date.UTC(nextMonthYear, nextMonth - 1, safeDay - 1));
  }

  return {
    monthKey: `${year}-${String(month).padStart(2, '0')}`,
    startDate: formatDateOnly(startUtc),
    endDate: formatDateOnly(endUtc),
    startUtc,
    endUtc,
  };
}

/**
 * Determines which period monthKey a given YYYY-MM-DD date belongs to.
 */
export function getPeriodMonthKeyForDate(dateStr: string, periodStartDay: number): string {
  const safeDay = Math.min(28, Math.max(1, Math.trunc(periodStartDay)));
  const [year, month, day] = dateStr.split('-').map(Number);

  if (day >= safeDay) {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

export function getCurrentPeriodRange(periodStartDay: number, now: Date = new Date()): PeriodRange {
  const today = getTodayWibString(now);
  const monthKey = getPeriodMonthKeyForDate(today, periodStartDay);
  return getPeriodRangeForMonth(monthKey, periodStartDay);
}

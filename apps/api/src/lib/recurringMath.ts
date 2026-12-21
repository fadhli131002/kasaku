import { RecurringFrequency } from '@prisma/client';

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * FR-REC-03: Advances a recurring rule date.
 * For monthly/yearly rules, uses anchorDay (1..31) and clamps to last day of month
 * if that day does not exist (e.g., 31 -> Feb 28/29 -> Mar 31 -> Apr 30).
 */
export function advanceRecurringDate(
  currentDateStr: string,
  frequency: RecurringFrequency,
  anchorDay?: number
): string {
  const [y, m, d] = currentDateStr.split('-').map(Number);
  const effectiveAnchor = anchorDay ?? d;

  if (frequency === 'daily') {
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  if (frequency === 'monthly') {
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const maxD = daysInMonth(nextY, nextM);
    const clampedD = Math.min(effectiveAnchor, maxD);
    return `${nextY}-${pad2(nextM)}-${pad2(clampedD)}`;
  }

  // yearly
  const nextY = y + 1;
  const maxD = daysInMonth(nextY, m);
  const clampedD = Math.min(effectiveAnchor, maxD);
  return `${nextY}-${pad2(m)}-${pad2(clampedD)}`;
}

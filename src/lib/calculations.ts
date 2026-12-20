/**
 * calculations.ts — PURE payroll + attendance maths for Madrasa OS.
 *
 * No database, no I/O. Amounts are integer paisa (Rs * 100).
 */

/** Net pay = base − attendance deduction − advance deduction − other deductions. Never below zero. */
export function computeNetPay(input: {
  baseSalary: number;
  attendanceDeduction?: number;
  advanceDeduction?: number;
  otherDeduction?: number;
}): number {
  const net =
    input.baseSalary -
    (input.attendanceDeduction ?? 0) -
    (input.advanceDeduction ?? 0) -
    (input.otherDeduction ?? 0);
  return Math.max(0, net);
}

export interface AttendanceCounts {
  present: number;
  absent: number;
  leave: number;
  /** Half-days count as half a day attended, and half a day in the denominator. */
  halfDay: number;
}

/**
 * Attendance % — leave days are excluded entirely (neither for nor against).
 * Returns null when there are no counted days (e.g. all leave), so the UI
 * shows "—" instead of a misleading 0%.
 */
export function attendancePercentage(counts: AttendanceCounts): number | null {
  const attended = counts.present + counts.halfDay * 0.5;
  const total = counts.present + counts.absent + counts.halfDay;
  if (total === 0) return null;
  return Math.round((attended / total) * 1000) / 10;
}

/** Below-threshold flag: exactly at the threshold is NOT flagged (75% is passing). */
export function isAttendanceBelowThreshold(percentage: number | null, threshold = 75): boolean {
  if (percentage === null) return false;
  return percentage < threshold;
}

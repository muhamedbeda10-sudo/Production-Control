// A department's attendance figures as Shifts counts them. Pure: no database (lib/domain/attendanceFigures.test.ts).

/** A department's man-hours of the day: the present on the day shift, and
 *  the overtime — the people who stayed, each the overtime period of Settings. */
export function attendanceHours(a: { present: number; overtime: number }, shiftH: number, overtimeH: number): { hours: number; overtimeHours: number } {
  return { hours: Math.round(manHours(a, shiftH, overtimeH) * 10) / 10, overtimeHours: Math.round(a.overtime * overtimeH * 10) / 10 };
}

/** The man-hours of a department's row, unrounded (the one rule, #276): present × the shift + overtime people × the
 *  overtime period. Shifts, its history and Capacity's measured hours all count by it. */
export function manHours(a: { present: number; overtime: number }, shiftH: number, overtimeH: number): number {
  return a.present * shiftH + a.overtime * overtimeH;
}

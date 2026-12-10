// A department's attendance figures as Shifts counts them. Pure: no database (lib/domain/attendanceFigures.test.ts).

/** A department's man-hours of the day: the present on the day shift, and
 *  the overtime — the people who stayed, each the overtime period of Settings. */
export function attendanceHours(a: { present: number; overtime: number }, shiftH: number, overtimeH: number): { hours: number; overtimeHours: number } {
  const ot = a.overtime * overtimeH;
  return { hours: Math.round((a.present * shiftH + ot) * 10) / 10, overtimeHours: Math.round(ot * 10) / 10 };
}

// A department's attendance of a day as the Shifts tab types and checks it (man-power, present, absent, overtime), and
// the LV steps a person may record (the photo reader's rights). Was part of the daily report workbook's reader, which is
// gone (H5 S7). Pure: no database (lib/domain/attendanceFigures.test.ts).
import { LV_PRESS, type LvMakeStep } from "./lv";
import { isRosterDept, type RosterDept } from "./shifts";
import { WORKER_DEPT_LABEL } from "./workerSections";

/** The LV making steps, in the order they are done. */
export const DAILY_LV_STEPS = ["Punching", LV_PRESS, "Bending", "Painting"] as const satisfies readonly LvMakeStep[];

/** A department's attendance figures of a day. */
export interface AttendanceFigures {
  /** The roster department it is, or "" when the app keeps no attendance for it (LV welding). */
  dept: RosterDept | "";
  roster: number | null;
  present: number;
  absent: number | null;
  /** People on overtime. */
  overtime: number;
}

/** A roster department's name as the screens show it. */
export const attendanceDeptLabel = (d: string): string => (isRosterDept(d) ? WORKER_DEPT_LABEL[d] : d || "—");

/** A department's man-hours of the day: the present on the day shift, and
 *  the overtime — the people who stayed, each the overtime period of Settings. */
export function attendanceHours(a: Pick<AttendanceFigures, "present" | "overtime">, shiftH: number, overtimeH: number): { hours: number; overtimeHours: number } {
  const ot = a.overtime * overtimeH;
  return { hours: Math.round((a.present * shiftH + ot) * 10) / 10, overtimeHours: Math.round(ot * 10) / 10 };
}

/** The absent when the line does not say: the roster less the present. */
export const absentOf = (a: Pick<AttendanceFigures, "roster" | "present" | "absent">): number | null =>
  a.absent ?? (a.roster !== null ? Math.max(0, a.roster - a.present) : null);

/** A department's man-power on the Shifts tab — not typed there: the figure
 *  the day was recorded with (an earlier save, or its worker-by-worker rows), else the active workers registered in
 *  the department (Workers). Null when neither is known. */
export const dayManpower = (r: { source: string | null; roster: number | null; listed: number }): number | null =>
  r.source && r.roster !== null ? r.roster : r.listed > 0 ? r.listed : null;

/** Why a department's attendance cannot be saved — null when it can. `depts`: the roster departments this person records. */
export function attendanceIssue(a: AttendanceFigures, depts: readonly string[]): string | null {
  if (!a.dept) return "The app keeps no attendance for this department.";
  if (!depts.includes(a.dept)) return `You do not record ${attendanceDeptLabel(a.dept)}'s attendance.`;
  for (const n of [a.present, a.overtime, a.roster ?? 0, a.absent ?? 0]) if (!Number.isInteger(n) || n < 0 || n > 5000) return "Man-power, present, absent and overtime are whole numbers ≥ 0.";
  if (a.roster !== null && a.present > a.roster) return `${a.present} present is more than the ${a.roster} man-power.`;
  if (a.overtime > a.present) return `${a.overtime} on overtime is more than the ${a.present} present.`;
  return null;
}

/** A warning that does not stop the save: the roster does not add up. */
export function attendanceWarning(a: Pick<AttendanceFigures, "present" | "roster" | "absent">): string | null {
  if (a.roster !== null && a.absent !== null && a.present + a.absent !== a.roster) return `Present ${a.present} + absent ${a.absent} = ${a.present + a.absent}, not the roster's ${a.roster} — check the sheet.`;
  return null;
}

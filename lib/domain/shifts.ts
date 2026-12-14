import { WORKER_DEPT_LABEL } from "@/lib/domain/workerSections";

// The shift log's arithmetic — pure, so the day's totals can be tested
// without a database and recomputed in the browser as the supervisor types.
//
// A department's day is its workers: each present or not, on the day or
// night shift, with optional overtime on either shift, and on
// a machine where the department has machines. A worker with no record for
// a day remains unassigned until the supervisor records it. The master
// roster and the daily attendance are deliberately separate.

/** The shifts the plant runs. The CODE is what a day is recorded under and
 *  never changes; the HOURS behind it are the planner's to set (Settings), so
 *  a new roster does not rewrite history. */
export const SHIFTS = { S9: 8, S11: 8 } as const;
export type ShiftCode = keyof typeof SHIFTS;
export const SHIFT_CODES = Object.keys(SHIFTS) as ShiftCode[];
export const DEFAULT_SHIFT: ShiftCode = "S9";
/** The overtime the "+OT" button adds. */
export const DEFAULT_OVERTIME = 3;

/** What the two shifts are worth today, and the usual overtime; the plant's days off (`OFF_DAYS`). */
export interface ShiftHours {
  short: number;
  long: number;
  overtime: number;
  nightOvertime?: number;
  offDays: string;
}

/** The week as the off-days mask reads it (WORKDAY.INTL's, Monday first; ADR 0083). */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** The plant's days off when none is set: Friday (1 = off; the Settings column's default). */
export const DEFAULT_OFF_DAYS = "0000100";
export const DEFAULT_SHIFT_HOURS: ShiftHours = { short: SHIFTS.S9, long: SHIFTS.S11, overtime: DEFAULT_OVERTIME, nightOvertime: DEFAULT_OVERTIME, offDays: DEFAULT_OFF_DAYS };
/** A mask the plant can work by: seven 0 / 1, not every day off (the column's CHECK). */
export const isOffDays = (w: string): boolean => /^[01]{7}$/.test(w) && w !== "1111111";
/** The days a mask has off, by name. */
export const offDayNames = (mask: string): string[] => WEEKDAYS.filter((_, i) => mask[i] === "1");
/** The mask of the days named off. */
export const offDaysOf = (days: readonly string[]): string => WEEKDAYS.map((d) => (days.includes(d) ? "1" : "0")).join("");


export function isShiftCode(x: string): x is ShiftCode {
  return x in SHIFTS;
}

/** The transformer departments the shift log records, in shop-floor order —
 *  the ones the machines list knows. */
export const SHIFT_DEPTS = ["Cut", "Welding", "ShotBlast", "Painting"] as const;
export type ShiftDept = (typeof SHIFT_DEPTS)[number];
export function isShiftDept(x: string): x is ShiftDept {
  return (SHIFT_DEPTS as readonly string[]).includes(x);
}

/** Every department the ROSTER lists people for: the transformer four and
 *  the panels' three (the panels' welding left the app with its stage — its
 *  section stays on the workers list for the records, and keeps no shift
 *  record). A worker's day is recorded under the department his
 *  section rolls up to; the section itself is what the roster filters by. */
export const ROSTER_DEPTS = [...SHIFT_DEPTS, "Punching", "Bending", "PaintingLV"] as const;
export type RosterDept = (typeof ROSTER_DEPTS)[number];
export function isRosterDept(x: string): x is RosterDept {
  return (ROSTER_DEPTS as readonly string[]).includes(x);
}
export const ROSTER_DEPT_LINE: Record<RosterDept, "TR" | "LV"> = {
  Cut: "TR", Welding: "TR", ShotBlast: "TR", Painting: "TR",
  Punching: "LV", Bending: "LV", PaintingLV: "LV",
};

/** The work centres people are booked on: Fabrication's three — laser /
 *  punch, bending and fin folding — and one for each later stage. The hours
 *  a centre worked come from the shift log; what it earned, from the output. */
export const WORK_CENTRES = ["Cutting", "Bending", "Fins", "Welding", "ShotBlast", "Painting"] as const;
export type WorkCentre = (typeof WORK_CENTRES)[number];
export function isWorkCentre(x: string): x is WorkCentre {
  return (WORK_CENTRES as readonly string[]).includes(x);
}
export const WORK_CENTRE_LABEL: Record<WorkCentre, string> = {
  Cutting: "Laser / punch",
  Bending: "Bending",
  Fins: "Fin folding",
  Welding: "Welding",
  ShotBlast: "Shot blast",
  Painting: "Painting",
};
/** The centres of each transformer department, in shop-floor order. */
export const DEPT_CENTRES: Record<ShiftDept, readonly WorkCentre[]> = {
  Cut: ["Cutting", "Bending", "Fins"],
  Welding: ["Welding"],
  ShotBlast: ["ShotBlast"],
  Painting: ["Painting"],
};

/** Where each of Fabrication's machine centres books its hours and stops:
 *  the lasers on tubes and roll blanks cut like any laser. A machine centre
 *  added to CENTERS.Cut must be placed here. */
const CUT_MACHINE_CENTRE: Record<string, WorkCentre> = { Cutting: "Cutting", Tubes: "Cutting", RollBlank: "Cutting", Bending: "Bending", Fins: "Fins" };

/** The work centre a machine's hours and stops count at; outside
 *  Fabrication a line or a partition is its stage. */
export function machineWorkCentre(dept: string, center: string): WorkCentre | null {
  if (dept === "Cut") return CUT_MACHINE_CENTRE[center] ?? null;
  return isWorkCentre(dept) ? dept : null;
}

/** The centres a department books its workers to — only a department with
 *  more than one (Fabrication) asks; the others are their own centre. */
export function workerCentres(dept: string): readonly WorkCentre[] | null {
  return isShiftDept(dept) && DEPT_CENTRES[dept].length > 1 ? DEPT_CENTRES[dept] : null;
}

/** The centre a department's hours count at when it has only one. */
export function deptCentre(dept: string): WorkCentre | null {
  return isShiftDept(dept) && DEPT_CENTRES[dept].length === 1 ? DEPT_CENTRES[dept][0] : null;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Where a worker was on a day, as the supervisor picks it: one choice that
 *  says both whether he came and which shift — the day shift (S9) or the
 *  night shift (S11). "unset" is a worker the day has no record for yet. */
export type Attendance = "day" | "night" | "absent";
export const ATTENDANCE_LABEL: Record<Attendance, string> = { day: "Day", night: "Night", absent: "Absent" };

/** The attendance a worker's usual shift stands for. */
export const usualAttendance = (usual: ShiftCode): Exclude<Attendance, "absent"> => (usual === "S11" ? "night" : "day");
/** The other shift — a crew that swaps days for nights. */
export const otherShift = (shift: ShiftCode): ShiftCode => (shift === "S11" ? "S9" : "S11");
/** A stored shift code, or the day shift when it is not one. */
export const shiftCodeOr = (x: string | null | undefined): ShiftCode => (x && isShiftCode(x) ? x : DEFAULT_SHIFT);
/** The clock times each shift stands for, as the floor names them. */
export const ATTENDANCE_TIME: Record<Exclude<Attendance, "absent">, string> = { day: "07:00–16:00", night: "19:00–04:00" };

/** A department as the Shifts screen names it: a roster department by its
 *  label, anything else (a machine's own) as it is. */
export const rosterDeptName = (d: string): string => (isRosterDept(d) ? WORKER_DEPT_LABEL[d] : d);


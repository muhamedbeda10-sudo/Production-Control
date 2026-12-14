// The attendance section of the report: each department's heads per shift as the attendance rows give them (rows carried
// from the previous recorded day come in with the inputs, D127; Paper gaps counts them) (H5 S2).
import { num0, blank, eq, type Cell, type Grid } from "../values";
import { ATT_HEADS } from "../inputs/tables";
import type { InputRecords, TrackSettings } from "../inputs/tables";
import type { ReportDay, Shift } from "../types";
/** One department's heads on the report day (its shift, or both): Total = present + absent + vacation. */
export interface DeptAttendance { dept: Cell; total: number; present: number; absent: number; vacation: number; rental: number; overtime: number; leadman: number }
/** The attendance areas of the departments: TR (transformers) and LV (panels and meter boxes). */
export type AttArea = "TR" | "LV";

export interface AttendanceOfDeps extends ReportDay {
  I: InputRecords;
  SHF: Shift;
  depts: TrackSettings["depts"];
}

/** The departments attendance is counted for, in Plant setup's order: a department with an area (TR / LV). The one
 *  reader of them (the engine's attendance, recording's and Shifts' departments, #347). */
export function attendanceDepts(depts: TrackSettings["depts"]): { dept: Cell; area: AttArea }[] {
  const out: { dept: Cell; area: AttArea }[] = [];
  for (const d of depts) for (const area of ["TR", "LV"] as const) if (!blank(d.dept) && eq(d.area, area)) out.push({ dept: d.dept, area });
  return out;
}

/** Each area's departments (Plant setup's order) with their heads on the report day. */
export function attendanceOf(ctx: AttendanceOfDeps): Record<AttArea, DeptAttendance[]> {
  const { I, RD, SHF, rdNum } = ctx;
  const depts = attendanceDepts(ctx.depts);
  const area = (a: AttArea): DeptAttendance[] => {
    return depts.filter((d) => d.area === a).map(function ({ dept: d }) {
      const v = [0, 0, 0, 0, 0, 0]; // present, absent, vacation, rental, overtime, leadman
      I.att.forEach(function (r) {
        if (!rdNum || !eq(r.date, RD) || !eq(r.dept, d) || (SHF && !eq(r.shift, SHF))) return;
        ATT_HEADS.forEach(function (h, j) { v[j] += num0(r[h]); });
      });
      return { dept: d, total: v[0] + v[1] + v[2], present: v[0], absent: v[1], vacation: v[2], rental: v[3], overtime: v[4], leadman: v[5] };
    });
  };
  return { TR: area("TR"), LV: area("LV") };
}

export interface AttReportDeps {
  SHT: string;
  attendance: Record<AttArea, DeptAttendance[]>;
}

export function attReport(ctx: AttReportDeps) {
  const { SHT, attendance } = ctx;

  function attSection(title: string, area: AttArea) {
    const out: Grid = [['S', title + SHT], ['H', 'Department', 'Total', 'Present', 'Absent', 'Vacation', 'Rental', 'Overtime', 'Leadman']];
    const tot = [0, 0, 0, 0, 0, 0, 0];
    attendance[area].forEach(function (a) {
      const row = [a.total, a.present, a.absent, a.vacation, a.rental, a.overtime, a.leadman];
      row.forEach(function (x, j) { tot[j] += x; });
      out.push((['A', a.dept] as Cell[]).concat(row));
    });
    out.push((['Z', 'Total'] as Cell[]).concat(tot));
    return out;
  }
  return { attSection };
}

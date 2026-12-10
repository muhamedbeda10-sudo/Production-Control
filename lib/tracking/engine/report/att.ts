// The attendance section of the report: each department's heads per shift as the attendance rows give them (rows carried
// from the previous recorded day come in with the inputs, D127; Paper gaps counts them) (H5 S2).
import { num0, blank, eq, type Cell, type Grid } from "../values";
import { ATT_HEADS } from "../inputs/tables";
import type { InputRecords, ListsRow } from "../inputs/tables";
import type { ReportDay, Shift } from "../types";
export interface AttReportDeps extends ReportDay {
  I: InputRecords;
  SHF: Shift;
  SHT: string;
  lists: ListsRow[];
}

export function attReport(ctx: AttReportDeps) {
  const { I, RD, SHF, SHT, lists, rdNum } = ctx;

  function attSection(title: string, area: string) {
    const depts: Cell[] = []; lists.forEach(function (l) { if (!blank(l.dept) && eq(l.deptArea, area)) depts.push(l.dept); });
    const out: Grid = [['S', title + SHT], ['H', 'Department', 'Total', 'Present', 'Absent', 'Vacation', 'Rental', 'Overtime', 'Leadman']];
    const tot = [0, 0, 0, 0, 0, 0, 0];
    depts.forEach(function (d) {
      const v = [0, 0, 0, 0, 0, 0]; // present, absent, vacation, rental, overtime, leadman
      I.att.forEach(function (r) {
        if (!rdNum || !eq(r.date, RD) || !eq(r.dept, d) || (SHF && !eq(r.shift, SHF))) return;
        ATT_HEADS.forEach(function (h, j) { v[j] += num0(r[h]); });
      });
      const row = [v[0] + v[1] + v[2]].concat(v);
      row.forEach(function (x, j) { tot[j] += x; });
      out.push((['A', d] as Cell[]).concat(row));
    });
    out.push((['Z', 'Total'] as Cell[]).concat(tot));
    return out;
  }
  return { attSection };
}

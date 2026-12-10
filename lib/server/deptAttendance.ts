import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getShiftHours } from "./data";
import { getAllWorkers } from "./workers";
import { ROSTER_DEPTS, ROSTER_DEPT_LINE, type RosterDept, type ShiftHours } from "@/lib/domain/shifts";
import { absentOf, attendanceHours } from "@/lib/domain/attendanceFigures";

// Attendance by department: a department's day as a whole — its total
// man-power, present, absent and the people on overtime — the way the
// plant's daily report keeps it. Typed on the Shifts tab (source "manual") or
// uploaded with the report on the Plan Tracker (source "sheet"); its
// man-hours are the present × the day shift + the overtime people × the
// overtime period (Settings), in DeptDayHours — what the history, the KPIs
// and the assistant read. An older day recorded worker by worker is shown
// from its rows, and replaced whole when its department's day is saved.

export interface DeptDayRow {
  dept: RosterDept;
  line: "TR" | "LV";
  roster: number | null;
  present: number | null;
  absent: number | null;
  overtime: number | null;
  hours: number | null;
  /** How the day was recorded: manual · sheet · roster (worker by worker) · null (not yet). */
  source: string | null;
  /** The worker-by-worker rows the day still has (an older way of recording). */
  perWorker: number;
  /** The active workers registered in the department — the man-power offered for a day not recorded yet. */
  listed: number;
  recordedBy: string | null;
}

export interface DeptDayData {
  dateISO: string;
  rows: DeptDayRow[];
  shiftHours: ShiftHours;
}

const dayOf = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export async function getDeptAttendanceDay(dateISO: string): Promise<DeptDayData> {
  const date = dayOf(dateISO);
  const [hours, totals, entries, workers] = await Promise.all([
    getShiftHours(),
    prisma.deptDayHours.findMany({ where: { date } }),
    prisma.shiftEntry.groupBy({ by: ["dept", "present"], where: { date }, _count: { _all: true } }),
    getAllWorkers(),
  ]);
  const ot = await prisma.shiftEntry.groupBy({ by: ["dept"], where: { date, present: true, overtimeH: { gt: 0 } }, _count: { _all: true } });
  const rows = ROSTER_DEPTS.map((dept): DeptDayRow => {
    const t = totals.find((x) => x.dept === dept);
    const here = entries.filter((e) => e.dept === dept);
    const perWorker = here.reduce((n, e) => n + e._count._all, 0);
    const listed = workers.filter((w) => w.active && (w.depts as string[]).includes(dept)).length;
    const base = { dept, line: ROSTER_DEPT_LINE[dept], perWorker, listed, recordedBy: t?.recordedBy ?? null };
    if (t && t.source !== "roster") {
      return { ...base, roster: t.roster, present: t.people, absent: t.absent, overtime: t.overtime, hours: t.hours, source: t.source };
    }
    if (perWorker > 0) {
      const present = here.filter((e) => e.present).reduce((n, e) => n + e._count._all, 0);
      return { ...base, roster: perWorker, present, absent: perWorker - present, overtime: ot.find((x) => x.dept === dept)?._count._all ?? 0, hours: t?.hours ?? null, source: "roster" };
    }
    return { ...base, roster: null, present: null, absent: null, overtime: null, hours: null, source: null };
  });
  return { dateISO, rows, shiftHours: hours };
}

/** One department's day written as a whole, under the transaction it runs in:
 *  its man-hours from the figures, replacing whatever the day held — a total
 *  saved before, or the rows of a day recorded worker by worker (their count
 *  comes back). */
export async function writeDeptDay(
  tx: Prisma.TransactionClient,
  a: { date: Date; dept: RosterDept; roster: number | null; present: number; absent: number | null; overtime: number; source: "manual" | "sheet"; by: string | null },
  hrs: ShiftHours,
): Promise<{ replacedWorkers: number }> {
  const { hours, overtimeHours } = attendanceHours(a, hrs.short, hrs.overtime);
  const gone = await tx.shiftEntry.deleteMany({ where: { date: a.date, dept: a.dept } });
  const data = {
    hours, people: a.present, hoursEach: hrs.short, source: a.source,
    roster: a.roster, absent: absentOf(a), overtime: a.overtime, overtimeH: overtimeHours, recordedBy: a.by,
  };
  await tx.deptDayHours.upsert({ where: { date_dept: { date: a.date, dept: a.dept } }, create: { date: a.date, dept: a.dept, ...data }, update: data });
  return { replacedWorkers: gone.count };
}

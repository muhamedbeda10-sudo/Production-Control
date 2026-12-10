import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { ROSTER_DEPTS, isRosterDept, lineHours, shiftCodeOr, type RosterDept } from "@/lib/domain/shifts";
import { getShiftHours } from "./data";
import { downtimeScope } from "@/lib/domain/downtime";

// The Shifts page's history of the days recorded under the old way (the
// worker roster in ShiftEntry, department totals in DeptDayHours) and the
// machine stops. Those tables are no longer written (the attendance is the
// tracking engine's count); the history keeps the days they hold.

export interface ShiftHistoryDay {
  dateISO: string;
  hours: number;
  people: number;
  /** Present on the day shift and on the night shift — from the roster's rows. */
  day: number;
  night: number;
  entries?: number;
  stops?: number;
  legacyHours?: number;
  /** Of those totals, the man-hours the daily report gave (uploaded on the
   *  Plan Tracker — present × the day shift + overtime), and its absent. */
  sheetHours?: number;
  sheetAbsent?: number;
  /** The departments that recorded the day — attendance or a saved total. */
  depts?: RosterDept[];
}

/** Every recorded department day, including attendance without a saved total and stop-only days.
 * Aggregate identical attendance lines in SQL so a long history never downloads every worker row. */
export async function getShiftHistory(depts: readonly RosterDept[]): Promise<ShiftHistoryDay[]> {
  if (!depts.length) return [];
  const where = { dept: { in: [...depts] } };
  const [totals, entries, stops, hours] = await Promise.all([
    prisma.deptDayHours.findMany({ where, select: { date: true, dept: true, hours: true, people: true, source: true, absent: true } }),
    prisma.shiftEntry.groupBy({ by: ["date", "dept", "present", "shift", "overtimeH"], where, _count: { _all: true } }),
    prisma.machineDowntime.groupBy({ by: ["date"], where: downtimeScope(depts), _count: { _all: true } }),
    getShiftHours(),
  ]);
  const byDay = new Map<string, ShiftHistoryDay>();
  const get = (date: Date) => {
    const dateISO = toISODate(date);
    if (!byDay.has(dateISO)) byDay.set(dateISO, { dateISO, hours: 0, people: 0, day: 0, night: 0, entries: 0, stops: 0 });
    return byDay.get(dateISO)!;
  };
  const recorded = new Set<string>();
  const deptsOf = new Map<string, Set<RosterDept>>();
  const mark = (dateISO: string, dept: string) => {
    if (!isRosterDept(dept)) return;
    if (!deptsOf.has(dateISO)) deptsOf.set(dateISO, new Set());
    deptsOf.get(dateISO)!.add(dept);
  };
  for (const row of entries) {
    const day = get(row.date);
    recorded.add(`${day.dateISO}|${row.dept}`);
    mark(day.dateISO, row.dept);
    const count = row._count._all;
    day.entries! += count;
    day.hours += count * lineHours({ ...row, shift: shiftCodeOr(row.shift) }, hours);
    if (row.present) { day.people += count; if (row.shift === "S11") day.night += count; else day.day += count; }
  }
  // Legacy department totals without individual attendance remain part of the day's hours.
  for (const row of totals) {
    const day = get(row.date);
    if (recorded.has(`${day.dateISO}|${row.dept}`)) continue;
    mark(day.dateISO, row.dept);
    day.hours += row.hours;
    day.people += row.people ?? 0;
    // a department's day as a whole (typed on Shifts, or from the daily
    // report): its present worked the day shift
    if (row.source === "manual" || row.source === "sheet") day.day += row.people ?? 0;
    if (row.source === "sheet") {
      day.sheetHours = Math.round(((day.sheetHours ?? 0) + row.hours) * 10) / 10;
      day.sheetAbsent = (day.sheetAbsent ?? 0) + (row.absent ?? 0);
    } else if (row.source !== "manual") day.legacyHours = Math.round(((day.legacyHours ?? 0) + row.hours) * 10) / 10;
  }
  for (const row of stops) get(row.date).stops = row._count._all;
  for (const day of byDay.values()) {
    day.hours = Math.round(day.hours * 10) / 10;
    const d = deptsOf.get(day.dateISO);
    if (d) day.depts = ROSTER_DEPTS.filter((x) => d.has(x));
  }
  return [...byDay.values()].sort((a, b) => b.dateISO.localeCompare(a.dateISO));
}

import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { ROSTER_DEPTS, type RosterDept } from "@/lib/domain/shifts";
import { getShiftHours } from "./data";
import { downtimeScope } from "@/lib/domain/downtime";
import { engineAttendanceHistory } from "./tracking";

// The Shifts page's recorded days: the tracking engine's attendance (papers
// read on the Plan Tracker and attendance typed on Shifts, Beda 09-12: one
// count) and the machine stops. The old worker roster (ShiftEntry) and
// department totals (DeptDayHours) are no longer written or read.

export interface ShiftHistoryDay {
  dateISO: string;
  /** Man-hours: present × the day shift + overtime people × the overtime hours (Settings), as the Shifts table counts. */
  hours: number;
  people: number;
  /** Present on the day shift and on the night shift. */
  day: number;
  night: number;
  /** Present + absent: the people the day's rows name (the history's Absent = this − day − night). */
  entries?: number;
  stops?: number;
  /** The old tables' totals (worker roster / daily report): never set since the engine counts attendance; kept for the
   *  assistant's shift-history reader (lib/server/ai/tools/floorReads.ts), which still names them. */
  legacyHours?: number;
  sheetHours?: number;
  sheetAbsent?: number;
  /** The departments that recorded the day (their own attendance row). */
  depts?: RosterDept[];
}

/** Every day with attendance of these departments in the engine, or machine stops, newest first. */
export async function getShiftHistory(depts: readonly RosterDept[]): Promise<ShiftHistoryDay[]> {
  if (!depts.length) return [];
  const hrs = await getShiftHours();
  const [att, stops] = await Promise.all([
    engineAttendanceHistory(depts, hrs),
    prisma.machineDowntime.groupBy({ by: ["date"], where: downtimeScope(depts), _count: { _all: true } }),
  ]);
  const byDay = new Map<string, ShiftHistoryDay>();
  for (const a of att.values()) {
    byDay.set(a.dateISO, {
      dateISO: a.dateISO, hours: a.hours, people: a.day + a.night, day: a.day, night: a.night, entries: a.day + a.night + a.absent, stops: 0,
      depts: ROSTER_DEPTS.filter((d) => a.depts.has(d)),
    });
  }
  for (const row of stops) {
    const dateISO = toISODate(row.date);
    const day = byDay.get(dateISO) ?? { dateISO, hours: 0, people: 0, day: 0, night: 0, entries: 0, stops: 0 };
    day.stops = row._count._all;
    byDay.set(dateISO, day);
  }
  return [...byDay.values()].sort((a, b) => b.dateISO.localeCompare(a.dateISO));
}

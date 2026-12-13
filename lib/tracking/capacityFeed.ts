// Capacity's inputs from the tracking engine (owner 10-12: Capacity, Closing, Material and the Machine plan on the engine,
// not on the order and ledger tables deleted 09-12). Pure: the engine's inputs (TrackInputs) and the Plan Tracker's rows
// (lib/tracking/oldTracker.ts) in, Capacity's demand and measured man-hours out. The maths stays lib/domain/capacity.ts.
import type { Cell } from "./engine";
import { cellKey, cellNum as num, cellText } from "./cells";
import { ATT_ROSTER } from "./oldTracker";
import { isoOf } from "@/lib/domain/dates";
import { manHours } from "@/lib/domain/attendanceFigures";
import { SHEET_ITEMS, isPaintExempt } from "@/lib/domain/constants";
import { CAP_POOLS, MEASURED_DAYS, parseKva, type CapPool, type TrItemDone } from "@/lib/domain/capacity";
import type { MasterTrackerRow, LvTrackerRow } from "@/lib/tracking/trackerRows";
import { attendanceRecords, moKey, weeklyPlanLines } from "./engine"; // moKey: the weekly rows are matched as the engine matches them


/** How far back the attendance is read for the measured man-hours: 20 recorded days fit in it with Fridays and gaps. */
export const MEASURED_WINDOW_DAYS = 45;

/** Each labour pool's measured man-hours a day: the mean of its last recorded days (MEASURED_DAYS at most, within the
 *  window, none after today) of the engine's attendance rows — the papers read and the days typed on Shifts, both shifts
 *  added up — each department's man-hours as Shifts counts them (present × the short shift + overtime people × the
 *  overtime hours, Settings), its department put in its pool as Shifts' roster does (ATT_ROSTER). A department with no
 *  pool (forklift, material handler, LV welding) counts nowhere. A voided row reaches here blank (H4), so it counts nothing. */
export function measuredManHours(att: readonly (readonly Cell[])[], hrs: { short: number; overtime: number }, todaySerial: number, windowDays = MEASURED_WINDOW_DAYS): Map<CapPool, number> {
  const byDay = new Map<CapPool, Map<number, number>>();
  for (const r of poolRows(att, hrs, todaySerial - windowDays + 1, todaySerial)) {
    const days = byDay.get(r.pool) ?? new Map<number, number>();
    days.set(r.day, (days.get(r.day) ?? 0) + r.h);
    byDay.set(r.pool, days);
  }
  const out = new Map<CapPool, number>();
  for (const [pool, days] of byDay) {
    const last = [...days.entries()].filter(([, h]) => h > 0).sort((a, b) => b[0] - a[0]).slice(0, MEASURED_DAYS).map(([, h]) => h);
    if (last.length) out.set(pool, Math.round((last.reduce((s, x) => s + x, 0) / last.length) * 10) / 10);
  }
  return out;
}

/** One day's attendance by labour pool (#531: Capacity against the day's own crews). `hours`: the pools whose every
 *  department seen in the window before has a row that day, counted as measuredManHours counts a day (nobody present
 *  = 0). `missing`: a pool with no row that day, or one of whose departments has none yet (its papers not all in), with
 *  those departments; such a pool keeps its usual figure (not recorded is not nobody). */
export interface DayLabour { hours: Map<CapPool, number>; missing: Map<CapPool, string[]> }

export function dayManHours(att: readonly (readonly Cell[])[], hrs: { short: number; overtime: number }, daySerial: number, windowDays = MEASURED_WINDOW_DAYS): DayLabour {
  // per pool, each department seen in the window: its name and its man-hours that day (null = no row that day)
  const depts = new Map<CapPool, Map<string, { name: string; h: number | null }>>();
  for (const r of poolRows(att, hrs, daySerial - windowDays + 1, daySerial)) {
    const of = depts.get(r.pool) ?? new Map<string, { name: string; h: number | null }>();
    const d = of.get(r.deptKey) ?? { name: cellText(r.dept), h: null };
    if (r.day === daySerial) d.h = (d.h ?? 0) + r.h;
    depts.set(r.pool, of.set(r.deptKey, d));
  }
  const hours = new Map<CapPool, number>(), missing = new Map<CapPool, string[]>();
  for (const [pool, of] of depts) {
    const absent = [...of.values()].filter((d) => d.h === null).map((d) => d.name);
    if (absent.length) missing.set(pool, absent);
    else hours.set(pool, Math.round([...of.values()].reduce((s, d) => s + (d.h ?? 0), 0) * 10) / 10);
  }
  return { hours, missing };
}

/** The attendance rows of days `from`..`to` (serials) that land in a labour pool, each with its man-hours. */
const POOLS = new Set<string>(CAP_POOLS);
function* poolRows(att: readonly (readonly Cell[])[], hrs: { short: number; overtime: number }, from: number, to: number) {
  for (const r of attendanceRecords(att as Cell[][])) {
    const deptKey = cellKey(r.dept), pool = ATT_ROSTER[deptKey];
    if (typeof r.date !== "number" || !pool || !POOLS.has(pool)) continue;
    const day = Math.floor(r.date);
    if (day > to || day < from) continue;
    yield { pool: pool as CapPool, deptKey, dept: r.dept, day, h: manHours({ present: num(r.present), overtime: num(r.overtime) }, hrs.short, hrs.overtime) };
  }
}

/** A transformer order of the Plan Tracker as Capacity loads it: each assembly the order makes (the four the unit needs, not
 *  bought in) with what the Plan Tracker shows done at each stage — the same figures, so a stage's load is the Plan
 *  Tracker's Required less its column. */
export function trCapacityOrder(r: MasterTrackerRow): { mo: string; kva: number | null; planQty: number; items: TrItemDone[] } {
  const items = SHEET_ITEMS.filter((it) => r.items[it]?.eligible).map((it): TrItemDone => {
    const c = r.items[it];
    return { item: it, osp: c.osp, cut: c.cut, weld: c.weld, shp: c.shp, paint: c.paint, painted: !isPaintExempt(it) };
  });
  return { mo: r.mo, kva: parseKva(r.kva), planQty: r.required, items };
}

/** An LV order of the Plan Tracker as Capacity loads it: a box made part by part at the average of its parts (the Plan
 *  Tracker's stage cells, D221), a one-piece panel as it stands. */
export function lvCapacityOrder(r: LvTrackerRow): LvTrackerRow {
  return { ...r, state: r.avg ?? r.state };
}

/** The kVA most open transformer orders are (by units) — the daily mix's default; the smaller on a tie. */
export function commonKvaOf(rows: readonly Pick<MasterTrackerRow, "kva" | "required" | "status">[]): number | null {
  const by = new Map<number, number>();
  for (const r of rows) {
    const k = r.status === "open" ? parseKva(r.kva) : null;
    if (k !== null) by.set(k, (by.get(k) ?? 0) + Math.max(0, r.required));
  }
  let best: number | null = null;
  for (const [k, q] of by) if (best === null || q > by.get(best)! || (q === by.get(best) && k < best)) best = k;
  return best;
}


/** Each MO's weekly plans in the engine's Weekly Plan tab (rows [week, MO, SOI, BoM, delivery day or '' for a balance,
 *  component, qty, remark]): the first delivery day it is promised (ISO, the earliest of its dated rows — what "late"
 *  is judged against, as the Plan Tracker's Delayed reads the weekly sheet, D122) and the weeks it is in. Keyed by the
 *  MO in lower case, no spaces. */
export function weeklyOfMos(weekly: readonly (readonly Cell[])[], selectedWeek: number | null = null): Map<string, { firstDue: string | null; weeks: Set<number> }> {
  const out = new Map<string, { firstDue: number | null; weeks: Set<number> }>();
  for (const r of weeklyPlanLines(weekly as Cell[][])) {
    const mo = moKey(r.mo), week = r.week, day = r.day;
    if (!mo || typeof week !== "number" || (selectedWeek !== null && week !== selectedWeek)) continue;
    const m = out.get(mo) ?? { firstDue: null, weeks: new Set<number>() };
    m.weeks.add(week);
    if (typeof day === "number" && (m.firstDue === null || day < m.firstDue)) m.firstDue = day;
    out.set(mo, m);
  }
  return new Map([...out].map(([mo, m]) => [mo, { firstDue: m.firstDue === null ? null : isoOf(m.firstDue), weeks: m.weeks }]));
}

/** The key weeklyOfMos files an MO under. */
export const weeklyKey = (mo: string): string => moKey(mo);

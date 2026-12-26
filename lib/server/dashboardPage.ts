import "server-only";
import { addDaysISO, daysBetweenISO, presetRange } from "@/lib/domain/dateSlicer";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { DOWNTIME_REASONS } from "@/lib/domain/downtime";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import type { DashboardPeriod } from "@/lib/domain/dashboardPeriod";
import { stationListOf } from "@/lib/domain/stationList";
import type { PageDay } from "@/lib/domain/pageDay";
import { cellText } from "@/lib/tracking/cells";
import type { TrendLine } from "@/lib/tracking/dashboardTrend";
import { isOff } from "@/lib/tracking/engine";
import { deptRows, lateLines, machineSums, planRoad, readyKey, stationQueues, type DeptRow, type LateDay, type LateLine, type MachineSum, type PlanRoad, type StationQueue } from "@/lib/tracking/monthDashboard";
import { monthName } from "@/lib/tracking/oldTracker";
import { bottlenecksView } from "./componentFlow";
import { dashboardTrendOf } from "./dashboardTrend";
import { stopHoursIn } from "./downtime";
import { factCameIn, factDeptDays, factOrderDays } from "./facts";
import { linePlans, monthOf, paceOf } from "./linePlans";
import { logError } from "./errorLog";
import { boardOfRun } from "./orderBoard";
import { oncePerInputs } from "./perInputs";
import { machineDaysFeed } from "./recordsPage";
import { engineTracker, paperDay, reportFor } from "./tracking";

// The Dashboard's feeds (#1320, ADR 0140): the month's plan of each line and the queue of each station as of the day, and
// what a period up to it shows. Every figure is the engine's, the stored facts' or one a page of the app shows; how they
// are laid side by side is in lib/tracking/monthDashboard.ts.

/** What the person may open: the lines whose orders they see, the records, the floor's stops. */
export interface DashboardSees { lines: readonly ProductLine[]; records: boolean; floor: boolean }

const eachDay = (from: string, to: string) => Array.from({ length: Math.max(0, daysBetweenISO(from, to) + 1) }, (_, i) => addDaysISO(from, i));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const worksOn = (offDays: string) => (day: string) => !isOff(serialOf(day)!, offDays);

/** A plan's units done and the late orders of every recorded day of a period, off that day's own run. An MO planned twice
 *  is one late order, as on the one late list. */
const orderDays = oncePerInputs(async (from: string, to: string) => {
  const done = new Map<string, Map<string, number>>(), late = new Map<string, Set<string>>();
  for (const r of await factOrderDays(from, to)) {
    if (!isProductLine(r.line)) continue;
    const day = isoDay(r.day), month = monthName(r.month);
    // Delayed on a day's own run = short and past its due day (R005): the one late list of that day
    if (r.status === "Delayed") { const k = `${day}|${r.line}`; late.set(k, (late.get(k) ?? new Set()).add(r.mo.trim().toUpperCase())); }
    if (!month) continue;
    const plan = done.get(`${r.line}|${month}`) ?? new Map<string, number>();
    plan.set(day, (plan.get(day) ?? 0) + (r.orderDone ?? 0));
    done.set(`${r.line}|${month}`, plan);
  }
  return { done, late: [...late].map(([k, mos]): LateDay => { const [day, line] = k.split("|"); return { day, line: line as ProductLine, late: mos.size }; }) };
});

export interface DashboardPlan {
  roads: PlanRoad[]; days: string[]; workDays: number; queues: StationQueue[];
  /** Components no paper has cut yet, a line each, as Orders counts them. */ toCut: { line: ProductLine; components: number }[];
  /** Failed = the queues could not be read; early = no day is recorded up to the page's. */ queuesAre: "read" | "failed" | "early";
}

/** The month's plans and the queues as of the day; null while nothing is recorded. */
export async function dashboardPlan(d: PageDay, { lines }: DashboardSees): Promise<DashboardPlan | null> {
  const asOf = await paperDay(d.day), own = reportFor(asOf, "full"), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const month = monthOf(d.day), days = eachDay(month.from, month.to);
  const [run, rep, pace, facts, flow] = await Promise.all([
    engineTracker(d.day), own, paceOf(d.day, out), orderDays(month.from, d.day), bottlenecksView(asOf).catch((e: unknown) => { logError("[dashboard] the queues failed", e); return undefined; }),
  ]);
  if (!run || !rep) return null;
  // what waits at each station, as Orders by station counts it
  const stations = lines.map((line) => ({ line, at: stationListOf(boardOfRun(run, line, d.day).board, new Map()).stations }));
  const ready = new Map(stations.flatMap(({ line, at }) => at.map((s) => [readyKey(line, s.station), s.ready] as const)));
  const offDays = String(rep.inp.settings.offDays ?? ""), plans = linePlans(run, lines, d.day, pace, offDays);
  return {
    days, workDays: plans[0]?.workDays ?? 0, queuesAre: flow === undefined ? "failed" : flow === null ? "early" : "read", queues: stationQueues(flow?.rows ?? [], lines, ready),
    roads: plans.map((p) => planRoad(p, days, d.day, facts.done.get(`${p.line}|${p.month}`) ?? new Map(), worksOn(offDays))),
    toCut: lines.map((line) => ({ line, components: ready.get(readyKey(line, "Cut")) ?? 0 })),
  };
}

export interface DashboardDays {
  from: string; to: string; days: string[]; recorded: number;
  trend: TrendLine[]; depts: DeptRow[]; machines: MachineSum[]; stopsUnread: boolean; late: LateLine[];
}

/** The days a period stands for: the week or the month up to the day, or the whole week before it; none before the first
 *  day that was ever recorded. */
export function periodDays(d: PageDay, period: DashboardPeriod): { from: string; to: string } {
  const { from, to } = presetRange(period === "week" ? "thisWeek" : period === "last" ? "lastWeek" : "thisMonth", d.day), first = d.days.at(-1);
  return { from: first && first > from && first <= to ? first : from, to };
}

/** What the period shows, day by day; null while nothing is recorded. */
export async function dashboardDays(d: PageDay, period: DashboardPeriod, { lines, records, floor }: DashboardSees, now = new Date()): Promise<DashboardDays | null> {
  const { from, to } = periodDays(d, period), days = eachDay(from, to), recorded = new Set(d.days.filter((x) => x >= from && x <= to));
  const [rep, trend, depts, came, orders, stops] = await Promise.all([
    reportFor(await paperDay(to), "full"), dashboardTrendOf(to, days.length), factDeptDays(from, to), factCameIn(from, to), orderDays(from, to),
    floor ? stopHoursIn(from, to, now).catch((e: unknown) => { logError("[dashboard] the stops failed", e); return null; }) : [],
  ]);
  if (!rep || !trend) return null;
  const planned = new Set<string>(DOWNTIME_REASONS.filter((r) => r.planned).map((r) => r.code));
  const machines = records ? await machineDaysFeed(days, (stops ?? []).filter((s) => !planned.has(s.reasonCode ?? ""))) : [];
  return {
    from, to, days, recorded: recorded.size, trend: trend.filter((t) => lines.includes(t.line)), stopsUnread: stops === null, machines: machineSums(machines),
    depts: deptRows(depts.map((r) => ({ day: isoDay(r.day), group: r.group, dept: r.dept, achieved: r.achieved })), days, worksOn(String(rep.inp.settings.offDays ?? "")), lines, {
      papers: came.papers.map((p) => ({ ...p, day: isoDay(p.day) })), mtr: new Set(came.mtr.map((m) => isoDay(m.day))),
      none: rep.inp.zero.flatMap(([at, , dept]) => (typeof at === "number" ? [{ day: isoOf(Math.floor(at)), dept: cellText(dept) }] : [])),
    }),
    late: lateLines(orders.late, days, recorded, lines),
  };
}

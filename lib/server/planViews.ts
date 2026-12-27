import "server-only";
import { prisma } from "@/lib/db";
import { factoryDayISO, isoOf, serialOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { isPlanHeading } from "@/lib/domain/orderBoard";
import { engineWeeklyTracker, weeklyWeeks } from "@/lib/tracking/engineWeekly";
import { cellNumber } from "@/lib/tracking/cells";
import { WEEKLY_COLS, weeklyPlanLines, type Cell } from "@/lib/tracking/engine";
import { planStations, stationNeeds, type Making, type PlanAt } from "@/lib/domain/planStations";
import { monthTitle } from "@/lib/domain/dateSlicer";
import { COUNTED } from "@/lib/tracking/inputs";
import { PLAN_TABS, monthPlansOf, planFileOf, type MonthPlan, type PlanAudit, type PlanOrder, type PlanTab, type StoredPlanRow, type WeekPlan } from "@/lib/tracking/planHistory";
import { workDaysLeft } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList } from "./ordersByStation";
import { oncePerInputs } from "./perInputs";
import { engineTracker, recordedDays, trackingInputs } from "./tracking";

// The Plans tab's feeds (ADR 0134): the month plans of the three lines, and the transformers' week plans. Reads only:
// the figures are the Orders page's own (the day's run and the one late list), what happened to a plan is its rows' and
// the Change history's.

/** How many week plans the page shows: the one in work and the ones before it, each read off its own last day's run. */
const WEEKS = 3;

/** A stored row's cells, or the cells an audit row keeps beside its file. */
const cellsOf = (v: unknown): Cell[] | null => {
  const c = Array.isArray(v) ? v : v && typeof v === "object" ? (v as { cells?: unknown }).cells : null;
  return Array.isArray(c) ? (c as Cell[]) : null;
};
const fileIn = (v: unknown): string | null => { const f = v && typeof v === "object" ? (v as { file?: unknown }).file : null; return typeof f === "string" ? f : null; };

/** A month plan and where its units stand (R036). */
export interface PlanShown extends MonthPlan { at: PlanAt[] }

/** The month plans with what stands in each and all that happened to it up to `day`; null when nothing is recorded. */
export const monthPlans = oncePerInputs(async (day: string): Promise<PlanShown[] | null> => {
  const [rows, run, late] = await Promise.all([
    prisma.trackRow.findMany({ where: { ...COUNTED, tab: { in: PLAN_TABS.map((t) => `plan:${t}`) }, voidedAt: null }, select: { id: true, tab: true, cells: true, fromFile: true, recordedAt: true }, orderBy: [{ tab: "asc" }, { rowNo: "asc" }] }),
    engineTracker(day), lateList(day),
  ]);
  if (!run || !late) return null;
  const log = await prisma.auditLog.findMany({
    where: { table: "TrackRow", rowId: { in: rows.map((r) => String(r.id)) }, action: { in: ["insert", "update"] } },
    select: { rowId: true, at: true, action: true, changed: true, before: true, after: true, reason: true }, orderBy: { at: "asc" },
  });
  const stored = rows.flatMap((r): StoredPlanRow[] => {
    const tab = r.tab.slice("plan:".length) as PlanTab, line = screenLineOf(tab), cells = cellsOf(r.cells);
    return line && cells ? [{ id: r.id, tab, line, cells, file: r.fromFile, came: r.recordedAt && factoryDayISO(r.recordedAt) }] : [];
  });
  const audit = log.map((a): PlanAudit => ({
    rowId: Number(a.rowId), day: factoryDayISO(a.at), action: a.action === "insert" ? "insert" : "update", fields: a.changed,
    before: cellsOf(a.before), after: cellsOf(a.after), file: fileIn(a.after), reason: a.reason,
  }));
  const lateMos = new Set(late.map((o) => `${o.line}|${o.mo.toUpperCase()}`));
  const orderOf = (line: ProductLine, r: { mo: string; months: string[]; complete: number }, planned: number): PlanOrder =>
    ({ line, month: r.months[0] ?? "", planned, made: r.complete, late: lateMos.has(`${line}|${r.mo.toUpperCase()}`) });
  const orders = [
    ...run.tr.map((r) => orderOf("TR", r, r.required)),
    ...(["LV", "MB"] as const).flatMap((line) => rowsOfLine(run.lv, line).filter((r) => !isPlanHeading(r)).map((r) => orderOf(line, r, r.state.required))),
  ];
  const ordered = PRODUCT_LINES.flatMap((line) => boardOfRun(run, line, day, true).board.rows.filter((r) => r.required > 0).map((r) => ({ line, r })));
  return monthPlansOf(stored, audit, orders, day).map((p) => ({ ...p, at: planStations(ordered.filter((x) => x.line === p.line && (x.r.months[0] ?? "") === p.month).map((x) => x.r)) }));
}, 4);

const STATION_OF: Record<string, Making> = { Cutting: "Cut", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", "Shot Blasting": "ShotBlast", Painting: "Painting" };
/** Units a working day a department still has to pass for its line's plan of the day's month to finish in it (R037), by the
 *  Daily Report's own stage name; null = no plan, no working day left, or no station of the plan. */
export const planNeeds = oncePerInputs(async (day: string): Promise<(line: ProductLine, stage: string) => number | null> => {
  const [plans, inputs] = await Promise.all([monthPlans(day), trackingInputs()]), month = monthTitle(day), left = workDaysLeft(day, String(inputs?.settings.offDays ?? ""));
  return (line, stage) => {
    const plan = plans?.find((p) => p.line === line && p.month === month), station = STATION_OF[stage], needs = plan && station ? stationNeeds(plan.at, station, left) : null;
    return needs === null ? null : Math.ceil(needs - 1e-9);
  };
}, 4);

/** The weekly sheets' rows in force, as stored and as the engine reads them. */
async function weeklyRows() {
  const rows = await prisma.trackRow.findMany({ where: { ...COUNTED, tab: "weekly", voidedAt: null }, select: { cells: true, fromFile: true, recordedAt: true }, orderBy: { rowNo: "asc" } });
  const held = rows.flatMap((r) => { const cells = cellsOf(r.cells); return cells ? [{ ...r, cells }] : []; });
  return { held, lines: weeklyPlanLines(held.map((r) => r.cells)) };
}

export interface WeekFeed { plan: WeeklyPlanTracker; /** Each order's whole units planned and still to finish, as By order says them. */ orders: Record<string, { required: number; left: number; soi: string }>; mtrTo: string | null }

/** One week's promises by oven day, made as of `day` (the week in work that day unless `week` names another); null when
 *  nothing is recorded or no week is in. */
export async function weekPlan(week: number | null, day: string): Promise<WeekFeed | null> {
  const [{ lines }, run] = await Promise.all([weeklyRows(), engineTracker(day)]), today = serialOf(day);
  if (!run || today === null) return null;
  const plan = engineWeeklyTracker(lines, run.tr, week, today);
  if (plan.planNo === null) return null;
  // an order moved in part stands in two months: its units are both rows'
  const orders: WeekFeed["orders"] = {};
  for (const r of run.tr) orders[r.mo] = { required: (orders[r.mo]?.required ?? 0) + r.required, left: (orders[r.mo]?.left ?? 0) + r.remaining, soi: orders[r.mo]?.soi || (r.soi ?? "") };
  return { plan, orders, mtrTo: run.mtrTo };
}

/** The orders the week plan in work on `day` promises, as the Weekly plan shows them; null when no week is in. */
export async function weekOrders(day: string): Promise<{ week: number; mos: Set<string> } | null> {
  const feed = await weekPlan(null, day);
  return feed && { week: feed.plan.planNo!, mos: new Set(feed.plan.days.flatMap((x) => x.rows.flatMap((r) => r.mos.map((mo) => mo.toUpperCase())))) };
}

/** The transformers' week plans, the one in work on `day` first. A week that is over is read on its own last recorded
 *  day: what was finished of it then, not what was made of it since. */
export async function weekPlans(day: string): Promise<WeekPlan[]> {
  const [{ held, lines }, log, days] = await Promise.all([
    weeklyRows(),
    prisma.auditLog.findMany({ where: { table: "Plan" }, select: { rowId: true, at: true, reason: true }, orderBy: { at: "asc" } }),
    recordedDays(),
  ]);
  const today = serialOf(day);
  if (today === null || !days) return [];
  const { weeks, current } = weeklyWeeks(lines, today);
  const shown = weeks.filter((w) => current !== null && w <= current).slice(0, WEEKS), out: WeekPlan[] = [];
  for (const [i, week] of shown.entries()) {
    const on = i === 0 ? today : days.find((d) => d <= today && weeklyWeeks(lines, d).current === week);
    const run = on === undefined ? null : await engineTracker(isoOf(on));
    const plan = run && on !== undefined ? engineWeeklyTracker(lines, run.tr, week, on) : null;
    const mine = held.filter((r) => cellNumber(r.cells[WEEKLY_COLS.week], "plain") === week && r.recordedAt);
    const said = log.filter((l) => l.rowId === String(week)).at(-1), at = mine[0]?.recordedAt ?? said?.at ?? null;
    out.push({
      week, file: planFileOf(mine[0]?.fromFile ?? said?.reason?.replace(/^Imported( from)?\s*/, "") ?? null, ""), came: at && factoryDayISO(at), lines: mine.length || null,
      asked: plan?.req ?? 0, finished: plan?.covered ?? 0, countedTo: on === undefined ? null : isoOf(on), replacedBy: i ? shown[i - 1] : null,
    });
  }
  return out;
}

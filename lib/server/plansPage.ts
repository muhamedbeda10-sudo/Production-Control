import "server-only";
import { addDaysISO, daysBetweenISO } from "@/lib/domain/dateSlicer";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import type { HeldAt } from "@/lib/domain/orderBoard";
import { typeOf } from "@/lib/domain/orderCalls";
import type { PageDay } from "@/lib/domain/pageDay";
import type { PlanOrderRow } from "@/lib/domain/planCompare";
import { stationListOf, type StationCount, type StationRow } from "@/lib/domain/stationList";
import { kindRows, type KindRow } from "@/lib/tracking/workRules";
import { lateLines, planChanges, planGrew, planRoad, readyKey, stationQueues, weekSays, type LateDay, type LateLine, type PlanGrew, type PlanRoad, type StationQueue, type WeekSays } from "@/lib/tracking/planRoads";
import { factoryMap, type MapLine, type StationLoad } from "@/lib/tracking/factoryMap";
import { bottlenecksView } from "./componentFlow";
import { logError } from "./errorLog";
import { factOrderDays } from "./facts";
import { linePlans, monthOf, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList } from "./ordersByStation";
import { oncePerInputs } from "./perInputs";
import { monthPlans, weekPlan } from "./planViews";
import { engineTracker, paperDay, reportFor } from "./tracking";

// The Plans page's feeds (#1325, ADR 0141): each line's plan of the month at its pace, what changed in it, what is left by
// type, the queue of each station and the week in work. Every figure is one another page shows or the stored facts'; how
// they are laid side by side is in lib/tracking/planRoads.ts.

export interface PlanCard extends PlanRoad { /** The plan's row under Every plan, and what changed in it; null = no such plan. */ plan: { key: string; changes: string; grew: PlanGrew | null } | null }
export interface PlansOverview {
  roads: PlanCard[]; workDays: number; monthEnd: string;
  /** Plans of other months with units still to make. */ older: { key: string; line: ProductLine; month: string; left: number }[];
  types: { line: ProductLine; rows: KindRow[] }[];
  queues: StationQueue[]; /** Failed = the queues could not be read; early = no day is recorded up to the page's. */ queuesAre: "read" | "failed" | "early";
  /** The stations of each line with what waits at them (R023, lib/tracking/factoryMap.ts). */ map: MapLine[];
  /** The transformers' week in work; null when no weekly sheet is in, or its orders are not the reader's to see. */ week: WeekSays | null;
}

export async function plansOverview(day: string, lines: readonly ProductLine[]): Promise<PlansOverview | null> {
  const asOf = await paperDay(day), own = reportFor(asOf, "full"), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const [run, rep, pace, late, plans, week, flow] = await Promise.all([
    engineTracker(day), own, paceOf(day, out), lateList(day), monthPlans(day), lines.includes("TR") ? weekPlan(null, day) : null,
    bottlenecksView(asOf).catch((e: unknown) => { logError("[plans] the queues failed", e); return undefined; }),
  ]);
  if (!run || !rep || !late || !plans) return null;
  const lateMos = new Set(late.map((o) => `${o.line}|${o.mo.toUpperCase()}`));
  const boards = lines.map((line) => ({ line, board: boardOfRun(run, line, day).board }));
  // what waits at each station, as Orders by station counts it
  const lists = boards.map(({ line, board }) => ({ line, list: stationListOf(board, new Map()) }));
  const ready = new Map(lists.flatMap(({ line, list }) => list.stations.map((s) => [readyKey(line, s.station), s.ready] as const)));
  const queues = stationQueues(flow?.rows ?? [], lines, ready);
  const month = linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? ""));
  return {
    monthEnd: monthOf(day).to, workDays: month[0]?.workDays ?? 0,
    roads: month.map((p) => { const mine = plans.find((x) => x.line === p.line && x.month === p.month); return { ...planRoad(p), plan: mine ? { key: mine.key, changes: planChanges(mine), grew: planGrew(mine) } : null }; }),
    older: plans.filter((p) => lines.includes(p.line) && p.left > 0 && !month.some((m) => m.line === p.line && m.month === p.month)).map((p) => ({ key: p.key, line: p.line, month: p.month, left: p.left })),
    types: boards.map(({ line, board }) => ({
      line, rows: kindRows(board.rows.filter((r) => r.required > 0 && r.held !== "closed").map((r) => ({ kind: typeOf(line, r.kva), held: r.held as HeldAt, required: r.required, made: r.made, left: r.left, late: lateMos.has(`${line}|${r.mo.toUpperCase()}`) })))
        .sort((a, b) => b.left - a.left || a.kind.localeCompare(b.kind, "en", { numeric: true })),
    })),
    queues, queuesAre: flow === undefined ? "failed" : flow === null ? "early" : "read",
    map: factoryMap(lists.map(({ line, list }) => ({ line, loads: list.stations.map((s) => loadOf(s, list.rows)) })), queues),
    week: weekSays(week?.plan ?? null),
  };
}

/** A station's count, and the component most of it is of. */
function loadOf(s: StationCount, rows: readonly StationRow[]): StationLoad {
  const by = new Map<string, number>();
  for (const r of rows) if (r.station === s.station && !r.toMake && r.ready > 0) by.set(r.part, (by.get(r.part) ?? 0) + r.ready);
  const [top] = [...by].sort((a, b) => b[1] - a[1]);
  return { station: s.station, ready: s.ready, top: top ? { part: top[0], units: top[1] } : null };
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** The late orders of each recorded day, off that day's own run: Delayed there = short and past its due day (R005), the one
 *  late list of that day. An MO planned twice is one late order. */
const lateDays = oncePerInputs(async (from: string, to: string): Promise<LateDay[]> => {
  const late = new Map<string, Set<string>>();
  for (const r of await factOrderDays(from, to)) if (isProductLine(r.line) && r.status === "Delayed") { const k = `${isoDay(r.day)}|${r.line}`; late.set(k, (late.get(k) ?? new Set()).add(r.mo.trim().toUpperCase())); }
  return [...late].map(([k, mos]) => { const [day, line] = k.split("|"); return { day, line: line as ProductLine, late: mos.size }; });
});
/** The late orders of the month up to the day, day by day. */
export async function lateOfMonth(d: PageDay, lines: readonly ProductLine[]): Promise<{ days: string[]; recorded: boolean; lines: LateLine[] }> {
  const { from } = monthOf(d.day), days = Array.from({ length: daysBetweenISO(from, d.day) + 1 }, (_, i) => addDaysISO(from, i));
  const recorded = new Set(d.days);
  return { days, recorded: days.some((x) => recorded.has(x)), lines: lateLines(await lateDays(from, d.day), days, recorded, lines) };
}

/** Every order of the plans of the lines asked, the closed and the cancelled too: what a list is compared with. */
export async function planOrders(day: string, lines: readonly ProductLine[]): Promise<PlanOrderRow[] | null> {
  const run = await engineTracker(day);
  return run && lines.flatMap((line) => boardOfRun(run, line, day, true).board.rows.flatMap((r) => (r.months.length ? r.months : [""]).slice(0, 1).map((month) => ({ mo: r.mo, line, month, qty: r.required, left: r.left }))));
}

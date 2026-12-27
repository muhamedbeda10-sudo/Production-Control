import "server-only";
import { addDaysISO, daysBetweenISO } from "@/lib/domain/dateSlicer";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import type { HeldAt } from "@/lib/domain/orderBoard";
import { typeOf } from "@/lib/domain/orderCalls";
import type { PageDay } from "@/lib/domain/pageDay";
import type { PlanOrderRow } from "@/lib/domain/planCompare";
import { kindRows, type KindRow } from "@/lib/tracking/workRules";
import { lateLines, planChanges, planGrew, planRoad, weekSays, type LateDay, type LateLine, type PlanGrew, type PlanRoad, type WeekSays } from "@/lib/tracking/planRoads";
import type { MapLine } from "@/lib/tracking/factoryMap";
import { mapOfDay, type MapOfDay } from "./factoryMap";
import { logError } from "./errorLog";
import { factOrderDays } from "./facts";
import { linePlans, monthOf, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList } from "./ordersByStation";
import { oncePerInputs } from "./perInputs";
import { monthPlans, weekPlan } from "./planViews";
import { soonEnough } from "./soonEnough";
import { engineTracker, paperDay, reportFor } from "./tracking";

// The Plans page's feeds (#1325, ADR 0141): each line's plan of the month at its pace, what changed in it, what is left by
// type, the queue of each station and the week in work. Every figure is one another page shows or the stored facts'; how
// they are laid side by side is in lib/tracking/planRoads.ts.

export interface PlanCard extends PlanRoad { /** The plan's row under Every plan, and what changed in it; null = no such plan. */ plan: { key: string; changes: string; grew: PlanGrew | null } | null }
export interface PlansOverview {
  roads: PlanCard[]; workDays: number; monthEnd: string;
  /** Plans of other months with units still to make. */ older: { key: string; line: ProductLine; month: string; left: number }[];
  types: { line: ProductLine; rows: KindRow[] }[];
  /** Failed = the queues could not be read; early = no day is recorded up to the page's; reading = `later` brings them. */ queuesAre: "read" | "failed" | "early" | "reading";
  /** The stations of each line with what waits at them (R023, lib/tracking/factoryMap.ts). */ map: MapLine[];
  /** The transformers' week in work; null when no weekly sheet is in, or its orders are not the reader's to see. */ week: WeekSays | null;
}

/** The page, and with `later` the same one once its queues are read: they stand on the stored facts of the last 40 days,
 *  which a write has built again, and nothing else on the page waits for those (#1414). */
export async function plansOpening(day: string, lines: readonly ProductLine[]): Promise<{ plan: PlansOverview; later: Promise<PlansOverview> | null } | null> {
  const queues = mapOfDay(day, lines);
  queues.catch(() => {}); // its failure reaches who waits for it
  const asOf = await paperDay(day), own = reportFor(asOf, "full"), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const [run, rep, pace, late, plans, week] = await Promise.all([
    engineTracker(day), own, paceOf(day, out), lateList(day), monthPlans(day), lines.includes("TR") ? weekPlan(null, day) : null,
  ]);
  if (!run || !rep || !late || !plans) return null;
  const lateMos = new Set(late.map((o) => `${o.line}|${o.mo.toUpperCase()}`));
  const boards = lines.map((line) => ({ line, board: boardOfRun(run, line, day).board }));
  const month = linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? ""));
  const made = (map: MapOfDay | null): PlansOverview => ({
    monthEnd: monthOf(day).to, workDays: month[0]?.workDays ?? 0,
    roads: month.map((p) => { const mine = plans.find((x) => x.line === p.line && x.month === p.month); return { ...planRoad(p), plan: mine ? { key: mine.key, changes: planChanges(mine), grew: planGrew(mine) } : null }; }),
    older: plans.filter((p) => lines.includes(p.line) && p.left > 0 && !month.some((m) => m.line === p.line && m.month === p.month)).map((p) => ({ key: p.key, line: p.line, month: p.month, left: p.left })),
    types: boards.map(({ line, board }) => ({
      line, rows: kindRows(board.rows.filter((r) => r.required > 0 && r.held !== "closed").map((r) => ({ kind: typeOf(line, r.kva), held: r.held as HeldAt, required: r.required, made: r.made, left: r.left, late: lateMos.has(`${line}|${r.mo.toUpperCase()}`) })))
        .sort((a, b) => b.left - a.left || a.kind.localeCompare(b.kind, "en", { numeric: true })),
    })),
    queuesAre: map?.are ?? "reading",
    map: map?.lines ?? [],
    week: weekSays(week?.plan ?? null),
  });
  const map = await soonEnough(queues);
  return { plan: made(map), later: map ? null : queues.catch((e: unknown): MapOfDay => { logError("[plans] the queues failed", e); return { are: "failed", lines: [] }; }).then(made) };
}

/** The same with everything on it read, for who shows no page. */
export async function plansOverview(day: string, lines: readonly ProductLine[]): Promise<PlansOverview | null> {
  const got = await plansOpening(day, lines);
  return got && (got.later ?? got.plan);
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
  return run && lines.flatMap((line) => boardOfRun(run, line, day, true).board.rows.flatMap((r) => (r.months.length ? r.months : [""]).slice(0, 1).map((month) => ({ mo: r.mo, bom: r.bom, line, month, qty: r.required, left: r.left }))));
}

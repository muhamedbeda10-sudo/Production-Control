import "server-only";
import { prisma } from "@/lib/db";
import { cache } from "react";
import { factoryDayISO, factoryToday, serialOf } from "@/lib/domain/dates";
import { parseWorkerSections, workerDepts } from "@/lib/domain/workers";
import {
  CAP_POOLS, DEFAULT_KVA, dailyCapacity, poolLabel, lvOrderDemand, setupGaps, simulateLoad, splitCodes, trOrderDemands, whatIfDemands,
  type CapDemand, type CapModel, type CapPool, type DailyResult, type MixLine, type SimInput, type SimResult,
  itemTargets,
} from "@/lib/domain/capacity";
import { canSeePath } from "@/lib/domain/tabs";
import { planWeekNumbers } from "@/lib/domain/planWeek";
import { madeOfLabel } from "@/lib/domain/meterBox";
import type { Cell } from "@/lib/tracking/engine";
import { commonKvaOf, dayManHours, type DayLabour, lvCapacityOrder, measuredManHours, trCapacityOrder, weeklyKey, weeklyOfMos } from "@/lib/tracking/capacityFeed";
import { boxLineOf } from "@/lib/domain/lv";
import { getCurrentUser, hiddenTabsOf } from "./auth";
import { getSettings, getShiftHours } from "./data";
import { planningKeyOk } from "./planningKey";
import { engineDueDays, engineTracker, trackingInputs } from "./tracking";
import { moKey } from "@/lib/tracking/engine";

// The capacity planner's reads (Planning → Capacity, spec #119): the model out
// of Plant setup and the capacity tables, the day's mix, and the open orders
// as demand. The maths is lib/domain/capacity.ts; the screen and the API the
// assistant calls both come through here.

/** The labour pools' head counts: active workers not on vacation, by the
 *  department their sections roll up to. */
async function headcounts(todayStart: Date): Promise<Map<string, number>> {
  const workers = await prisma.worker.findMany({
    where: { active: true, OR: [{ vacationUntil: null }, { vacationUntil: { lt: todayStart } }] },
    select: { depts: true },
  });
  const out = new Map<string, number>();
  for (const w of workers) for (const d of workerDepts(parseWorkerSections(w.depts))) out.set(d, (out.get(d) ?? 0) + 1);
  return out;
}

/** Each pool's measured man-hours a day: the engine's attendance (the papers read and the days typed on Shifts), the
 *  mean of its last recorded days (lib/tracking/capacityFeed.ts measuredManHours). */
async function measured(): Promise<Map<string, number>> {
  return (await onAttendance(factoryDayISO(new Date()), measuredManHours)) ?? new Map();
}

/** A count over the engine's attendance up to a day (ISO); null when no inputs are loaded or the day does not read. */
async function onAttendance<T>(dayISO: string, count: (att: readonly (readonly Cell[])[], hrs: { short: number; overtime: number }, day: number) => T): Promise<T | null> {
  const [inp, hrs] = await Promise.all([trackingInputs(), getShiftHours()]);
  const day = serialOf(dayISO);
  return inp && day !== null ? count(inp.att ?? [], hrs, day) : null;
}

/** Request-cached: the page and its daily view read it once. */
export const loadCapacityModel = cache(async (): Promise<CapModel> => {
  const today = factoryToday();
  const [centers, machines, items, labourRows, heads, meas, settings, finRates, lineTargets] = await Promise.all([
    prisma.workCenter.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true, dept: true } }),
    prisma.machine.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.capItem.findMany({ orderBy: [{ line: "desc" }, { sortOrder: "asc" }, { id: "asc" }], include: { steps: { orderBy: [{ seq: "asc" }, { id: "asc" }] } } }),
    prisma.capLabour.findMany(),
    headcounts(today),
    measured(),
    getSettings(),
    prisma.libFinRate.findMany({ orderBy: { ord: "asc" } }),
    prisma.lineTarget.findMany({ select: { line: true, perDay: true } }),
  ]);
  const targetOf = itemTargets(items, Object.fromEntries(lineTargets.map((t) => [t.line, t.perDay])));
  return {
    centers,
    machines: machines.map((m) => ({ id: m.id, code: m.code, name: m.name, workCenterId: m.workCenterId, active: m.active, units: m.units, shiftsPerDay: m.shiftsPerDay, shiftHours: m.shiftHours, otHours: m.otHours, availPct: m.availPct })),
    items: items.map(({ steps, ...i }) => ({ id: i.id, line: i.line, code: i.code, name: i.name, active: i.active, targetPerDay: targetOf.get(i.id) ?? 0, steps })),
    labour: CAP_POOLS.map((pool) => ({
      pool,
      mhPerDay: labourRows.find((l) => l.pool === pool)?.mhPerDay ?? null,
      measured: meas.get(pool) ?? null,
      headcount: heads.get(pool) ?? 0,
      shiftHours: settings.shiftShortH,
    })),
    // ADR 0043 step 5: the fin machine's rate by kVA is the planning library's, as the planner reads it
    fin: finRates.length ? {
      rates: finRates.map((r) => ({ kvaMin: Number(r.kvaMin), kvaMaxExcl: r.kvaMaxExcl === null ? null : Number(r.kvaMaxExcl), unitsPerDay: Number(r.unitsPerDay) })),
      machines: splitCodes(machines.filter((m) => m.planCode === "FIN").map((m) => m.code).join(",")),
    } : undefined,
  };
});

/** The kVA most open transformer orders are — what the daily mix is costed at by default (the Plan Tracker's orders). */
async function commonKva(): Promise<number | null> {
  return commonKvaOf((await engineTracker())?.tr ?? []);
}

/** The day's mix: each active item at its daily target, the transformers at one kVA. */
function defaultMix(model: CapModel, trKva: number): MixLine[] {
  return model.items.filter((i) => i.active).map((i) => ({ line: i.line, code: i.code, qty: i.targetPerDay, kva: i.line === "TR" ? trKva : null, fg: null }));
}

export interface DailyView {
  result: DailyResult;
  mix: MixLine[];
  trKva: number;
  gaps: ReturnType<typeof setupGaps>;
  /** Read for one day's attendance (#531): the day, each pool's man-hours that day (by its label), and the pools that
   *  kept their usual figure (no row that day, or a department's papers not in yet, named). */
  attendance?: { day: string; manHours: Record<string, number>; usualKept: string[] };
}

function attendanceOf(day: string, d: DayLabour): NonNullable<DailyView["attendance"]> {
  const kept = (p: CapPool) => {
    const missing = d.missing.get(p);
    return missing ? `${poolLabel(p)} (no paper yet for ${missing.join(", ")})` : poolLabel(p);
  };
  return { day, manHours: Object.fromEntries([...d.hours].map(([p, h]) => [poolLabel(p), h])), usualKept: CAP_POOLS.filter((p) => !d.hours.has(p)).map(kept) };
}

/** The day's capacity for a mix (the daily targets when none); `dayISO`: the labour pools' man-hours are that day's
 *  attendance (a pool with no row that day keeps its usual figure). */
export async function getDailyView(mixIn?: MixLine[] | null, kvaIn?: number | null, dayISO?: string | null): Promise<DailyView> {
  const [base, common, onDay] = await Promise.all([loadCapacityModel(), kvaIn ?? commonKva(), dayISO ? onAttendance(dayISO, dayManHours) : null]);
  const model = onDay ? { ...base, labour: base.labour.map((l) => ({ ...l, day: onDay.hours.get(l.pool as CapPool) ?? null })) } : base;
  const trKva = common ?? DEFAULT_KVA;
  const mix = mixIn?.length ? mixIn.map((m) => ({ ...m, kva: m.line === "TR" ? (m.kva ?? trKva) : (m.kva ?? null) })) : defaultMix(model, trKva);
  return {
    result: dailyCapacity(model, mix), mix, trKva, gaps: setupGaps(model),
    ...(onDay && dayISO ? { attendance: attendanceOf(dayISO, onDay) } : {}),
  };
}

/** The open orders the simulation loads, in the plant's order: the urgent first, then the plan's own order — the Plan
 *  Tracker's orders (the tracking engine's plans, both lines) with what each stage still has to do of them by the Plan
 *  Tracker's own figures. "Late" is judged against each MO's one due day, the engine's (`dueDay`: TR the weekly sheet in
 *  force, LV / MB the plan month's end; #628 phase 2), as Delayed and at risk; the plan week picks the MOs of one weekly plan. */
async function openOrderDemands(input: SimInput): Promise<{ demands: CapDemand[]; due: Record<string, string>; skipped: string[] }> {
  const [t, inp, dueDays] = await Promise.all([engineTracker(), trackingInputs(), engineDueDays()]);
  const weekly = weeklyOfMos(inp?.weekly ?? []);
  const week = planWeekNumbers(input.planWeek)[0] ?? null;
  const pass = (o: { mo: string; urgent: boolean }) =>
    (input.mos.length === 0 || input.mos.includes(o.mo)) && (!input.urgentOnly || o.urgent) && (week === null || !!weekly.get(weeklyKey(o.mo))?.weeks.has(week));
  const rank = (o: { priority: boolean; urgent: boolean }) => (o.priority ? 0 : 2) + (o.urgent ? 0 : 1);
  const inOrder = <T extends { priority: boolean; urgent: boolean }>(xs: T[]) => xs.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map((x) => x.o);

  const tr = !input.lines.includes("TR") ? [] : inOrder((t?.tr ?? []).filter((o) => o.status === "open" && !o.hold.onHold && pass(o)))
    .flatMap((o) => trOrderDemands(trCapacityOrder(o)));
  const lv = { demands: [] as CapDemand[], skipped: [] as string[] };
  // the panels (LV) and the meter boxes (MB) load the same box shop, each line's orders when it is picked
  const boxLines = new Set(input.lines);
  if (boxLines.has("LV") || boxLines.has("MB")) {
    for (const r of inOrder((t?.lv ?? []).filter((r) => boxLines.has(boxLineOf(r.family)) && r.status === "open" && !r.hold.onHold && r.remaining > 0 && pass(r)))) {
      const d = lvOrderDemand(lvCapacityOrder(r));
      if (d) lv.demands.push(d);
      else lv.skipped.push(`${r.mo} (${[r.product ?? "no product", madeOfLabel(r.mbKind, r.family)].filter(Boolean).join(" · ")})`);
    }
  }
  const demands = [...tr, ...lv.demands];
  const due: Record<string, string> = {};
  for (const d of demands) {
    const day = dueDays.get(moKey(d.ref));
    if (day) due[d.ref] = day;
  }
  return { demands, due, skipped: lv.skipped };
}

export interface SimView extends SimResult {
  input: SimInput;
  skipped: string[];
}

export async function runSimulation(input: SimInput): Promise<SimView> {
  const [model, open] = await Promise.all([loadCapacityModel(), openOrderDemands(input)]);
  const extra = whatIfDemands(input.whatIf);
  const demands = input.whatIfFirst ? [...extra, ...open.demands] : [...open.demands, ...extra];
  const result = simulateLoad(model, demands, input.startISO, input.days, open.due);
  return { ...result, input, skipped: open.skipped };
}

export function todayISO(): string {
  return factoryDayISO(new Date());
}

/** Whether the signed-in account sees the Capacity tab — what reading capacity takes. */
export async function canSeeCapacity(): Promise<boolean> {
  const user = await getCurrentUser();
  return !!user && canSeePath(hiddenTabsOf(user), "/capacity");
}

/** Whether a caller of the capacity API may read it: the planner's key, or an
 *  account that sees the Capacity tab. */
export async function capacityReader(request: Request): Promise<boolean> {
  return planningKeyOk(request.headers.get("x-planning-key")) || canSeeCapacity();
}

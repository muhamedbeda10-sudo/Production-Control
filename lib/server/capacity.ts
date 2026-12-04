import "server-only";
import { prisma } from "@/lib/db";
import { cache } from "react";
import { dateFromDayNumber, dayNumber, factoryDayISO, factoryToday, toISODate } from "@/lib/domain/dates";
import { SHEET_ITEMS, isPaintExempt, itemEligible, ospOf, parseExcludedItems } from "@/lib/domain/constants";
import { parseWorkerSections, workerDepts } from "@/lib/domain/workers";
import {
  CAP_POOLS, DEFAULT_KVA, MEASURED_DAYS, dailyCapacity, lvOrderDemand, parseKva, setupGaps, simulateLoad, trOrderDemands, whatIfDemands,
  type CapDemand, type CapModel, type DailyResult, type MixLine, type SimInput, type SimResult,
} from "@/lib/domain/capacity";
import { canSeePath } from "@/lib/domain/tabs";
import { planWeekMatches } from "@/lib/domain/planWeek";
import { getCurrentUser, hiddenTabsOf } from "./auth";
import { getSettings } from "./data";
import { planningKeyOk } from "./planningKey";
import { loadFirstDueAll, loadMasterOrdersOf } from "./loads";
import { getLvTracker } from "./lvTracker";

// The capacity planner's reads (Planning → Capacity, spec #119): the model out
// of Plant setup and the capacity tables, the day's mix, and the open orders
// as demand. The maths is lib/domain/capacity.ts; the screen and the API the
// assistant calls both come through here.

/** How far back the shift log is read for them: 20 recorded days fit in it with Fridays and gaps. */
const MEASURED_WINDOW_DAYS = 45;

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

/** Each pool's measured man-hours a day: the mean of its last recorded days of the shift log. */
async function measured(today: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const since = dateFromDayNumber(dayNumber(today) - MEASURED_WINDOW_DAYS);
  const rows = await prisma.deptDayHours.findMany({ where: { hours: { gt: 0 }, dept: { in: [...CAP_POOLS] }, date: { gte: since } }, orderBy: { date: "desc" }, select: { dept: true, hours: true } });
  const by = new Map<string, number[]>();
  for (const r of rows) {
    const xs = by.get(r.dept) ?? [];
    if (xs.length < MEASURED_DAYS) xs.push(r.hours);
    by.set(r.dept, xs);
  }
  for (const [d, xs] of by) out.set(d, Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10);
  return out;
}

/** Request-cached: the page and its daily view read it once. */
export const loadCapacityModel = cache(async (): Promise<CapModel> => {
  const today = factoryToday();
  const [centers, machines, items, labourRows, heads, meas, settings] = await Promise.all([
    prisma.workCenter.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true, dept: true } }),
    prisma.machine.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.capItem.findMany({ orderBy: [{ line: "desc" }, { sortOrder: "asc" }, { id: "asc" }], include: { steps: { orderBy: [{ seq: "asc" }, { id: "asc" }] } } }),
    prisma.capLabour.findMany(),
    headcounts(today),
    measured(today),
    getSettings(),
  ]);
  return {
    centers,
    machines: machines.map((m) => ({ id: m.id, code: m.code, name: m.name, workCenterId: m.workCenterId, active: m.active, units: m.units, shiftsPerDay: m.shiftsPerDay, shiftHours: m.shiftHours, otHours: m.otHours, availPct: m.availPct })),
    items: items.map(({ steps, ...i }) => ({ id: i.id, line: i.line, code: i.code, name: i.name, active: i.active, targetPerDay: i.targetPerDay, steps })),
    labour: CAP_POOLS.map((pool) => ({
      pool,
      mhPerDay: labourRows.find((l) => l.pool === pool)?.mhPerDay ?? null,
      measured: meas.get(pool) ?? null,
      headcount: heads.get(pool) ?? 0,
      shiftHours: settings.shiftShortH,
    })),
  };
});

/** The kVA most open transformer orders are — what the daily mix is costed at by default. */
async function commonKva(): Promise<number | null> {
  const rows = await prisma.masterOrder.findMany({ where: { line: "TR", status: "open", holdAt: null }, select: { kva: true, planQty: true } });
  const by = new Map<number, number>();
  for (const r of rows) {
    const k = parseKva(r.kva);
    if (k !== null) by.set(k, (by.get(k) ?? 0) + Math.max(0, r.planQty));
  }
  let best: number | null = null;
  for (const [k, q] of by) if (best === null || q > (by.get(best) ?? 0) || (q === by.get(best) && k < best)) best = k;
  return best;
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
}

export async function getDailyView(mixIn?: MixLine[] | null, kvaIn?: number | null): Promise<DailyView> {
  const [model, common] = await Promise.all([loadCapacityModel(), kvaIn ?? commonKva()]);
  const trKva = common ?? DEFAULT_KVA;
  const mix = mixIn?.length ? mixIn.map((m) => ({ ...m, kva: m.line === "TR" ? (m.kva ?? trKva) : (m.kva ?? null) })) : defaultMix(model, trKva);
  return { result: dailyCapacity(model, mix), mix, trKva, gaps: setupGaps(model) };
}

/** The open orders the simulation loads, in the plant's order: the important
 *  first, then the urgent, then the plan sheet's fill order. */
async function openOrderDemands(input: SimInput): Promise<{ demands: CapDemand[]; due: Record<string, string>; skipped: string[] }> {
  const pass = (o: { mo: string; urgent: boolean; planWeek?: string | null }) =>
    (input.mos.length === 0 || input.mos.includes(o.mo)) && (!input.urgentOnly || o.urgent) && (!input.planWeek || planWeekMatches(o.planWeek, input.planWeek));
  const rank = (o: { priority: boolean; urgent: boolean }) => (o.priority ? 0 : 2) + (o.urgent ? 0 : 1);
  const inOrder = <T extends { priority: boolean; urgent: boolean }>(xs: T[]) => xs.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map((x) => x.o);

  const trDemands = async (): Promise<CapDemand[]> => {
    if (!input.lines.includes("TR")) return [];
    const orders = (await loadMasterOrdersOf("TR")).filter((o) => o.status === "open" && o.holdAt === null && pass(o));
    if (orders.length === 0) return [];
    const sums = await prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { in: orders.map((o) => o.mo) }, dept: { in: ["Cut", "Welding", "ShotBlast", "Painting"] } }, _sum: { qty: true } });
    const done = new Map(sums.map((s) => [`${s.mo}|${s.dept}|${s.item}`, s._sum.qty ?? 0]));
    const g = (mo: string, dept: string, item: string) => done.get(`${mo}|${dept}|${item}`) ?? 0;
    return inOrder(orders).flatMap((o) => {
      const excluded = parseExcludedItems(o.excludedItems);
      const items = SHEET_ITEMS.filter((it) => itemEligible(it, o) && !excluded.has(it)).map((it) => ({
        item: it, osp: ospOf(o, it), cut: g(o.mo, "Cut", it), weld: g(o.mo, "Welding", it), shp: g(o.mo, "ShotBlast", it), paint: g(o.mo, "Painting", it), painted: !isPaintExempt(it),
      }));
      return trOrderDemands({ mo: o.mo, kva: parseKva(o.kva), planQty: o.planQty, items });
    });
  };
  const lvDemands = async (): Promise<{ demands: CapDemand[]; skipped: string[] }> => {
    const out = { demands: [] as CapDemand[], skipped: [] as string[] };
    if (!input.lines.includes("LV")) return out;
    const rows = (await getLvTracker()).filter((r) => r.status === "open" && !r.hold.onHold && r.remaining > 0 && pass(r));
    for (const r of inOrder(rows)) {
      const d = lvOrderDemand(r);
      if (d) out.demands.push(d);
      else out.skipped.push(`${r.mo} (${r.product ?? "no product"})`);
    }
    return out;
  };

  const [tr, lv, dueAll] = await Promise.all([trDemands(), lvDemands(), loadFirstDueAll()]);
  const demands = [...tr, ...lv.demands];
  const due: Record<string, string> = {};
  for (const d of demands) {
    const t = dueAll.get(d.ref);
    if (t !== undefined) due[d.ref] = toISODate(new Date(t));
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

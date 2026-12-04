import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { closedOf } from "./closeoutClosings";
import { lvClosedUnits } from "./lvTracker";
import { buildDailyReport, monthPlanEnd, onTheDay, type ReportOrder } from "@/lib/domain/dailyReport";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { parseISODate } from "@/lib/domain/dates";
import { isOnHold } from "@/lib/domain/hold";
import { lvComplete } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { trCompleteOf, trSetsOf } from "@/lib/domain/trackerSets";

// The management's daily production report (spec #130), gathered from what the
// app records: the Orders Registry, the Daily log, the weekly plans and the
// Close-out log. The figures are made in lib/domain/dailyReport.ts.

/** The stages a complete unit is counted at: the transformers' Painting (Shot
 *  blast for the core), the panels' Painting — all the report reads of the log. */
const FINAL_DEPTS = ["Painting", "ShotBlast"];

type Totals = (mo: string, dept: string, item: string) => number;
const keyOf = (mo: string, dept: string, item: string) => `${mo}|${dept}|${item}`;

/** The final stages' totals before the day (one grouped read of the log), then
 *  after the day shift's rows, after the night shift's, and up to the day's end
 *  (with the rows that carry no shift) — the day shift works before the night. */
async function finalTotals(day: Date, next: Date): Promise<{ before: Totals; afterDay: Totals; afterNight: Totals; upTo: Totals; moved: Set<string> }> {
  const [sums, today] = await Promise.all([
    prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, date: { lt: day } }, _sum: { qty: true } }),
    prisma.handoverEntry.findMany({ where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, date: { gte: day, lt: next } }, select: { mo: true, dept: true, item: true, qty: true, shift: true } }),
  ]);
  const before = new Map(sums.map((r) => [keyOf(r.mo!, r.dept, r.item), r._sum.qty ?? 0]));
  const plus = (from: Map<string, number>, rows: typeof today) => {
    const m = new Map(from);
    for (const r of rows) m.set(keyOf(r.mo!, r.dept, r.item), (m.get(keyOf(r.mo!, r.dept, r.item)) ?? 0) + r.qty);
    return m;
  };
  const afterDay = plus(before, today.filter((r) => r.shift === "S9"));
  const afterNight = plus(afterDay, today.filter((r) => r.shift === "S11"));
  const upTo = plus(afterNight, today.filter((r) => r.shift !== "S9" && r.shift !== "S11"));
  const read = (m: Map<string, number>): Totals => (mo, dept, item) => m.get(keyOf(mo, dept, item)) ?? 0;
  return { before: read(before), afterDay: read(afterDay), afterNight: read(afterNight), upTo: read(upTo), moved: new Set(today.map((r) => r.mo!)) };
}

/** The complete units an order has at each point of the day: made by its end, on the day, on each shift. */
function madeOf(complete: (totals: Totals) => number, t: Awaited<ReturnType<typeof finalTotals>>) {
  const [c0, c1, c2, made] = [t.before, t.afterDay, t.afterNight, t.upTo].map(complete);
  return { made, madeToday: Math.max(0, made - c0), madeDay: Math.max(0, c1 - c0), madeNight: Math.max(0, c2 - c1) };
}

/** The transformers' weekly plans by MO, read off the NEWEST plan that lists it
 *  (by its start day, a new year's week 1 after week 52; plan 0, the setup
 *  balances, is none): the units due on the day (as sets: the least of its
 *  components) and the last day it gives. */
async function weeklyPlanOf(mos: string[], dayISO: string): Promise<Map<string, { today: number | null; last: string }>> {
  const rows = await prisma.planSchedule.findMany({
    where: { mo: { in: mos }, planNo: { gt: 0 } },
    select: { planNo: true, mo: true, item: true, ovenDate: true, qty: true, plan: { select: { startDate: true } } },
  });
  const rank = (r: (typeof rows)[number]) => r.plan.startDate.getTime() * 1000 + r.planNo;
  const newest = new Map<string, number>();
  for (const r of rows) newest.set(r.mo, Math.max(newest.get(r.mo) ?? -Infinity, rank(r)));
  const out = new Map<string, { today: number | null; last: string }>();
  const due = new Map<string, Map<string, number>>(); // mo → item → qty due on the day
  for (const r of rows.filter((x) => rank(x) === newest.get(x.mo))) {
    const day = r.ovenDate.toISOString().slice(0, 10);
    const last = out.get(r.mo)?.last;
    out.set(r.mo, { today: null, last: last && last > day ? last : day });
    if (day !== dayISO) continue;
    const items = due.get(r.mo) ?? new Map<string, number>();
    due.set(r.mo, items.set(r.item, (items.get(r.item) ?? 0) + r.qty));
  }
  for (const [mo, items] of due) out.get(mo)!.today = Math.min(...items.values());
  return out;
}

/** The report of a factory day for both lines: open orders, and any other the day moved. */
export async function getDailyReport(dayISO: string) {
  const day = parseISODate(dayISO);
  if (!day) throw new Error(`Not a day: ${dayISO}`);
  const next = parseISODate(addDaysISO(dayISO, 1))!;
  const [allTr, allLv, t] = await Promise.all([loadMasterOrdersOf("TR"), loadMasterOrdersOf("LV"), finalTotals(day, next)]);
  const tr = allTr.filter((o) => onTheDay(o, day, next, t.moved.has(o.mo)));
  const lv = allLv.filter((o) => onTheDay(o, day, next, t.moved.has(o.mo)));
  const [trClosed, lvClosed, plans] = await Promise.all([
    closedOf(tr.map((o) => o.mo), "TR"),
    closedOf(lv.map((o) => o.mo), "LV"),
    weeklyPlanOf(tr.map((o) => o.mo), dayISO),
  ]);

  const orders: ReportOrder[] = [];
  for (const o of tr) {
    const plan = plans.get(o.mo);
    orders.push({
      line: "TR", mo: o.mo, soi: o.soi, product: o.bom, fgCode: o.fgCode, orderQty: o.planQty,
      ...madeOf((totals) => trCompleteOf(o, (dept, it) => totals(o.mo, dept, it)), t),
      // an order no weekly plan has yet is due by its monthly plan's end, as the panels are
      plannedToday: plan?.today ?? null, lastPlanDay: plan?.last ?? monthPlanEnd(o),
      fg: trSetsOf(o, (it) => trClosed(o.mo, it)), onHold: isOnHold(o),
    });
  }
  for (const o of lv) {
    const kind = mbKindOf(o);
    const unit = (totals: Totals) => lvUnitFromSums(o.planQty, (item, dept) => totals(o.mo, dept, item), kind, shownStageTotal);
    const now = unit(t.upTo);
    orders.push({
      line: "LV", mo: o.mo, soi: o.soi, product: o.product ?? o.bom, fgCode: o.fgCode, orderQty: o.planQty,
      ...madeOf((totals) => lvComplete(unit(totals).state), t),
      // the panels have no weekly plan by day: due by their monthly plan's end
      plannedToday: null, lastPlanDay: monthPlanEnd(o),
      fg: lvClosedUnits(lvClosed, o.mo, now.parts), onHold: isOnHold(o),
    });
  }
  return buildDailyReport(orders, dayISO);
}

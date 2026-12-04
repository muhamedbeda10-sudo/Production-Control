import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { closedOf } from "./closeoutClosings";
import { lvClosedUnits } from "./lvTracker";
import { buildDailyReport, type ReportOrder } from "@/lib/domain/dailyReport";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { monthEndISO, monthLabelSortKey, parseISODate } from "@/lib/domain/dates";
import { isOnHold } from "@/lib/domain/hold";
import { lvComplete } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf } from "@/lib/domain/meterBox";
import { monthsOf } from "@/lib/domain/sheetOrder";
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

/** The final stages' totals before the day (one grouped read of the log) and
 *  the day's own rows — the totals up to the day are the two together. */
async function finalTotals(day: Date, next: Date): Promise<{ before: Totals; upTo: Totals; moved: Set<string> }> {
  const [sums, today] = await Promise.all([
    prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, date: { lt: day } }, _sum: { qty: true } }),
    prisma.handoverEntry.findMany({ where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, date: { gte: day, lt: next } }, select: { mo: true, dept: true, item: true, qty: true } }),
  ]);
  const before = new Map(sums.map((r) => [keyOf(r.mo!, r.dept, r.item), r._sum.qty ?? 0]));
  const upTo = new Map(before);
  for (const r of today) {
    const k = keyOf(r.mo!, r.dept, r.item);
    upTo.set(k, (upTo.get(k) ?? 0) + r.qty);
  }
  const read = (m: Map<string, number>): Totals => (mo, dept, item) => m.get(keyOf(mo, dept, item)) ?? 0;
  return { before: read(before), upTo: read(upTo), moved: new Set(today.map((r) => r.mo!)) };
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

/** The last day of the newest monthly plan an order came with, or null. */
function monthPlanEnd(o: { months: string; source: string | null }): string | null {
  const month = monthsOf(o).sort((x, y) => monthLabelSortKey(x) - monthLabelSortKey(y)).pop();
  return month ? monthEndISO(month) : null;
}

/** An order the day's report lists: one the day moved, or one open on it (made
 *  by then, not closed before it). */
function onTheDay(o: { mo: string; status: string; createdAt: Date; closedAt: Date | null; autoClosedAt: Date | null }, day: Date, next: Date, moved: Set<string>): boolean {
  if (moved.has(o.mo)) return true;
  if (o.createdAt >= next) return false;
  const closed = o.closedAt ?? o.autoClosedAt;
  return o.status === "open" || (closed !== null && closed >= day);
}

/** The report of a factory day for both lines: open orders, and any other the day moved. */
export async function getDailyReport(dayISO: string) {
  const day = parseISODate(dayISO);
  if (!day) throw new Error(`Not a day: ${dayISO}`);
  const next = parseISODate(addDaysISO(dayISO, 1))!;
  const [allTr, allLv, t] = await Promise.all([loadMasterOrdersOf("TR"), loadMasterOrdersOf("LV"), finalTotals(day, next)]);
  const tr = allTr.filter((o) => onTheDay(o, day, next, t.moved));
  const lv = allLv.filter((o) => onTheDay(o, day, next, t.moved));
  const [trClosed, lvClosed, plans] = await Promise.all([
    closedOf(tr.map((o) => o.mo), "TR"),
    closedOf(lv.map((o) => o.mo), "LV"),
    weeklyPlanOf(tr.map((o) => o.mo), dayISO),
  ]);

  const orders: ReportOrder[] = [];
  for (const o of tr) {
    const made = trCompleteOf(o, (dept, it) => t.upTo(o.mo, dept, it));
    const plan = plans.get(o.mo);
    orders.push({
      line: "TR", mo: o.mo, soi: o.soi, product: o.bom, fgCode: o.fgCode, orderQty: o.planQty,
      made, madeToday: Math.max(0, made - trCompleteOf(o, (dept, it) => t.before(o.mo, dept, it))),
      // an order no weekly plan has yet is due by its monthly plan's end, as the panels are
      plannedToday: plan?.today ?? null, lastPlanDay: plan?.last ?? monthPlanEnd(o),
      fg: trSetsOf(o, (it) => trClosed(o.mo, it)), onHold: isOnHold(o),
    });
  }
  for (const o of lv) {
    const kind = mbKindOf(o);
    const unit = (totals: Totals) => lvUnitFromSums(o.planQty, (item, dept) => totals(o.mo, dept, item), kind, shownStageTotal);
    const now = unit(t.upTo);
    const made = lvComplete(now.state);
    orders.push({
      line: "LV", mo: o.mo, soi: o.soi, product: o.product ?? o.bom, fgCode: o.fgCode, orderQty: o.planQty,
      made, madeToday: Math.max(0, made - lvComplete(unit(t.before).state)),
      // the panels have no weekly plan by day: due by their monthly plan's end
      plannedToday: null, lastPlanDay: monthPlanEnd(o),
      fg: lvClosedUnits(lvClosed, o.mo, now.parts), onHold: isOnHold(o),
    });
  }
  return buildDailyReport(orders, dayISO);
}

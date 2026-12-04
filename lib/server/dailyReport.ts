import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { closedOf } from "./closeoutClosings";
import { trCompleteOf, trSetsOf } from "./masterTracker";
import { lvClosedUnits } from "./lvTracker";
import { buildDailyReport, monthEndISO, type ReportOrder } from "@/lib/domain/dailyReport";
import { monthLabelSortKey, parseISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { isOnHold } from "@/lib/domain/hold";
import { lvComplete } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";

// The management's daily production report (spec #130), gathered from what the
// app records: the Orders Registry, the Daily log, the weekly plans and the
// Close-out log. The figures are made in lib/domain/dailyReport.ts.

type Totals = (mo: string, dept: string, item: string) => number;

/** Every MO × stage × component total of the Daily log written before `before`. */
async function totalsBefore(before: Date): Promise<Totals> {
  const rows = await prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { not: null }, date: { lt: before } }, _sum: { qty: true } });
  const m = new Map(rows.map((r) => [`${r.mo}|${r.dept}|${r.item}`, r._sum.qty ?? 0]));
  return (mo, dept, item) => m.get(`${mo}|${dept}|${item}`) ?? 0;
}

/** The transformers' weekly plans by MO, read off the NEWEST plan that lists it
 *  (by its start day, a new year's week 1 after week 52): the units due on the
 *  day (as sets: the least of its components) and the last day it gives. */
async function weeklyPlanOf(mos: string[], dayISO: string): Promise<Map<string, { today: number | null; last: string }>> {
  const rows = await prisma.planSchedule.findMany({
    where: { mo: { in: mos } },
    select: { planNo: true, mo: true, item: true, ovenDate: true, qty: true, plan: { select: { startDate: true } } },
  });
  const rank = (r: (typeof rows)[number]) => r.plan.startDate.getTime() * 1000 + r.planNo;
  const newest = new Map<string, number>(); // mo → the newest plan's rank
  for (const r of rows) newest.set(r.mo, Math.max(newest.get(r.mo) ?? -Infinity, rank(r)));
  const out = new Map<string, { today: number | null; last: string }>();
  const due = new Map<string, Map<string, number>>(); // mo → item → qty due on the day
  for (const r of rows) {
    if (rank(r) !== newest.get(r.mo)) continue;
    const day = r.ovenDate.toISOString().slice(0, 10);
    const o = out.get(r.mo) ?? { today: null, last: day };
    if (day > o.last) o.last = day;
    out.set(r.mo, o);
    if (day !== dayISO) continue;
    const items = due.get(r.mo) ?? new Map<string, number>();
    items.set(r.item, (items.get(r.item) ?? 0) + r.qty);
    due.set(r.mo, items);
  }
  for (const [mo, items] of due) out.get(mo)!.today = Math.min(...items.values());
  return out;
}

/** The last day of the newest monthly plan an order came with, or null. */
function monthPlanEnd(o: { months: string; source: string | null }): string | null {
  const month = (o.months || o.source || "").split(",").map((s) => s.trim()).filter(Boolean).sort((x, y) => monthLabelSortKey(x) - monthLabelSortKey(y)).pop();
  return month ? monthEndISO(month) : null;
}

/** An order the day's report lists: one that was open on the day (made by then,
 *  not closed before it), or any the day moved. */
function onTheDay(o: { status: string; createdAt: Date; closedAt: Date | null; autoClosedAt: Date | null }, day: Date, next: Date, moved: boolean): boolean {
  if (moved) return true;
  if (o.createdAt >= next) return false;
  const closed = o.closedAt ?? o.autoClosedAt;
  return o.status === "open" || (closed !== null && closed >= day);
}

/** The report of a factory day for both lines: open orders, and any other the day moved. */
export async function getDailyReport(dayISO: string) {
  const day = parseISODate(dayISO);
  if (!day) throw new Error(`Not a day: ${dayISO}`);
  const next = parseISODate(addDaysISO(dayISO, 1))!;
  const [tr, lv, upTo, before] = await Promise.all([loadMasterOrdersOf("TR"), loadMasterOrdersOf("LV"), totalsBefore(next), totalsBefore(day)]);
  const [trClosed, lvClosed, plans] = await Promise.all([
    closedOf(tr.map((o) => o.mo), "TR"),
    closedOf(lv.map((o) => o.mo), "LV"),
    weeklyPlanOf(tr.map((o) => o.mo), dayISO),
  ]);

  const orders: ReportOrder[] = [];
  for (const o of tr) {
    const made = trCompleteOf(o, (dept, it) => upTo(o.mo, dept, it));
    const madeBefore = trCompleteOf(o, (dept, it) => before(o.mo, dept, it));
    if (!onTheDay(o, day, next, made !== madeBefore)) continue;
    const plan = plans.get(o.mo);
    orders.push({
      line: "TR", mo: o.mo, soi: o.soi, product: o.bom, fgCode: o.fgCode, orderQty: o.planQty, made, madeBefore,
      // an order no weekly plan has yet is due by its monthly plan's end, as the panels are
      plannedToday: plan?.today ?? null, lastPlanDay: plan?.last ?? monthPlanEnd(o),
      fg: trSetsOf(o, (it) => trClosed(o.mo, it)), onHold: isOnHold(o),
    });
  }
  for (const o of lv) {
    const kind = mbKindOf(o);
    const completeBy = (t: Totals) => lvComplete(lvUnitFromSums(o.planQty, (item, dept) => t(o.mo, dept, item), kind, shownStageTotal).state);
    const made = completeBy(upTo);
    const madeBefore = completeBy(before);
    if (!onTheDay(o, day, next, made !== madeBefore)) continue;
    orders.push({
      line: "LV", mo: o.mo, soi: o.soi, product: o.product ?? o.bom, fgCode: o.fgCode, orderQty: o.planQty, made, madeBefore,
      // the panels have no weekly plan by day: due by their monthly plan's end
      plannedToday: null, lastPlanDay: monthPlanEnd(o),
      fg: lvClosedUnits(lvClosed, o.mo, lvUnitFromSums(o.planQty, () => 0, kind).parts),
      onHold: isOnHold(o),
    });
  }
  return buildDailyReport(orders, dayISO);
}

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

/** The transformers' weekly plans by MO: the units due on the day (the newest
 *  plan's, as sets: the least of its components) and the last day any plan gives it. */
async function weeklyPlanOf(mos: string[], dayISO: string): Promise<Map<string, { today: number | null; last: string }>> {
  const rows = await prisma.planSchedule.findMany({ where: { mo: { in: mos } }, select: { planNo: true, mo: true, item: true, ovenDate: true, qty: true } });
  const out = new Map<string, { today: number | null; last: string }>();
  const newest = new Map<string, number>(); // mo|item|day → the newest plan that gives it
  for (const r of rows) {
    const day = r.ovenDate.toISOString().slice(0, 10);
    const o = out.get(r.mo) ?? { today: null, last: day };
    if (day > o.last) o.last = day;
    out.set(r.mo, o);
    const k = `${r.mo}|${r.item}|${day}`;
    newest.set(k, Math.max(newest.get(k) ?? 0, r.planNo));
  }
  const today = new Map<string, Map<string, number>>(); // mo → item → qty due on the day
  for (const r of rows) {
    if (r.ovenDate.toISOString().slice(0, 10) !== dayISO || newest.get(`${r.mo}|${r.item}|${dayISO}`) !== r.planNo) continue;
    const items = today.get(r.mo) ?? new Map<string, number>();
    items.set(r.item, (items.get(r.item) ?? 0) + r.qty);
    today.set(r.mo, items);
  }
  for (const [mo, items] of today) out.get(mo)!.today = Math.min(...items.values());
  return out;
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
    if (o.status !== "open" && made === madeBefore) continue;
    const plan = plans.get(o.mo);
    orders.push({
      line: "TR", mo: o.mo, soi: o.soi, product: o.bom, fgCode: o.fgCode, orderQty: o.planQty, made, madeBefore,
      plannedToday: plan?.today ?? null, lastPlanDay: plan?.last ?? null,
      fg: trSetsOf(o, (it) => trClosed(o.mo, it)), onHold: isOnHold(o),
    });
  }
  for (const o of lv) {
    const kind = mbKindOf(o);
    const completeBy = (t: Totals) => lvComplete(lvUnitFromSums(o.planQty, (item, dept) => t(o.mo, dept, item), kind, shownStageTotal).state);
    const made = completeBy(upTo);
    const madeBefore = completeBy(before);
    if (o.status !== "open" && made === madeBefore) continue;
    const month = (o.months || o.source || "").split(",").map((s) => s.trim()).filter(Boolean).sort((a, b) => monthLabelSortKey(a) - monthLabelSortKey(b)).pop();
    orders.push({
      line: "LV", mo: o.mo, soi: o.soi, product: o.product ?? o.bom, fgCode: o.fgCode, orderQty: o.planQty, made, madeBefore,
      plannedToday: null, lastPlanDay: month ? monthEndISO(month) : null,
      fg: lvClosedUnits(lvClosed, o.mo, lvUnitFromSums(o.planQty, () => 0, kind).parts),
      onHold: isOnHold(o),
    });
  }
  return buildDailyReport(orders, dayISO);
}

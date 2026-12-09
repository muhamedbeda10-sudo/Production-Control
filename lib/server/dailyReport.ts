import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { closedOf } from "./closeoutClosings";
import { lvClosedUnits } from "./lvTracker";
import { buildDailyReport, monthPlanEnd, onTheDay, type ReportOrder } from "@/lib/domain/dailyReport";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { parseISODate } from "@/lib/domain/dates";
import { isOnHold } from "@/lib/domain/hold";
import { isShiftCode, type ShiftCode } from "@/lib/domain/shifts";
import { lvComplete } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { trCompleteOf, trSetsOf } from "@/lib/domain/trackerSets";
import { engineDailyOrders } from "./tracking";

// The management's daily production report (spec #130), gathered from what the
// app records: the Orders Registry, the Daily log, the weekly plans and the
// Close-out log. The figures are made in lib/domain/dailyReport.ts.

/** The stages a complete unit is counted at: the transformers' Painting (Shot
 *  blast for the core), the panels' Painting — all the report reads of the log. */
const FINAL_DEPTS = ["Painting", "ShotBlast"];

type Totals = (mo: string, dept: string, item: string) => number;
const keyOf = (mo: string, dept: string, item: string) => `${mo}|${dept}|${item}`;

type DayRow = { mo: string; dept: string; item: string; qty: number; shift: string | null };

/** The final stages' totals before the day (one grouped read of the log), and
 *  the day's own rows of each order in the order they were recorded. */
async function finalTotals(day: Date, next: Date): Promise<{ before: Map<string, number>; today: Map<string, DayRow[]> }> {
  const [sums, rows] = await Promise.all([
    // an opening balance (Daily log → Opening) is what stood BY its day — never that day's output
    prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, OR: [{ date: { lt: day } }, { source: "opening", date: { lt: next } }] }, _sum: { qty: true } }),
    prisma.handoverEntry.findMany({
      where: { mo: { not: null }, dept: { in: FINAL_DEPTS }, date: { gte: day, lt: next }, source: { not: "opening" } },
      select: { mo: true, dept: true, item: true, qty: true, shift: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const today = new Map<string, DayRow[]>();
  for (const r of rows) {
    const list = today.get(r.mo!) ?? [];
    if (!list.length) today.set(r.mo!, list);
    list.push({ ...r, mo: r.mo! });
  }
  return { before: new Map(sums.map((r) => [keyOf(r.mo!, r.dept, r.item), r._sum.qty ?? 0])), today };
}

/** An order's complete units by the day's end, made on the day, and on each
 *  shift: the day's rows applied in the order they were recorded, each unit to
 *  the shift whose record completed it (a row with no shift: the day's total
 *  alone). `upTo` reads its totals by the day's end. */
function madeOf(mo: string, complete: (totals: Totals) => number, t: Awaited<ReturnType<typeof finalTotals>>) {
  const added = new Map<string, number>();
  const upTo: Totals = (m, dept, item) => (t.before.get(keyOf(m, dept, item)) ?? 0) + (added.get(keyOf(m, dept, item)) ?? 0);
  const start = complete(upTo);
  let now = start;
  const by: Record<ShiftCode, number> = { S9: 0, S11: 0 };
  const rows = t.today.get(mo) ?? [];
  rows.forEach((r, i) => {
    const k = keyOf(r.mo, r.dept, r.item);
    added.set(k, (added.get(k) ?? 0) + r.qty);
    // the units are counted where a run of one shift's rows ends
    if (rows[i + 1]?.shift === r.shift) return;
    const next = complete(upTo);
    if (r.shift && isShiftCode(r.shift)) by[r.shift] += next - now;
    now = next;
  });
  return { figures: { made: now, madeToday: Math.max(0, now - start), madeDay: Math.max(0, by.S9), madeNight: Math.max(0, by.S11) }, upTo };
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

/** The report of a factory day for both lines: open orders, and any other the day moved. Its made figures and delays
 *  are the tracking engine's (the plans, recorded through Read papers); transferred to FG and on hold stay the app's
 *  own (the Close-out log, the Orders Registry). Without engine inputs it falls back to the old count below. */
export async function getDailyReport(dayISO: string) {
  const day = parseISODate(dayISO);
  if (!day) throw new Error(`Not a day: ${dayISO}`);
  const engine = await engineDailyOrders(dayISO).catch((e) => { console.error("daily report: the tracking engine failed", e); return null; });
  if (engine) {
    const [allTr, allLv] = await Promise.all([loadMasterOrdersOf("TR"), loadMasterOrdersOf("LV")]);
    const byMo = new Map([...allTr, ...allLv].map((o) => [o.mo, o]));
    const mos = (line: "TR" | "LV") => engine.filter((o) => o.line === line).map((o) => o.mo);
    const [trClosed, lvClosed] = await Promise.all([closedOf(mos("TR"), "TR"), closedOf(mos("LV"), "LV")]);
    const orders: ReportOrder[] = engine.map((e) => {
      const o = byMo.get(e.mo);
      if (!o) return { ...e, fg: 0, onHold: false };
      const fg = e.line === "TR"
        ? trSetsOf(o, (it) => trClosed(o.mo, it))
        : lvClosedUnits(lvClosed, o.mo, lvUnitFromSums(o.planQty, () => 0, mbKindOf(o), shownStageTotal).parts);
      return { ...e, fg, onHold: isOnHold(o) };
    });
    return buildDailyReport(orders, dayISO);
  }
  const next = parseISODate(addDaysISO(dayISO, 1))!;
  const [allTr, allLv, t] = await Promise.all([loadMasterOrdersOf("TR"), loadMasterOrdersOf("LV"), finalTotals(day, next)]);
  const tr = allTr.filter((o) => onTheDay(o, day, next, t.today.has(o.mo)));
  const lv = allLv.filter((o) => onTheDay(o, day, next, t.today.has(o.mo)));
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
      ...madeOf(o.mo, (totals) => trCompleteOf(o, (dept, it) => totals(o.mo, dept, it)), t).figures,
      // an order no weekly plan has yet is due by its monthly plan's end, as the panels are
      plannedToday: plan?.today ?? null, lastPlanDay: plan?.last ?? monthPlanEnd(o),
      fg: trSetsOf(o, (it) => trClosed(o.mo, it)), onHold: isOnHold(o),
    });
  }
  for (const o of lv) {
    const kind = mbKindOf(o);
    const unit = (totals: Totals) => lvUnitFromSums(o.planQty, (item, dept) => totals(o.mo, dept, item), kind, shownStageTotal);
    const { figures, upTo } = madeOf(o.mo, (totals) => lvComplete(unit(totals).state), t);
    orders.push({
      line: "LV", mo: o.mo, soi: o.soi, product: o.product ?? o.bom, fgCode: o.fgCode, orderQty: o.planQty,
      ...figures,
      // the panels have no weekly plan by day: due by their monthly plan's end
      plannedToday: null, lastPlanDay: monthPlanEnd(o),
      fg: lvClosedUnits(lvClosed, o.mo, unit(upTo).parts), onHold: isOnHold(o),
    });
  }
  return buildDailyReport(orders, dayISO);
}

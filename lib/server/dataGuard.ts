import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "@/lib/server/loads";
import { getOpenCloseoutRows } from "@/lib/server/closeout";
import { GUARD_KIND_TAB, guardFindings, type GuardFinding, type GuardInput } from "@/lib/domain/dataGuard";
import { ITEMS, itemEligible, ospOf, parseExcludedItems } from "@/lib/domain/constants";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayStart, parseISODate, toISODate } from "@/lib/domain/dates";
import { isLvItem } from "@/lib/domain/meterBox";
import { LV_PRESS } from "@/lib/domain/lv";
import { countsFor } from "@/lib/domain/productivity";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";

// What the data guard reads (lib/domain/dataGuard.ts): the day's records
// from the plant's own tables and loaders — both lines, as the nightly
// guard and the assistant's look at them.

async function readGuardInput(todayISO: string): Promise<GuardInput> {
  const day = parseISODate(todayISO)!;
  // today's entries: dated today, or recorded today for an earlier day (a
  // backfill) — what a department produced today
  const from = factoryDayStart(todayISO)!;
  const to = factoryDayStart(addDaysISO(todayISO, 1))!;
  const orders = (await loadMasterOrdersOf("TR")).filter((o) => o.status === "open");
  const [entries, roster, stops, closeoutNeedsMo, closeoutReady, sums, returns] = await Promise.all([
    prisma.handoverEntry.findMany({ where: { OR: [{ date: day }, { createdAt: { gte: from, lt: to } }] }, select: { item: true, qty: true, dept: true } }),
    prisma.shiftEntry.findMany({ where: { date: day }, select: { dept: true, present: true } }),
    prisma.machineDowntime.findMany({ where: { isOpen: true }, include: { machine: { select: { code: true, dept: true } } } }),
    getOpenCloseoutRows("needsMo"),
    getOpenCloseoutRows("toClose"),
    // the ledger's own sums per open order, stage and component — the
    // tracker shows them capped at the order, the guard wants what was recorded
    prisma.handoverEntry.groupBy({ by: ["mo", "dept", "item"], where: { mo: { in: orders.map((o) => o.mo) } }, _sum: { qty: true } }),
    prisma.returnEntry.findMany({ where: { status: "open" }, orderBy: { id: "asc" } }),
  ]);
  const recorded = new Map(sums.map((r) => [`${r.mo}|${r.dept}|${r.item}`, r._sum.qty ?? 0]));
  const rec = (mo: string, dept: string, item: string) => recorded.get(`${mo}|${dept}|${item}`) ?? 0;
  const saved = new Map<string, number>();
  for (const r of roster) saved.set(r.dept, (saved.get(r.dept) ?? 0) + (r.present ? 1 : 0));
  return {
    todayISO,
    // a department produced when the ledger holds its output, by the shift log's own rule
    producedDepts: ROSTER_DEPTS.filter((d) => entries.some((e) => e.qty > 0 && countsFor(d, e.dept === LV_PRESS ? "Punching" : e.dept, isLvItem(e.item)))),
    savedDepts: [...saved].map(([dept, people]) => ({ dept, people })),
    openStops: stops.map((s) => ({ id: s.id, machine: s.machine?.code ?? s.customName ?? "Unlisted equipment", dept: s.machine?.dept ?? s.customDept ?? "?", startedISO: toISODate(s.date) })),
    closeoutNeedsMo: closeoutNeedsMo.map((r) => ({ id: r.id, dateISO: r.dateISO, product: r.product, soi: r.soi, qty: r.qty })),
    closeoutReady: closeoutReady.map((r) => ({ id: r.id, dateISO: r.dateISO, product: r.product, closeoutMo: r.closeoutMo, qty: r.qty })),
    orders: orders.map((o) => {
      const excluded = parseExcludedItems(o.excludedItems);
      return {
        mo: o.mo, bom: o.bom, required: o.planQty,
        items: ITEMS.map((item) => ({ item, osp: ospOf(o, item), cut: rec(o.mo, "Cut", item), weld: rec(o.mo, "Welding", item), shp: rec(o.mo, "ShotBlast", item), paint: rec(o.mo, "Painting", item), excluded: excluded.has(item) || !itemEligible(item, o) })),
      };
    }),
    openReturns: returns.map((r) => ({ id: r.id, dateISO: toISODate(r.date), toDept: r.toDept, bom: r.bom, mo: r.mo ?? "", item: r.item, qty: r.qty })),
  };
}

/** Today's findings, read fresh — those of the screens hidden from the
 *  person left out. */
export async function dataGuardFindings(todayISO: string, hidden: ReadonlySet<string>): Promise<GuardFinding[]> {
  return guardFindings(await readGuardInput(todayISO)).filter((f) => { const tab = GUARD_KIND_TAB[f.kind]; return !tab || !hidden.has(tab); });
}

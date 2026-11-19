import "server-only";
import { prisma } from "@/lib/db";
import { dayNumber, factoryToday, parseISODate, toISODate } from "@/lib/domain/dates";
import { lvOrdersFrom, recordsUpTo, replayDay, totalsOf, trOrdersFrom } from "@/lib/domain/floorAsOf";
import type { FloorTrOrder } from "@/lib/domain/floor3d";
import { floorDelivered, floorDeliveredOn, floorLots, lotOrderKey, lotWait, type FloorDated, type FloorDeliveredDay, type FloorLot, type FloorRecord } from "@/lib/domain/floor3d";
import { lvJourney, trJourney, type FloorJourney } from "@/lib/domain/floorJourney";
import { lotNextHours } from "@/lib/domain/floorQueue";
import { loadFirstDueAll, loadMasterOrdersOf } from "@/lib/server/loads";
import type { ProductLine } from "@/lib/domain/lines";
import { tierForOrder } from "@/lib/domain/stdEngine";
import { getStageCapacity, getStdData } from "@/lib/server/standardTimes";
import { getLvTracker } from "@/lib/server/lvTracker";
import { getMasterTracker } from "@/lib/server/masterTracker";
import { withLine } from "@/lib/server/line";

// The 3D FLOOR's data (/floor): the pieces each department has finished and
// the next has not taken, read off the two Plan Trackers' own rows — so a
// figure here is the tracker's, capped and counted the same way — and, off
// the open orders' dated records in the ledger, how long each lot has stood
// where it is and what was delivered today — or, asked for an earlier day,
// the floor as those records had it at that day's end
// (lib/domain/floorAsOf.ts). Read only.

export interface FloorData {
  /** Every lot standing on the floor, both lines. */
  lots: FloorLot[];
  /** The pieces the open orders have delivered, a line. */
  delivered: Record<ProductLine, number>;
  /** What they delivered today, a line: the ledger's delivery records dated the factory's day. */
  deliveredToday: Record<ProductLine, FloorDeliveredDay>;
  /** The day the floor is shown on — today, or the earlier day asked for: the waits and "today's" deliveries are reckoned on it. */
  todayISO: string;
  /** The earlier day the floor is shown as it stood at the end of — null for the floor as it is now. */
  asOfISO: string | null;
  /** Each bay's man-hours a working day, by its stage's name — what the work waiting for it is measured against
   *  (floorQueues, over the lots' own `nextHours`). */
  capacity: Record<string, number>;
  /** The journey of each order with a piece on the floor, by its key (lotOrderKey): its parts through their stages, and the day the weekly plans first promise it. */
  journeys: Record<string, FloorJourney>;
}

/** The floor, both lines: as it is now, or — `day` an earlier day it can show (replayDay) — as the open orders'
 *  records had it at the end of that day. */
export async function getFloor({ day }: { day?: string | null } = {}): Promise<FloorData> {
  // the orders' registry and their first promised days are the trackers' own reads (request-cached)
  const [tr, lv, std, capacity, due, registry] = await Promise.all([withLine("TR", () => getMasterTracker()), getLvTracker(), getStdData(), getStageCapacity(), loadFirstDueAll(), loadMasterOrdersOf("TR")]);
  const asOfISO = replayDay(day, toISODate(factoryToday()));
  // the day shown: every wait, and "today's" deliveries, are reckoned on it
  const today = asOfISO ? parseISODate(asOfISO)! : factoryToday();
  const todayNo = dayNumber(today);
  const lvOrders = lv.map((o) => ({ mo: o.mo, bom: o.bom, soi: o.soi, product: o.product, colorRal: o.colorRal, status: o.status, urgent: o.urgent, onHold: o.hold.onHold, mbKind: o.mbKind, state: o.state, parts: o.parts }));
  const mos = [...tr, ...lv].filter((o) => o.status === "open").map((o) => o.mo);
  // the open orders' records by day, and no other's: the ledger only grows
  const sums = mos.length === 0 ? [] : await prisma.handoverEntry.groupBy({
    by: ["mo", "item", "dept", "date"],
    where: { mo: { in: mos } },
    _sum: { qty: true },
  });
  const every: FloorRecord[] = sums.flatMap((e) => (e.mo ? [{ mo: e.mo, item: e.item, dept: e.dept, d: dayNumber(e.date), qty: e._sum.qty ?? 0 }] : []));
  // on an earlier day: the records up to its end, and the trackers' rows with their figures as those had them
  const records = asOfISO ? recordsUpTo(every, todayNo) : every;
  const total = asOfISO ? totalsOf(records) : null;
  const trRows = total ? trOrdersFrom(tr, total) : tr;
  const trShown = trRows.map(trOrderOf);
  const lvShown = total ? lvOrdersFrom(lvOrders, total) : lvOrders;
  // "mo|item|dept" → the days and pieces
  const dated = new Map<string, FloorDated[]>();
  for (const e of records) {
    const key = `${e.mo}|${e.item}|${e.dept}`;
    const list = dated.get(key);
    if (list) list.push(e); else dated.set(key, [e]);
  }
  const none: FloorDated[] = [];
  // what one piece of a transformer's lot is worth at its next stage: by its order's KVA class — its FG code's
  // first, as every other screen classes it
  const tierOf = new Map(registry.map((o) => [o.mo, tierForOrder(std, o)]));
  const lots = floorLots(trShown, lvShown, (lot) => lotWait(lot, (mo, item, dept) => dated.get(`${mo}|${item}|${dept}`) ?? none, todayNo))
    .map((lot) => ({ ...lot, nextHours: lotNextHours(std, lot.line === "TR" ? tierOf.get(lot.mo) ?? null : null, lot) }));
  // the journey of each order that has a piece on the floor: the only ones the page can pick
  const standing = new Set(lots.map(lotOrderKey));
  const dueISO = (mo: string) => (due.has(mo) ? toISODate(new Date(due.get(mo)!)) : null);
  const journeys: Record<string, FloorJourney> = {};
  const journey = (line: ProductLine, mo: string, of: () => FloorJourney) => {
    const key = lotOrderKey({ line, mo });
    if (standing.has(key)) journeys[key] = of();
  };
  // a transformer's is its tracker row's own peek; a panel's its tracker's state, a part at a time
  for (const o of trRows) journey("TR", o.mo, () => trJourney(o, dueISO(o.mo)));
  for (const o of lvShown) journey("LV", o.mo, () => lvJourney(o, dueISO(o.mo)));
  return { lots, delivered: floorDelivered(trShown, lvShown), deliveredToday: floorDeliveredOn(records, trShown, lvShown, todayNo), todayISO: toISODate(today), asOfISO, capacity, journeys };
}

/** A transformer tracker row as the floor reads it. */
function trOrderOf(o: Awaited<ReturnType<typeof getMasterTracker>>[number]): FloorTrOrder {
  return { mo: o.mo, bom: o.bom, soi: o.soi, kva: o.kva, colorRal: o.colorRal, status: o.status, urgent: o.urgent, onHold: o.hold.onHold, required: o.required, items: o.items };
}

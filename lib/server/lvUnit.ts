import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { LV_ITEMS, lvUnitFromSums, mbKindOf, type MbKind, type MbPartState } from "@/lib/domain/meterBox";
import type { LvState } from "@/lib/domain/lv";
import { isOnHold } from "@/lib/domain/hold";
import { SHEET_ORDER_SELECT } from "@/lib/domain/sheetOrder";

// LV orders' positions read off the ledger — a panel's chain, or a meter
// box's parts and the box they make (lib/domain/meterBox.ts). Every write
// that judges the chain reads it here, through the transaction that holds
// the order's lock, so the tracker, the worklists, the machine cards, the
// Daily log and the assistant all judge one order the same way.

type Db = Prisma.TransactionClient | typeof prisma;

export interface LvUnitRead {
  bom: string;
  required: number;
  kind: MbKind | null;
  state: LvState;
  parts: MbPartState[] | null;
  /** On hold on the tracker: nothing is recorded on it until it is released. */
  hold: { onHold: boolean };
}

const ORDER_SELECT = { ...SHEET_ORDER_SELECT, bom: true, planQty: true, line: true, product: true, mbKind: true, holdAt: true } as const;
type OrderRow = { mo: string; bom: string; planQty: number; line: string; family: string; product: string | null; mbKind: string | null; holdAt: Date | null };
type Add = { mo: string; item: string; dept: string; qty: number };

/** One order's state from the sums — null when it is not an LV order. */
function unitOf(o: OrderRow | null, total: ReadonlyMap<string, number>, add?: Add): LvUnitRead | null {
  if (!o || o.line !== "LV") return null;
  const kind = mbKindOf(o);
  const sum = (item: string, dept: string) =>
    (total.get(`${o.mo}|${item}|${dept}`) ?? 0) + (add && add.mo === o.mo && add.item === item && add.dept === dept ? add.qty : 0);
  return { bom: o.bom, required: o.planQty, kind, ...lvUnitFromSums(o.planQty, sum, kind), hold: { onHold: isOnHold(o) } };
}

/** One order's state. `excludeIds` leaves rows out (an edit's or a delete's
 *  own); `add` counts a row that is about to be written. Null when the MO is
 *  not an LV order. */
export async function readLvUnit(
  db: Db,
  mo: string,
  opts: { excludeIds?: number[]; add?: { item: string; dept: string; qty: number } } = {},
): Promise<LvUnitRead | null> {
  const ids = opts.excludeIds ?? [];
  const [order, sums] = await Promise.all([
    db.masterOrder.findUnique({ where: { mo }, select: ORDER_SELECT }),
    db.handoverEntry.groupBy({
      by: ["item", "dept"],
      where: { mo, item: { in: [...LV_ITEMS] }, ...(ids.length ? { id: { notIn: ids } } : {}) },
      _sum: { qty: true },
    }),
  ]);
  const total = new Map(sums.map((s) => [`${mo}|${s.item}|${s.dept}`, s._sum.qty ?? 0]));
  return unitOf(order && { ...order, mo }, total, opts.add && { ...opts.add, mo });
}

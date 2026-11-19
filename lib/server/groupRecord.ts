import "server-only";
import type { MasterOrder, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { DELIVERED_STAGE, SHOTBLAST_STAGE, applicableItems, isPaintExempt, ospOf, type Item } from "@/lib/domain/constants";
import { HELD_ROOM, aheadWithRoom, capsFor, spreadOverGroup, spreadWeeksFirst, type Ahead, type GroupMember as SpreadMember } from "@/lib/domain/groupSpread";
import { isOnHold } from "@/lib/domain/hold";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { SHEET_ORDER_SELECT, firstDueByMo, inFillOrder, type FirstDue } from "@/lib/domain/sheetOrder";

// Recording on a BOM group row: the member orders in the fill order, their
// totals per stage for one component, and how a change spreads over them.
// ONE place for it, shared by the action that writes it (recordGroupOutput in
// app/worklist/actions.ts) and the assistant's preview of the same record —
// so what the approval card says is what the action does.

export interface GroupMember {
  mo: string;
  /** Not in the registry: still recordable, as the worklists always allowed. */
  o: MasterOrder | undefined;
  /** The order needs this component (AR/MB only by rule or the planner's tick). */
  eligible: boolean;
  cut: number;
  weld: number;
  paint: number;
  shp: number;
  delivered: number;
}

/** The members in the fill order (inFillOrder), or null when one of them is on another
 *  BOM — or exists nowhere: an MO outside the registry is still recordable
 *  when a plan or the daily log already names it (as recordOutput allows),
 *  but a mistyped one, with no quantity to bound it, would take every piece
 *  the real orders cannot. Read through the given client — a transaction's,
 *  when the write reads them again under the orders' locks. */
export async function loadGroupMembers(bom: string, item: string, mos: readonly string[], db: Prisma.TransactionClient | typeof prisma = prisma): Promise<GroupMember[] | null> {
  const [orders, sums, due] = await Promise.all([
    db.masterOrder.findMany({ where: { mo: { in: [...mos] } } }),
    db.handoverEntry.groupBy({ by: ["mo", "dept"], where: { mo: { in: [...mos] }, item }, _sum: { qty: true } }),
    loadFirstDue(db, mos),
  ]);
  const orderOf = new Map(orders.map((o) => [o.mo, o]));
  for (const mo of mos) {
    if (orderOf.has(mo) || sums.some((s) => s.mo === mo)) continue;
    const known =
      (await db.planSchedule.findFirst({ where: { bom, mo }, select: { id: true } })) ??
      (await db.planOrder.findFirst({ where: { bom, mo }, select: { id: true } })) ??
      (await db.handoverEntry.findFirst({ where: { bom, mo }, select: { id: true } }));
    if (!known) return null;
  }
  const sumOf = (mo: string, d: string) => sums.find((s) => s.mo === mo && s.dept === d)?._sum.qty ?? 0;
  const members: GroupMember[] = [];
  // the fill order, whatever order the screen sent: a typed total fills
  // the MO the weekly plan promised first, then down the monthly sheet
  for (const mo of inFillOrder(mos, orders, due)) {
    const o = orderOf.get(mo);
    if (o && o.bom !== bom) return null;
    // AR/MB the order doesn't need (rule or manual N/A) can't receive output
    const eligible = o ? applicableItems(o).includes(item as Item) : !["AR", "MB"].includes(item);
    members.push({
      mo,
      o,
      eligible,
      cut: sumOf(mo, "Cut"),
      weld: sumOf(mo, "Welding"),
      paint: sumOf(mo, "Painting"),
      shp: sumOf(mo, SHOTBLAST_STAGE),
      delivered: sumOf(mo, DELIVERED_STAGE),
    });
  }
  return members;
}

/** One group member's ledger total at a stage, as loadGroupMembers read it. */
export function memberAt(m: GroupMember, dept: string): number {
  switch (dept) {
    case "Cut": return m.cut;
    case "Welding": return m.weld;
    case "Painting": return m.paint;
    case SHOTBLAST_STAGE: return m.shp;
    default: return m.delivered;
  }
}

/** The group's total at one stage. */
export function groupTotal(members: readonly GroupMember[], dept: string): number {
  return members.reduce((s, m) => s + memberAt(m, dept), 0);
}

/** The same total as the tracker shows it: each member capped at its order's
 *  quantity — what a group cell's typed total was worked out from. */
export function groupShownTotal(members: readonly GroupMember[], dept: string): number {
  return members.reduce((s, m) => s + shownStageTotal(memberAt(m, dept), m.o?.planQty ?? 0), 0);
}

/** How a change of `delta` pieces lands on the members: each takes up to its
 *  own chain headroom in the fill order, a reduction comes off the last
 *  ones first — the tracker's own rule (lib/domain/groupSpread). */
export function spreadGroupChange(
  members: readonly GroupMember[], dept: string, item: string, delta: number,
  /** A further ceiling on what each MO may take, MO → pieces (Fabrication's
   *  material nested for the order); an MO missing from it takes nothing. */
  addCap?: ReadonlyMap<string, number>,
  /** Typed on the Plan Tracker's merged row: what each weekly plan still
   *  asks of each MO (MO → pieces), the oldest plan first — filled first,
   *  oldest week first (spreadWeeksFirst). */
  weekNeeds?: readonly ReadonlyMap<string, number>[],
): ReturnType<typeof spreadOverGroup> {
  const room = memberRoom(members, dept, item, addCap);
  return weekNeeds?.length ? spreadWeeksFirst(room, weekNeeds, delta) : spreadOverGroup(room, delta);
}

/** The members on hold, by MO — the ones a spread leaves out. */
export const heldMembers = (members: readonly GroupMember[]): string[] => members.filter((m) => m.o && isOnHold(m.o)).map((m) => m.mo);

/** Each member's room at the stage — what it can still take, and give back.
 *  An order on hold has none: it takes no part in a spread until released. */
function memberRoom(members: readonly GroupMember[], dept: string, item: string, addCap?: ReadonlyMap<string, number>): SpreadMember[] {
  return members.map((m) => {
    if (m.o && isOnHold(m.o)) return { mo: m.mo, ...HELD_ROOM };
    const c = capsFor({
      required: m.o?.planQty ?? 0,
      cut: m.cut, weld: m.weld, paint: m.paint, shp: m.shp, delivered: m.delivered,
      osp: ospOf(m.o ?? {}, item as Item),
      eligible: m.eligible,
      paintExempt: isPaintExempt(item),
    }, dept);
    return { mo: m.mo, capAdd: addCap ? Math.min(c.add, Math.max(0, addCap.get(m.mo) ?? 0)) : c.add, capSub: c.sub };
  });
}

/** The open MOs of `bom` (transformers, not on hold) that come BEFORE `mo`
 *  in the fill order and can still take `item` at `dept` — what recording
 *  on `mo` alone jumps over. Empty when `mo` is first, or the ones ahead
 *  are full, or `mo` is not one of the BOM's open orders. */
export async function aheadInFillOrder(bom: string, mo: string, item: string, dept: string): Promise<Ahead[]> {
  const open = await prisma.masterOrder.findMany({ where: { bom, line: "TR", status: "open", holdAt: null }, select: { mo: true } });
  const mos = open.map((o) => o.mo);
  if (mos.length < 2 || !mos.includes(mo)) return [];
  const members = await loadGroupMembers(bom, item, mos);
  return members ? aheadWithRoom(memberRoom(members, dept, item), mo) : [];
}

type Db = Pick<Prisma.TransactionClient, "masterOrder" | "planSchedule">;

/** These MOs' first promised delivery in the weekly plans — the first key
 *  of the fill order (firstDueByMo). */
export async function loadFirstDue(db: Pick<Db, "planSchedule">, mos: readonly string[]): Promise<FirstDue> {
  const rows = await db.planSchedule.groupBy({ by: ["mo"], where: { mo: { in: [...mos] } }, _min: { ovenDate: true } });
  return firstDueByMo(rows.map((r) => ({ mo: r.mo, ovenDate: r._min.ovenDate })));
}

/** A group's MOs in the fill order (inFillOrder), read through the
 *  given client — a transaction's, when the write runs in one. */
export async function fillOrderedMos(db: Db, mos: readonly string[]): Promise<string[]> {
  const [orders, due] = await Promise.all([
    db.masterOrder.findMany({ where: { mo: { in: [...mos] } }, select: SHEET_ORDER_SELECT }),
    loadFirstDue(db, mos),
  ]);
  return inFillOrder(mos, orders, due);
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { SHOTBLAST_STAGE, isItem, isPaintExempt, ospOf } from "@/lib/domain/constants";
import { LV_ITEM, LV_PRESS, isLvStep, lvChainViolation, type LvState } from "@/lib/domain/lv";
import { isLvItem, isLvPartItem, isPressItem, lvItemLabel, lvUnitViolation, pressRefusalOn, wholeWord } from "@/lib/domain/meterBox";
import { readLvUnit } from "@/lib/server/lvUnit";
import { holdRefusal, isOnHold } from "@/lib/domain/hold";

// The physical chain — one rule enforced everywhere the log is written:
//   delivered ≤ finished ≤ … ≤ welded ≤ cut ≤ order qty   (per MO × item)
// where "finished" is the item's FINAL stage: SHOT BLAST for the paint-exempt
// core CF (welded → shot blasted → delivered), painting otherwise. Entries
// carrying an MO are checked against that MO's totals; entries without one
// are checked at BOM level (the chain holds for the aggregate too).
// The WHOLE chain is re-checked after the proposed change, so reducing or
// deleting an upstream entry can't leave downstream output hanging.
// Totals are all-time, so date edits can never break the chain by themselves.
//
// DELIVERED is typed by hand now; the rows once entered from the transfer notes
// may stand ahead of the finish recorded. That is not refused of itself: only
// a change that widens it is (Delivered raised, or the finish lowered), and
// the finish is recorded after it as usual.
//
// An order ON HOLD takes no new pieces at any stage until it is released: the
// same guard refuses whatever would leave more on it than the ledger holds
// now. A correction that only lowers a figure (the Daily log's edits and
// deletes) still goes through — the screens people record on refuse a held
// order both ways, before they get here.

/** The ids of the rows that are leaving (an edit's own row, a delete's rows). */
function leavingIds(opts: { excludeId?: number; excludeIds?: number[] }): number[] {
  return [...(opts.excludeId ? [opts.excludeId] : []), ...(opts.excludeIds ?? [])];
}

/** The rows that are leaving, kept out of the totals the chain is judged on. */
function excludeWhere(opts: { excludeId?: number; excludeIds?: number[] }) {
  const ids = leavingIds(opts);
  return ids.length > 0 ? { id: { notIn: ids } } : {};
}

/** The client the chain is read through: the app's, or the transaction a
 *  write is being made in (the same connection, so the read sees what the
 *  transaction already holds and needs no second connection). */
type Db = Prisma.TransactionClient | typeof prisma;

/** Arbitrary, fixed: the first key of the advisory lock an order's chain
 *  check takes (the second is the MO's hash) — its own, apart from the
 *  consumable limits' key. */
const ORDER_LOCK = 52_613;

/** Hold an order's ledger for the rest of the transaction: a second record on
 *  the same MO waits until this one is written (or refused), then reads the
 *  ledger it left. Without it two records at one stage both read the same
 *  totals, both pass the chain check and both count from the same figure —
 *  the ledger ends up with more welded than cut, or a total counted twice.
 *  Both lines take it: a panel's order and a transformer's. A caller holding
 *  several orders takes them in one order (sorted), so two never wait on
 *  each other. Released when the transaction ends. */
export async function lockOrder(tx: Prisma.TransactionClient, mo: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ORDER_LOCK}::int, hashtext(${mo})::int)`;
}

/** Hold several orders at once, always in the same order — whatever order
 *  the caller named them in — so two writes that share orders queue behind
 *  each other instead of each waiting on the other's. */
export async function lockOrders(tx: Prisma.TransactionClient, mos: Iterable<string>): Promise<void> {
  for (const mo of [...new Set([...mos].map((m) => m.trim()).filter(Boolean))].sort()) await lockOrder(tx, mo);
}

/** The key a ledger row's order is held by: its MO, or its BOM for a row with none (an old one). */
export const orderLockKey = (row: { mo?: string | null; bom: string }): string => (row.mo ?? "").trim() || `bom:${row.bom}`;

/** Why nothing is recorded on this MO right now — it is on hold on the Plan
 *  Tracker — or null. For the writes that do not come through the chain
 *  (a return, its re-delivery) and the assistant's cards. */
export async function orderHoldError(mo: string | null | undefined, db: Db = prisma): Promise<string | null> {
  const key = (mo ?? "").trim();
  if (!key) return null;
  const order = await db.masterOrder.findUnique({ where: { mo: key }, select: { holdAt: true } });
  return order && isOnHold(order) ? holdRefusal(key) : null;
}

type Change = { dept: string; qty: number; excludeId?: number; excludeIds?: number[] };

/** What the change does to each stage's total of this order (or BOM) × item,
 *  stage → pieces: a new row adds its quantity at its stage; an edit, the
 *  difference from what the row was; a delete takes off what leaves — at
 *  every stage the leaving rows stood on. */
async function stageDeltas(db: Db, scope: { mo?: string; bom?: string; item: string }, opts: Change): Promise<Map<string, number>> {
  const deltas = new Map([[opts.dept, opts.qty]]);
  const ids = leavingIds(opts);
  if (ids.length === 0) return deltas;
  const leaving = await db.handoverEntry.groupBy({ by: ["dept"], where: { ...scope, id: { in: ids } }, _sum: { qty: true } });
  for (const l of leaving) deltas.set(l.dept, (deltas.get(l.dept) ?? 0) - (l._sum.qty ?? 0));
  return deltas;
}

/** Whether the change leaves MORE at a stage of this MO × item than the
 *  ledger holds now — what an order on hold refuses. A new row does when it
 *  adds pieces; an edit when the row's new quantity is above what it was; a
 *  delete when what leaves is below zero (a correction, a return's
 *  deduction): taking that off puts the pieces back. */
async function raisesStage(db: Db, scope: { mo: string; item: string }, opts: Change): Promise<boolean> {
  return [...(await stageDeltas(db, scope, opts)).values()].some((d) => d > 0);
}

/** Whether the change widens Delivered's lead over the finish: Delivered
 *  raised, or the finish lowered. Delivered ahead of the finish stands (an
 *  MTR put on what arrived); only this is refused. */
async function widensDeliveryLead(db: Db, scope: { mo?: string; bom?: string; item: string }, opts: Change, finishDept: string): Promise<boolean> {
  const deltas = await stageDeltas(db, scope, opts);
  return (deltas.get("Delivered") ?? 0) > 0 || (deltas.get(finishDept) ?? 0) < 0;
}

/** A refusal found inside a write's transaction, under the order's lock — the
 *  chain no longer holds, or the total the change was measured from moved —
 *  thrown to roll it back. The person's own sentence, not a fault to log. */
export class ChainRefused extends UserError {}

/** Two sums of the same rows read at two moments: the same unless they differ
 *  by more than rounding (the ledger's quantities are floats). */
export const sameTotal = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** Inside a write's transaction: take the order's lock and judge the chain
 *  again on what the ledger holds now, so a record that slipped in between
 *  the first check and this write is seen — every path that writes a ledger
 *  row for a person (the trackers, a worklist or machine card, a return, the
 *  Daily log, the assistant through them) waits on the same lock. A row with no MO (an old
 *  one) is held and judged by its BOM. Throws ChainRefused. */
export async function recheckChainLocked(
  tx: Prisma.TransactionClient,
  opts: Parameters<typeof checkOutputChain>[0],
): Promise<void> {
  const mo = (opts.mo ?? "").trim();
  // a part, or a panel, is recorded on its MO — with none there is no order to hold
  if (!mo && isLvItem(opts.item)) return;
  await lockOrder(tx, orderLockKey(opts));
  const error = await checkOutputChain(opts, tx);
  if (error) throw new ChainRefused(error);
}

export async function checkOutputChain(opts: {
  dept: string;
  bom: string;
  mo?: string | null;
  item: string;
  qty: number; // the entry's quantity after the change (0 = deletion)
  excludeId?: number; // when editing/deleting an existing entry
  /** Deleting SEVERAL rows at once: every one of them leaves the totals
   *  together, so the chain is judged on the world after the whole batch —
   *  dropping a cut row and the weld row it fed is fine, dropping the cut
   *  row alone is not. */
  excludeIds?: number[];
}, db: Db = prisma): Promise<string | null> {
  // an LV panel is one thing through four stages — its own chain, whole; a
  // meter box made part by part, each part's and the box's
  if (isLvItem(opts.item)) return checkLvChain(opts, db);
  const mo = (opts.mo ?? "").trim();
  const scope = mo ? { mo, item: opts.item } : { bom: opts.bom, item: opts.item };
  const label = `${mo || opts.bom} ${opts.item}`;

  const [sums, master] = await Promise.all([
    db.handoverEntry.groupBy({
      by: ["dept"],
      where: { ...scope, ...excludeWhere(opts) },
      _sum: { qty: true },
    }),
    mo ? db.masterOrder.findUnique({ where: { mo } }) : Promise.resolve(null),
  ]);
  // on hold: nothing more goes on it until the planner releases it
  if (master && isOnHold(master) && (await raisesStage(db, { mo, item: opts.item }, opts))) return holdRefusal(mo);
  const tot = (d: string) =>
    (sums.find((s) => s.dept === d)?._sum.qty ?? 0) + (opts.dept === d ? opts.qty : 0);
  const cut = tot("Cut");
  const weld = tot("Welding");
  const paint = tot("Painting");
  const shp = tot("ShotBlast");
  const delivered = tot("Delivered");

  const finished = isPaintExempt(opts.item) ? shp : paint;
  if (delivered > finished && (await widensDeliveryLead(db, scope, opts, isPaintExempt(opts.item) ? SHOTBLAST_STAGE : "Painting")))
    return `Chain check: ${label} would have ${delivered} delivered but only ${finished} finished — delivered must stay ≤ ${isPaintExempt(opts.item) ? "shot blasted" : "painted"}.`;
  // judged only when painting or shot blast itself moves: painting written by
  // the old code in the minutes before this deployment went live has no shot
  // blast twin, and must not lock the order's cutting and welding
  if (paint > shp && (opts.dept === "Painting" || opts.dept === SHOTBLAST_STAGE))
    return `Chain check: ${label} would have ${paint} painted but only ${shp} shot blasted — painted must stay ≤ shot blasted.`;
  if (shp > weld)
    return `Chain check: ${label} would have ${shp} shot blasted but only ${weld} welded — shot blasted must stay ≤ welded.`;
  if (weld > cut)
    return `Chain check: ${label} would have ${weld} welded but only ${cut} cut — welded must stay ≤ cut.`;
  // the ceiling is what the plant MAKES of the order: the pieces bought out
  // (OSP) are never cut here — the same rule the merged-row path (capsFor)
  // and the worklist's own target already follow
  const osp = master && isItem(opts.item) ? ospOf(master, opts.item) : 0;
  const inHouse = master ? master.planQty - osp : 0;
  if (opts.dept === "Cut" && master && master.planQty > 0 && cut > inHouse) {
    // only a change that RAISES the cut is refused: a correction or a delete on
    // an order already over its in-house share (the OSP typed after cutting)
    // must still be able to bring the figure down
    const ids = leavingIds(opts);
    const before = ids.length === 0
      ? cut - opts.qty
      : (await db.handoverEntry.aggregate({ where: { ...scope, dept: "Cut" }, _sum: { qty: true } }))._sum.qty ?? 0;
    if (cut > before)
      return `Chain check: order ${mo} is for ${master.planQty} pcs${osp > 0 ? ` (${osp} outsourced, ${inHouse} made here)` : ""} — cut would reach ${cut}. Max extra cut now: ${Math.max(0, inHouse - before)}.`;
  }
  return null;
}

/** The panel's chain — delivered ≤ painted ≤ bent ≤ punched ≤ order
 *  — re-checked as a whole after the proposed change, per MO. A part pressed
 *  after its punch has the press between its punch and its bending. */
async function checkLvChain(opts: { dept: string; bom: string; mo?: string | null; item: string; qty: number; excludeId?: number; excludeIds?: number[] }, db: Db): Promise<string | null> {
  if (!isLvStep(opts.dept)) return `Chain check: "${opts.dept}" is not a panel stage — a panel is punched, bent, painted, then delivered.`;
  // the press is a part's own step — never a panel's, a whole box's or another part's
  if (opts.dept === LV_PRESS && !isPressItem(opts.item)) return pressRefusalOn((opts.mo ?? "").trim() || opts.bom, opts.item);
  const mo = (opts.mo ?? "").trim();
  if (isLvPartItem(opts.item) && opts.dept === "Delivered") return "Chain check: a box or panel made part by part is delivered whole — record the delivery on it, not on a part.";
  // on an MO the order's own state — a meter box's per part, the whole-box
  // rows counted on every part
  const unit = mo ? await readLvUnit(db, mo, { excludeIds: leavingIds(opts), add: { item: opts.item, dept: opts.dept, qty: opts.qty } }) : null;
  if (unit) {
    // on hold: nothing more goes on it until the planner releases it
    if (unit.hold.onHold && (await raisesStage(db, { mo, item: opts.item }, opts))) return holdRefusal(mo);
    // a part the order is not made of (a meter box part on a USS panel, or any on one piece)
    if (isLvPartItem(opts.item) && !unit.parts?.some((p) => p.item === opts.item)) return `Chain check: ${mo} is not made of ${lvItemLabel(opts.item)} — record the whole ${wholeWord(unit.kind)}${unit.kind ? " or one of its own parts" : ""}.`;
    const broken = lvUnitViolation(unit, mo, unit.kind, { delivery: false });
    if (broken) return broken;
    // Delivered ahead of the painting stands; only a change that widens it is refused
    const ahead = lvUnitViolation(unit, mo, unit.kind);
    return ahead && (await widensDeliveryLead(db, { mo, item: opts.item }, opts, "Painting")) ? ahead : null;
  }
  // a row with no MO (an old one), or on an MO no longer in the registry, is
  // judged on its own panel rows, whole — so it can still be corrected
  if (opts.item !== LV_ITEM) return "Chain check: a part is recorded on its MO.";
  const sums = await db.handoverEntry.groupBy({
    by: ["dept"],
    where: { ...(mo ? { mo } : { bom: opts.bom }), item: LV_ITEM, ...excludeWhere(opts) },
    _sum: { qty: true },
  });
  const tot = (d: string) => (sums.find((s) => s.dept === d)?._sum.qty ?? 0) + (opts.dept === d ? opts.qty : 0);
  const state: LvState = {
    required: 0,
    punch: tot("Punching"), bend: tot("Bending"), paint: tot("Painting"), delivered: tot("Delivered"),
  };
  return lvChainViolation(state, mo || opts.bom);
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { DELIVERED_STAGE, ITEM_NAME, ITEM_PART, SHOTBLAST_STAGE, applicableItems, isItem, ospOf, type ItemRuleFields } from "@/lib/domain/constants";
import { CLOSEOUT_DONE_STATUS } from "@/lib/domain/closeout";
import { mirrorFgCode } from "@/lib/domain/closeoutMirror";
import { factoryToday } from "@/lib/domain/dates";
import { LV_ITEM } from "@/lib/domain/lv";
import { LV_ITEMS } from "@/lib/domain/meterBox";
import { ODOO_TRACKER_SOURCE, odooTotalError, odooTrailNote, planOdooChange, type OdooRow } from "@/lib/domain/odooClosed";
import { addTrailNote } from "@/lib/server/closeoutNotes";
import { closedRawOf } from "@/lib/server/closeoutClosings";
import { splitDescendants } from "@/lib/server/closeoutMirror";
import { UserError } from "@/lib/server/errors";

// The Closed (Odoo) figures of one order, read and typed from "Edit order"
// (lib/domain/odooClosed.ts): a transformer's per component, a panel order's
// as one figure. The figure is the Plan Tracker's Closed column's
// (lib/server/closeoutClosings.ts), so the form and the sheet never disagree.

type OrderFields = ItemRuleFields & {
  mo: string; line: string; bom: string; planQty: number; soi: string | null; product: string | null; fgCode: string | null;
  ospCF?: number | null; ospTC?: number | null; ospTN?: number | null; ospCB?: number | null;
};

/** One Closed figure of an order as the form reads it. */
export interface OdooLine {
  /** The component (CF, TC …) — PNL for a panel order, whole. */
  item: string;
  label: string;
  /** Closed on the ERP now — the Plan Tracker's Closed column. */
  closed: number;
  /** What the order needs of it (its quantity less what is bought outside). */
  required: number;
}

/** A figure with what its rows really add up to — below `closed` (which is
 *  held at nothing) when a correction typed here outlasted the rows it corrected. */
interface OdooFigure extends OdooLine { raw: number }

async function odooFigures(order: OrderFields): Promise<OdooFigure[]> {
  const lv = order.line === "LV";
  const raw = await closedRawOf([order.mo], lv ? "LV" : "TR");
  const shown = (item: string) => Math.max(0, raw(order.mo, item));
  if (lv) {
    // an order made part by part closes from its parts' paintings as well as its whole rows;
    // what is typed here is filed under the panel
    const parts = LV_ITEMS.filter((item) => item !== LV_ITEM).reduce((n, item) => n + shown(item), 0);
    return [{ item: LV_ITEM, label: order.product?.trim() || "Panel", closed: parts + shown(LV_ITEM), raw: parts + raw(order.mo, LV_ITEM), required: order.planQty }];
  }
  return applicableItems(order).map((item) => ({
    item, label: ITEM_NAME[item], closed: shown(item), raw: raw(order.mo, item), required: Math.max(0, order.planQty - ospOf(order, item)),
  }));
}

/** The figures an order carries: one per component it needs (a transformer), or one for the panel. */
export async function readOdooLines(order: OrderFields): Promise<OdooLine[]> {
  return (await odooFigures(order)).map(({ item, label, closed, required }) => ({ item, label, closed, required }));
}

/** Every Close-out log row of the order × component: the rows born of its
 *  closings with what was split off them, and the rows typed on the tracker. */
async function odooRowsOf(tx: Prisma.TransactionClient, mo: string, item: string): Promise<OdooRow[]> {
  const items = item === LV_ITEM ? [...LV_ITEMS] : [item];
  const ledgers = await tx.handoverEntry.findMany({
    where: { mo, item: { in: items }, dept: { in: [DELIVERED_STAGE, "Painting", SHOTBLAST_STAGE] } },
    select: { id: true },
  });
  const roots = ledgers.length
    ? await tx.closeoutEntry.findMany({ where: { ledgerId: { in: ledgers.map((l) => l.id) } }, select: { id: true, qty: true, status: true } })
    : [];
  const kids = roots.length ? await splitDescendants(tx, roots.map((r) => r.id), { skids: false }) : [];
  const typed = await tx.closeoutEntry.findMany({
    where: { ledgerId: null, splitFromId: null, orderMo: mo, orderItem: item, source: ODOO_TRACKER_SOURCE },
    select: { id: true, qty: true, status: true },
  });
  return [
    ...[...roots, ...kids].map((r) => ({ id: r.id, qty: r.qty, status: r.status, typed: false })),
    ...typed.map((r) => ({ id: r.id, qty: r.qty, status: r.status, typed: true })),
  ];
}

/** A typed total: the component, the figure the form showed and the one typed. */
export interface OdooTyped { item: string; base: number; total: number }

/**
 * Write the Closed totals typed on "Edit order", inside the caller's
 * transaction (the order held by its lock). Each is judged against the figure
 * as it stands now: one that moved since the form read it is refused, so a
 * closing ticked meanwhile is never counted twice. Throws a UserError — the
 * caller's transaction rolls back and nothing is saved. Returns how many
 * figures changed.
 */
export async function writeOdooTotals(tx: Prisma.TransactionClient, order: OrderFields, typed: readonly OdooTyped[], by: string | null): Promise<number> {
  if (typed.length === 0) return 0;
  const lines = new Map((await odooFigures(order)).map((l) => [l.item, l]));
  const now = new Date();
  let changed = 0;
  for (const t of typed) {
    const line = lines.get(t.item);
    if (!line) throw new UserError(`${t.item} is not a component of ${order.mo} — reload and try again.`);
    if (Math.abs(line.closed - t.base) > 0.0005) {
      throw new UserError(`${line.label}: the closed quantity is now ${line.closed}, not the ${t.base} on your screen — someone closed meanwhile. Reload and type it again.`);
    }
    if (Math.abs(t.total - line.closed) < 0.0005) continue;
    // a figure above the order's quantity is refused only when it is raised: one already there may still be brought down
    const bad = odooTotalError(line.label, t.total, t.total > line.closed ? line.required : 0, order.line === "LV");
    if (bad) throw new UserError(bad);
    // planned against what the rows really add up to, so the figure left is the one typed
    const ops = planOdooChange(await odooRowsOf(tx, order.mo, t.item), line.raw, t.total);
    for (const op of ops) {
      if (op.kind === "close") {
        await tx.closeoutEntry.update({ where: { id: op.id }, data: { status: CLOSEOUT_DONE_STATUS, doneAt: now, recordedBy: by } });
        await addTrailNote(tx, op.id, odooTrailNote(op, by));
      } else if (op.kind === "lower") {
        await tx.closeoutEntry.update({ where: { id: op.id }, data: { qty: op.left } });
        await addTrailNote(tx, op.id, odooTrailNote(op, by));
      } else if (op.kind === "setQty") {
        await tx.closeoutEntry.update({ where: { id: op.id }, data: { qty: op.qty, recordedBy: by } });
      } else if (op.kind === "remove") {
        await tx.closeoutEntry.delete({ where: { id: op.id } });
      } else {
        const fg = isItem(t.item)
          ? mirrorFgCode(null, t.item, order.bom)
          : { fgCode: (order.fgCode ?? "").trim().toUpperCase(), guessed: !order.fgCode };
        await tx.closeoutEntry.create({
          data: {
            line: order.line === "LV" ? "LV" : "TR", date: factoryToday(now), soi: (order.soi ?? "").trim().toUpperCase() || null,
            fgCode: fg.fgCode, product: isItem(t.item) ? ITEM_PART[t.item].product : order.product?.trim() || "LV Panel",
            closeoutMo: "", qty: op.qty, status: CLOSEOUT_DONE_STATUS, doneAt: now, recordedBy: by,
            source: ODOO_TRACKER_SOURCE, ledgerId: null, orderMo: order.mo, orderItem: t.item, fgGuessed: fg.guessed,
            notes: { create: { text: `Typed on the Plan Tracker's Edit order${by ? ` by ${by}` : ""}: closed ${line.closed} → ${t.total}.`, recordedBy: null, auto: true } },
          },
        });
      }
    }
    changed++;
  }
  return changed;
}

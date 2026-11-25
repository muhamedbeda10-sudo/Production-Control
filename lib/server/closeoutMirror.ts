import "server-only";
import type { Prisma } from "@prisma/client";
import { isItem } from "@/lib/domain/constants";
import { isLvItem, isLvPartItem, mbBoxesClosed } from "@/lib/domain/meterBox";
import { readLvUnit } from "./lvUnit";
import { REASON_NOTES, addTrailNote } from "@/lib/server/closeoutNotes";
import { MIRROR_STATUS, QTY_EPS, allocationOfNote, deliveredToLog, familyToLower, followedQty, followsLedgerDown, isUntouched, mirrorFgCode, mirrorSource, sameProduct } from "@/lib/domain/closeoutMirror";
import { DELIVERED_STAGE, ITEM_PART, SHOTBLAST_STAGE } from "@/lib/domain/constants";
import { round3 } from "@/lib/domain/material";
import { bomOfFgCode, isCancelledStatus, isDoneStatus } from "@/lib/domain/closeout";
import { UserError } from "@/lib/server/errors";

// The ledger → Close-out log bridge. Every place that writes a closing to the
// ledger — a transformer's Delivered, an LV painting — calls
// `mirrorLedgerToCloseoutLog` inside the same transaction, so a closing and
// its Close-out row are one write. The two edit
// paths of the Daily Logs call `syncMirroredCloseoutLog`, which moves a row nobody
// has touched yet with every edit — once the clerk has typed
// the ERP's MO, moved the status or noted something, the row is the office's
// and only gives way to pieces taken off its closing, until the ERP closes it.

interface LedgerRow {
  id: number;
  date: Date;
  dept: string;
  bom: string;
  mo: string | null;
  item: string;
  qty: number;
}

/** Write the ERP row a ledger closing calls for; nothing for a row that is
 *  not a closing (another stage, a correction, a paint-exempt part). */
export async function mirrorLedgerToCloseoutLog(tx: Prisma.TransactionClient, ledger: LedgerRow, by: string | null): Promise<void> {
  const source = mirrorSource(ledger.dept, ledger.item);
  if (!source || !(ledger.qty > 0)) return;
  const order = ledger.mo ? await tx.masterOrder.findUnique({ where: { mo: ledger.mo }, select: { soi: true, bom: true, line: true, product: true, fgCode: true } }) : null;
  const soi = (order?.soi ?? "").trim().toUpperCase() || null;
  const bom = (order?.bom ?? ledger.bom).trim().toUpperCase();

  // An LV panel's painting is its closing too. Its plan carries the ERP's own
  // finished-good code and the panel type, so nothing is guessed: the row is
  // born filed under the panels, with the code the sheet gave it. A meter
  // box part's painting closes only the boxes it completes — the ones whose
  // every other part is already painted, by what one box takes of each —
  // and nothing while one is behind.
  if (isLvItem(ledger.item)) {
    if (!order || order.line !== "LV") return;
    let qty = ledger.qty;
    if (isLvPartItem(ledger.item)) {
      const before = ledger.mo ? await readLvUnit(tx, ledger.mo, { excludeIds: [ledger.id] }) : null;
      if (!before?.parts) return;
      qty = mbBoxesClosed(before.parts, ledger.item, ledger.qty);
      if (!(qty > 0)) return;
    }
    await tx.closeoutEntry.create({
      data: {
        line: "LV", date: ledger.date, soi, fgCode: (order.fgCode ?? "").trim().toUpperCase(), product: order.product ?? "LV Panel",
        closeoutMo: "", qty, status: MIRROR_STATUS, doneAt: null, recordedBy: by,
        source, ledgerId: ledger.id, fgGuessed: !order.fgCode,
      },
    });
    return;
  }
  if (!isItem(ledger.item)) return;
  // the backstop of "every piece on its own MO": a transformer closing with no
  // MO would be born here with no parent order to link it
  // under — refused, and the record's transaction rolls back with it
  if (!(ledger.mo ?? "").trim()) throw new UserError(`A ${ITEM_PART[ledger.item].product} closing must name the MO it was made for — record it on the floor, on its MO.`);
  const { product } = ITEM_PART[ledger.item];
  // a delivery logs only what of the order × component is not on the log yet
  // (rows its painting or shot blast wrote before the closing moved to Delivered)
  const qty = deliveredToLog(ledger.qty, await deliveredTotalOf(tx, ledger.mo!, ledger.item), await onLogOf(tx, ledger.mo!, ledger.item, ledger.id));
  if (!(qty > 0)) return;

  // the last row of the same SOI and product knows the part's real FG-CODE
  let prior: string | null = null;
  if (soi) {
    const rows = await tx.closeoutEntry.findMany({
      where: { soi, fgCode: { not: "" }, line: order?.line ?? "TR" },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      select: { fgCode: true, product: true, fgGuessed: true },
      take: 50,
    });
    // of the closing's BOM first — the SOI can hold several BOMs of the part
    const ofBom = (r: { fgCode: string }) => !bom || bomOfFgCode(r.fgCode) === bom.trim().toUpperCase();
    const same = rows.filter((r) => sameProduct(r.product, product));
    prior = same.find((r) => !r.fgGuessed && ofBom(r))?.fgCode
      ?? same.find((r) => ofBom(r))?.fgCode
      ?? same.find((r) => !r.fgGuessed)?.fgCode
      ?? same[0]?.fgCode
      ?? null;
  }
  const fg = mirrorFgCode(prior, ledger.item, bom);

  await tx.closeoutEntry.create({
    data: {
      line: order?.line ?? "TR",
      date: ledger.date, soi, fgCode: fg.fgCode, product, closeoutMo: "", qty,
      status: MIRROR_STATUS, doneAt: null, recordedBy: by,
      source, ledgerId: ledger.id, fgGuessed: fg.guessed,
    },
  });
}

/** What is delivered of an order × component — the ledger's Delivered rows, the one being written included. */
async function deliveredTotalOf(tx: Prisma.TransactionClient, mo: string, item: string): Promise<number> {
  return (await tx.handoverEntry.aggregate({ where: { mo, item, dept: DELIVERED_STAGE }, _sum: { qty: true } }))._sum.qty ?? 0;
}

/** What of an order × component the Close-out log already holds, not
 *  cancelled: the rows born of its closings — its deliveries, and its
 *  painting or the core's shot blast from before the closing moved to
 *  Delivered — with the rows split off them, and the Done rows kept after
 *  their closing was deleted. `except`: the closing being written. */
async function onLogOf(tx: Prisma.TransactionClient, mo: string, item: string, except: number): Promise<number> {
  const ledgers = await tx.handoverEntry.findMany({
    where: { mo, item, dept: { in: [DELIVERED_STAGE, "Painting", SHOTBLAST_STAGE] }, id: { not: except } },
    select: { id: true },
  });
  const [roots, kept] = await Promise.all([
    ledgers.length ? tx.closeoutEntry.findMany({ where: { ledgerId: { in: ledgers.map((l) => l.id) } }, select: { id: true, qty: true, status: true } }) : [],
    tx.closeoutEntry.findMany({ where: { ledgerId: null, splitFromId: null, orderMo: mo, orderItem: item }, select: { id: true, qty: true, status: true } }),
  ]);
  const kids = roots.length ? await splitDescendants(tx, roots.map((r) => r.id), { skids: false }) : [];
  // a correction typed on the Plan Tracker (a quantity below zero) holds no pieces
  return [...roots, ...kids, ...kept].filter((r) => !isCancelledStatus(r.status) && r.qty > 0).reduce((n, r) => n + r.qty, 0);
}

/** What a ledger change left on the Close-out log that it could not take with
 *  it: the pieces of the closing the ERP already closed (Done rows), on these MOs. */
export interface MirrorFollow {
  stuck: number;
  closedMos: string[];
}
const FOLLOWED: MirrorFollow = { stuck: 0, closedMos: [] };

/** The ledger row changed: carry its new qty / date onto its Close-out row while
 *  that row is still untouched; once the office worked it, only fewer pieces
 *  follow — the rows of it not closed on the ERP give them up (lowerWorkedRows).
 *  When the ledger row is deleted, delete the ERP row with it (and the rows
 *  were split off it) unless it is Done: a row closed on the ERP stays,
 *  losing its link with a note saying so (UNLINKED_NOTE). */
export async function syncMirroredCloseoutLog(
  tx: Prisma.TransactionClient,
  ledgerId: number,
  /** `was`: the ledger row's quantity before the change — what tells a worked row pieces were taken off. */
  change: { qty: number; was?: number; date?: Date; item?: string } | "delete"
): Promise<MirrorFollow> {
  const row = await tx.closeoutEntry.findUnique({
    where: { ledgerId },
    select: { id: true, qty: true, closeoutMo: true, status: true, _count: { select: { notes: { where: REASON_NOTES } } } },
  });
  if (!row) return FOLLOWED;
  const untouched = isUntouched({ closeoutMo: row.closeoutMo, status: row.status, notes: row._count.notes });
  if (change === "delete") {
    // the closing is gone: what it still has open on the log goes with it —
    // the row itself and the rest were split off it, worked or not;
    // whatever the ERP already closed (Done) stays, as it is on the ERP
    const family = [{ id: row.id, status: row.status }, ...(await splitDescendants(tx, [row.id]))];
    const open = family.filter((r) => !isDoneStatus(r.status)).map((r) => r.id);
    if (open.length) await tx.closeoutEntry.deleteMany({ where: { id: { in: open } } });
    // the Done rows — the row itself or rows split off it — keep the order and
    // item their closing was on: the Plan Tracker's Close-out column still counts them
    const done = family.filter((r) => isDoneStatus(r.status)).map((r) => r.id);
    if (done.length) {
      const ledger = await tx.handoverEntry.findUnique({ where: { id: ledgerId }, select: { mo: true, item: true } });
      const order = (ledger?.mo ?? "").trim();
      for (const id of done) {
        await tx.closeoutEntry.update({
          where: { id },
          data: {
            ledgerId: null, splitFromId: null,
            ...(order && ledger ? { orderMo: order, orderItem: ledger.item } : {}),
            notes: { create: { text: UNLINKED_NOTE, recordedBy: null } },
          },
        });
      }
    }
    return FOLLOWED;
  }
  if (untouched && !(change.qty > 0)) {
    await cancelMirror(tx, row.id, "The daily-log record this row was born from was corrected to nothing.");
    return FOLLOWED;
  }
  // a part's row (a meter box's, a USS panel's) closed only the wholes it completed — not its own
  // quantity — so a new quantity on the part moves the date, never the count (its boxes follow
  // the parts still painted: settleLvBoxRows)
  if (change.item && isLvPartItem(change.item)) {
    if (untouched && change.date) await tx.closeoutEntry.update({ where: { id: row.id }, data: { date: change.date } });
    return FOLLOWED;
  }
  if (!untouched) return change.was !== undefined && change.qty < change.was ? lowerWorkedRows(tx, row.id, change.was - Math.max(0, change.qty)) : FOLLOWED;
  // by the change, not to the closing's quantity: a delivery born short (part
  // of it was on the log already) stays short by as much
  const qty = followedQty(row.qty, change.qty, change.was);
  if (!(qty > 0)) {
    await cancelMirror(tx, row.id, "The daily-log record this row was born from was lowered — its pieces went with it.");
    return FOLLOWED;
  }
  await tx.closeoutEntry.update({ where: { id: row.id }, data: { qty, ...(change.date ? { date: change.date } : {}) } });
  return FOLLOWED;
}

/** A closing's row and the rows were split off it — the closing's
 *  own quantity, not the skid base rows made beside a panel's row. */
async function splitFamily(tx: Prisma.TransactionClient, rootId: number) {
  const root = await tx.closeoutEntry.findUnique({ where: { id: rootId }, select: { id: true, qty: true, closeoutMo: true, status: true } });
  return root ? [root, ...(await splitDescendants(tx, [rootId], { skids: false }))] : [];
}

/** `takeOff` pieces were taken off a closing the office already worked:
 *  its rows not closed on the ERP give the difference up, newest first — the
 *  rest waiting for an MO before the row on one — each lowered with a note
 *  (the ERP's MO may stand at more: its quantity producing, its material), or
 *  cancelled once it holds nothing; a skid base row made beside one follows
 *  it. More pieces, or another day, leave the worked rows as they are. What
 *  only rows closed on the ERP hold stays — reported, for the caller to refuse
 *  or tell. */
async function lowerWorkedRows(tx: Prisma.TransactionClient, rootId: number, takeOff: number): Promise<MirrorFollow> {
  const family = await splitFamily(tx, rootId);
  const plan = familyToLower(family, takeOff);
  const followed = closedOf(family, plan.stuck);
  // the rows were split off it that the ERP closed reach their order through the root's closing
  const closedKeep = family.some((r) => r.id !== rootId && isDoneStatus(r.status));
  if (plan.lower.length === 0) return followed;
  const byId = new Map(family.map((r) => [r.id, r]));
  const lowered = plan.lower.map((c) => c.id);
  const [notes, skids] = await Promise.all([
    tx.closeoutNote.findMany({ where: { entryId: { in: lowered } }, select: { entryId: true, text: true } }),
    // the skid base made beside a panel's row closes the same panels
    tx.closeoutEntry.findMany({ where: { skidOfId: { in: lowered } }, select: { id: true, qty: true, status: true, skidOfId: true } }),
  ]);
  for (const c of plan.lower) {
    const r = byId.get(c.id)!;
    const mo = r.closeoutMo.trim();
    // the planner's notes may put part of the row on other MOs ("SF01/MO/… QTY n"): the row can't hold less than they give away
    const elsewhere = notes.filter((n) => n.entryId === r.id).reduce((n, note) => n + (allocationOfNote(note.text)?.qty ?? 0), 0);
    if (c.qty + QTY_EPS < elsewhere) {
      throw new UserError(`The Closing row of ${r.qty} on ${mo || "no MO yet"} puts ${elsewhere} on other MOs in its notes — take those notes down on the Closing page first. Nothing was saved.`);
    }
    if (c.qty > 0) {
      await tx.closeoutEntry.update({ where: { id: r.id }, data: { qty: c.qty } });
      await addTrailNote(tx, r.id, `The Daily log took ${round3(r.qty - c.qty)} off its closing: ${r.qty} → ${c.qty}.${mo ? ` If ${mo} on the ERP was set to more (its quantity producing, its material), bring it down there before it is closed.` : ""}`);
    } else {
      await cancelMirror(tx, r.id, `The daily-log record this row was born from was lowered — its ${r.qty} went with it.${mo ? ` If ${mo} on the ERP was set for them (its quantity producing, its material), bring it down there.` : ""}`, { keepLink: r.id === rootId && closedKeep });
    }
    for (const k of skids) {
      if (k.skidOfId !== r.id || !followsLedgerDown(k.status) || k.qty <= c.qty) continue;
      if (c.qty > 0) await tx.closeoutEntry.update({ where: { id: k.id }, data: { qty: c.qty } });
      else await cancelMirror(tx, k.id, "The panel row it was made beside was cancelled with its daily-log record.");
    }
  }
  return followed;
}

/** What of `stuck` pieces the rows closed on the ERP hold, on which MOs. */
function closedOf(family: readonly { closeoutMo: string; status: string }[], stuck: number): MirrorFollow {
  if (!(stuck > 0)) return FOLLOWED;
  return { stuck, closedMos: [...new Set(family.filter((r) => isDoneStatus(r.status) && r.closeoutMo.trim()).map((r) => r.closeoutMo.trim().toUpperCase()))] };
}

/** Of `takeOff` pieces about to leave this ledger row, what its Close-out log
 *  rows could not give up — they are closed on the ERP. Reads only: a take-back
 *  that removes the whole row asks this before it deletes it. */
export async function closedOnCloseoutOf(tx: Prisma.TransactionClient, ledgerId: number, takeOff: number): Promise<MirrorFollow> {
  const row = await tx.closeoutEntry.findUnique({ where: { ledgerId }, select: { id: true } });
  if (!row) return FOLLOWED;
  const family = await splitFamily(tx, row.id);
  return closedOf(family, familyToLower(family, takeOff).stuck);
}

/** What a Done row says when the daily-log record it was born from is deleted. */
export const UNLINKED_NOTE = "The daily-log record this row was born from was deleted — it stays, since the ERP closed it, and the Plan Tracker still counts it on the ERP for its order.";

/** The rows made off these rows — split off them (an MO closed
 *  short, a row per MO) or made beside them (an LV panel's skid base row;
 *  `skids: false` leaves those out, keeping only the closing's own
 *  quantity) — and off those, six levels at most. */
export async function splitDescendants(
  db: Pick<Prisma.TransactionClient, "closeoutEntry">,
  ids: readonly number[],
  opts: { skids?: boolean } = {},
): Promise<{ id: number; qty: number; closeoutMo: string; status: string }[]> {
  const out: { id: number; qty: number; closeoutMo: string; status: string }[] = [];
  let frontier = [...ids];
  for (let depth = 0; depth < 6 && frontier.length; depth++) {
    const where = opts.skids === false ? { splitFromId: { in: frontier } } : { OR: [{ splitFromId: { in: frontier } }, { skidOfId: { in: frontier } }] };
    const kids = await db.closeoutEntry.findMany({ where, select: { id: true, qty: true, closeoutMo: true, status: true } });
    out.push(...kids);
    frontier = kids.map((k) => k.id);
  }
  return out;
}

/**
 * A born row whose ledger record was corrected to nothing is CANCELLED: it
 * stays on its day, reads red, carries the reason, and the planner removes it
 * himself if he wants it gone. (A ledger record DELETED takes its open rows
 * with it — the planner's call: a closing taken back is no close-out to keep.)
 */
async function cancelMirror(tx: Prisma.TransactionClient, id: number, why: string, opts: { keepLink?: boolean } = {}): Promise<void> {
  await tx.closeoutEntry.update({
    where: { id },
    data: {
      status: "Cancelled",
      doneAt: null,
      // a row whose split-off rows the ERP closed keeps its closing: they count on its order through it
      ...(opts.keepLink ? {} : { ledgerId: null }),
      notes: { create: { text: why, recordedBy: null } },
    },
  });
}

/** What the person is told when a Daily log edit left pieces on rows marked
 *  Done on the Close-out log — they stay, closed. */
export function closedOnCloseoutNotice(follow: MirrorFollow): string | undefined {
  if (!(follow.stuck > 0)) return undefined;
  const mos = follow.closedMos;
  const on = mos.length ? ` on ${mos.join(", ")}` : "";
  const pcs = follow.stuck === 1 ? "1 piece is" : `${follow.stuck} pieces are`;
  return `Saved — but ${pcs} already closed on the ERP${on}, so ${mos.length === 1 ? "that row stays" : "those rows stay"} closed (Daily log — Closed (Odoo)). Undo the closing on the ERP (unbuild) if the pieces were never made.`;
}

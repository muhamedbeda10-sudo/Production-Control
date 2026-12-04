import "server-only";
import { DESK_SOURCES } from "@/lib/domain/productionDesk";
import type { Prisma } from "@prisma/client";
import { toISODate } from "@/lib/domain/dates";
import { REASON_NOTES, addTrailNote } from "@/lib/server/closeoutNotes";
import { followsLedgerDown, isUntouched, mirrorSource } from "@/lib/domain/closeoutMirror";
import { isCancelledStatus } from "@/lib/domain/closeout";
import { closedOnCloseoutOf, splitDescendants, syncMirroredCloseoutLog } from "@/lib/server/closeoutMirror";
import { UserError } from "@/lib/server/errors";
import { LV_ITEMS, boxRowsToLower, isLvPartItem } from "@/lib/domain/meterBox";
import { readLvUnit } from "@/lib/server/lvUnit";

// Taking pieces back on the floor when the record carries more than a number:
// a closing (a transformer's Delivered, an LV painting; a transformer's
// painting or core shot blast from before 24 Nov 2026) has its row on the Close-out log. A
// negative row would leave it behind, so the floor's correction lowers the
// order's own records instead — newest first — and the Close-out row follows each
// row, exactly as the admin's edit
// in the Daily log does (app/handover/actions.ts: updateHandover).

/** Take `qty` pieces back off `mo`'s own records at `dept`, newest first. A row
 *  brought to nothing leaves the log, and its Close-out rows not closed on the ERP
 *  with it; a lowered row's Close-out rows give the pieces up — worked by the
 *  office or not (syncMirroredCloseoutLog). Refused (thrown, so the caller's
 *  transaction rolls back) when the pieces are closed on the ERP already: the
 *  caller settles those rows first. */
export async function takeBackRecorded(
  tx: Prisma.TransactionClient,
  a: {
    dept: string; mo: string; item: string; qty: number; by: string | null; /** Where it was taken back, as the record's note says it. */ on?: string;
    /** Only these of the order's rows (the machine plan takes back its own rows alone). */ only?: Prisma.HandoverEntryWhereInput;
  },
): Promise<void> {
  let left = a.qty;
  const rows = await tx.handoverEntry.findMany({
    // a return's own rows are the return's bookkeeping, and the production
    // desk's are corrected on the desk with their part records — never re-quantified here
    where: { dept: a.dept, mo: a.mo, item: a.item, qty: { gt: 0 }, AND: [{ source: { notIn: ["return", ...DESK_SOURCES] } }, a.only ?? {}] },
    orderBy: [{ date: "desc" }, { id: "desc" }],
  });
  for (const row of rows) {
    if (left <= 0) break;
    const take = Math.min(row.qty, left);
    const keep = row.qty - take;
    // the row's Close-out rows give the pieces up first: what the ERP closed is never taken back
    const follow = keep > 0 ? await syncMirroredCloseoutLog(tx, row.id, { qty: keep, was: row.qty, item: row.item }) : await closedOnCloseoutOf(tx, row.id, row.qty);
    if (follow.stuck > 0) {
      throw new UserError(
        `${follow.stuck} of the ${row.qty} × ${a.item} recorded on ${a.mo} (${toISODate(row.date)}) ${follow.stuck === 1 ? "is" : "are"} already closed on the ERP${follow.closedMos.length ? ` (${follow.closedMos.join(", ")})` : ""} — undo the closing on the ERP (unbuild) first. Nothing was saved.`,
      );
    }
    if (keep > 0) {
      const stamp = `${take} taken back on ${a.on ?? "the worklist"}${a.by ? ` by ${a.by}` : ""}`;
      await tx.handoverEntry.update({ where: { id: row.id }, data: { qty: keep, note: [row.note, stamp].filter(Boolean).join(" · ").slice(0, 1000) } });
    } else {
      await syncMirroredCloseoutLog(tx, row.id, "delete");
      await tx.handoverEntry.delete({ where: { id: row.id } });
    }
    left -= take;
  }
  if (left > 0) {
    throw new UserError(`Only ${a.qty - left} pcs of ${a.item} recorded on ${a.mo} can be taken back here — the rest is not a floor record. An admin corrects it in the Daily log. Nothing was saved.`);
  }
  await settleBoxRowsOf(tx, [a]);
}

/** The paintings of parts among these daily-log rows were lowered or left: a
 *  part's painting closes the boxes it completes, on whichever part's row
 *  completed them, so fewer painted parts are fewer boxes closed on the Close-out
 *  log — each such order's box rows follow (settleLvBoxRows). */
export async function settleBoxRowsOf(tx: Prisma.TransactionClient, rows: readonly { dept: string; item: string; mo: string | null }[]): Promise<void> {
  const mos = new Set(rows.filter((r) => mirrorSource(r.dept, r.item) === "painting" && isLvPartItem(r.item) && (r.mo ?? "").trim()).map((r) => r.mo!.trim()));
  for (const mo of mos) await settleLvBoxRows(tx, mo);
}

/**
 * An order made part by part (a meter box, a USS panel) after one of its
 * parts' painting was lowered: the Close-out log may now have more boxes closed
 * than are painted in full — the rows born of its paintings (and what was
 * split off them) against the fewest painted of any part. The newest
 * rows not closed on the ERP give the difference up (boxRowsToLower) — worked
 * ones with a note; when only rows closed on the ERP hold it the change is
 * refused (thrown, so the caller's transaction rolls back). Nothing for an order made in one piece: its
 * painting's own row follows it (syncMirroredCloseoutLog).
 */
export async function settleLvBoxRows(tx: Prisma.TransactionClient, mo: string): Promise<void> {
  const unit = await readLvUnit(tx, mo);
  if (!unit?.parts) return;
  const ledgers = await tx.handoverEntry.findMany({ where: { mo, dept: "Painting", item: { in: [...LV_ITEMS] } }, select: { id: true } });
  if (ledgers.length === 0) return;
  const roots = await tx.closeoutEntry.findMany({
    where: { ledgerId: { in: ledgers.map((l) => l.id) } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    select: { id: true, qty: true, closeoutMo: true, status: true, _count: { select: { notes: { where: REASON_NOTES } } } },
  });
  const live = roots.filter((r) => !isCancelledStatus(r.status));
  // what was split off them (a row per MO, an MO closed short) is the same closing
  const kids = await splitDescendants(tx, roots.map((r) => r.id), { skids: false });
  const logged = [...live, ...kids.filter((k) => !isCancelledStatus(k.status))].reduce((n, r) => n + r.qty, 0);
  const excess = logged - unit.state.paint;
  if (excess <= 0) return;
  // a row the office worked gives way too — only what the ERP closed stays
  const plan = boxRowsToLower(live.map((r) => ({ id: r.id, qty: r.qty, open: followsLedgerDown(r.status) })), excess);
  if (plan.stuck > 0) {
    throw new UserError(`${mo} has ${logged} on its closing rows, and only ${unit.state.paint} would still be painted in every part — the rest of its rows are already closed on the ERP. Undo the closing on the ERP (unbuild) first. Nothing was saved.`);
  }
  const byId = new Map(live.map((r) => [r.id, r]));
  const zeroed = plan.lower.filter((c) => !(c.qty > 0)).map((c) => c.id);
  // their skid base rows, made beside them, go with them unless the ERP closed them
  const skids = zeroed.length ? await tx.closeoutEntry.findMany({ where: { skidOfId: { in: zeroed } }, select: { id: true, status: true } }) : [];
  const going = skids.filter((k) => followsLedgerDown(k.status) || isCancelledStatus(k.status)).map((k) => k.id);
  if (going.length) await tx.closeoutEntry.deleteMany({ where: { id: { in: going } } });
  for (const c of plan.lower) {
    const r = byId.get(c.id)!;
    const worked = !isUntouched({ closeoutMo: r.closeoutMo, status: r.status, notes: r._count.notes });
    const closeoutMo = r.closeoutMo.trim();
    if (c.qty > 0) {
      await tx.closeoutEntry.update({ where: { id: c.id }, data: { qty: c.qty } });
      if (worked) await addTrailNote(tx, c.id, `Fewer of ${mo}'s parts are painted: ${r.qty} → ${c.qty} boxes.${closeoutMo ? ` If ${closeoutMo} on the ERP was set to more, bring it down there before it is closed.` : ""}`);
    } else if (worked) {
      // the office's MO and notes stay: cancelled with the reason, not deleted
      await tx.closeoutEntry.update({
        where: { id: c.id },
        data: { qty: 0, status: "Cancelled", doneAt: null, notes: { create: { text: `Fewer of ${mo}'s parts are painted: none of its ${r.qty} boxes is painted in full any more.${closeoutMo ? ` If ${closeoutMo} on the ERP was set for them, bring it down there.` : ""}`, recordedBy: null, auto: true } } },
      });
    } else {
      await tx.closeoutEntry.delete({ where: { id: c.id } });
    }
  }
}

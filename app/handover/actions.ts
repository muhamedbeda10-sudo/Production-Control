"use server";

import { emitEvent, listed } from "@/lib/server/events";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { DELIVERED_STAGE, deptLabel } from "@/lib/domain/constants";
import { isShiftCode } from "@/lib/domain/shifts";
import { isLvItem, lvItemLabel } from "@/lib/domain/meterBox";
import { closedOnCloseoutNotice, syncMirroredCloseoutLog, type MirrorFollow } from "@/lib/server/closeoutMirror";
import { settleBoxRowsOf } from "@/lib/server/takeBack";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { checkOutputChain, recheckChainLocked, lockOrders, orderLockKey } from "@/lib/server/outputGuard";
import { getCurrentUser, hasPerm, requireAdmin } from "@/lib/server/auth";
import { ledgerPermKey } from "@/lib/domain/permissions";
import { UserError } from "@/lib/server/errors";
import { spreadLooseOutput } from "@/lib/server/looseOutput";
import { loosePlanWords } from "@/lib/domain/looseOutput";

export interface ActionResult {
  ok: boolean;
  error?: string;
  /** Saved, with something the person should know (a row that stayed Done on the Close-out log). */
  notice?: string;
}

/** The log is the single source of truth — any change to it must refresh every
 *  screen that derives balances from it (worklists, tracker, dashboard, trace). */
function revalidateEverywhere() {
  for (const p of ["/handover", "/", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/tracker", "/trace", "/closeout"]) {
    revalidatePath(p);
  }
}

const NOTE_MAX = 1000;
/** The edit is written AFTER what the row already said — a return's reason,
 *  a correction's trail stay readable. */
function editedNote(prev: string | null, by: string | null | undefined): string {
  const stamp = by ? `edited by ${by}` : "edited";
  const base = (prev ?? "").trim();
  if (!base || base === stamp || base.endsWith(` · ${stamp}`)) return base || stamp;
  const room = NOTE_MAX - stamp.length - 3;
  return `${base.length > room ? `${base.slice(0, room - 1)}…` : base} · ${stamp}`;
}

/** A form's shift: "S9" / "S11", "none" for no shift (null), nothing when
 *  the form leaves the shift alone (undefined) — "invalid" for anything else. */
function shiftChoice(raw: FormDataEntryValue | null): string | null | undefined | "invalid" {
  const v = String(raw ?? "").trim();
  if (!v) return undefined;
  if (v === "none") return null;
  return isShiftCode(v) ? v : "invalid";
}
const shiftWords = (shift: string | null) => (shift === "S11" ? "on the night shift" : shift === "S9" ? "on the day shift" : "on no shift");

type ReturnRow = { id: number; source: string | null; qty: number; dept: string; item: string; mo: string | null; bom: string };

/** Why a return's own ledger rows are not re-quantified by hand: the deduction
 *  an open return made upstream and the credit its re-delivery wrote back are
 *  the return's bookkeeping — changing one leaves the return saying something
 *  else, and a later re-delivery credits pieces that were never taken off. */
async function returnRowEditRefusal(entry: ReturnRow): Promise<string | null> {
  if (entry.source !== "return") return null;
  if (entry.qty < 0) {
    const ret = await prisma.returnEntry.findFirst({ where: { handoverId: entry.id }, select: { id: true, status: true, qty: true } });
    if (!ret) return null;
    return ret.status === "open"
      ? `That row is the deduction of a return (${ret.qty} × ${entry.item} waiting with ${deptLabel(entry.dept)}) — delete the row to cancel the return, or change the date only.`
      : "That row is the deduction of a return whose pieces were re-delivered — it stays as written.";
  }
  const ret = await redeliveryOf(prisma, entry);
  return ret ? "That row is a re-delivery's credit — delete it to reopen the return, or change the date only." : null;
}

/** The resolved return this row re-delivered, when it is such a credit
 *  (rowSnapshots.reopenReturn's own matching). */
async function redeliveryOf(db: Pick<typeof prisma, "returnEntry">, entry: ReturnRow): Promise<number | null> {
  if (entry.source !== "return" || entry.qty <= 0) return null;
  const ret = await db.returnEntry.findFirst({
    where: { status: "resolved", toDept: entry.dept, bom: entry.bom, item: entry.item, qty: entry.qty, mo: entry.mo ?? null },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  return ret?.id ?? null;
}

/** A ledger row leaving: its Close-out log row goes (one marked Done stays), and
 *  a re-delivery's credit reopens the return it settled (the pieces wait
 *  upstream again). Shared by the single and the bulk delete. */
async function dropLedgerRowIn(tx: Prisma.TransactionClient, row: ReturnRow): Promise<void> {
  await syncMirroredCloseoutLog(tx, row.id, "delete");
  const reopen = await redeliveryOf(tx, row);
  if (reopen) await tx.returnEntry.update({ where: { id: reopen }, data: { status: "open" } });
}

/** "5 × TN on SF01/MO/1 — Welding, 2026-11-03": a Daily log row as its events name it. */
function rowWords(e: { qty: number; item: string; mo: string | null; bom: string; dept: string; date: Date }): string {
  return `${e.qty} × ${isLvItem(e.item) ? lvItemLabel(e.item) : e.item} on ${e.mo || e.bom} — ${deptLabel(e.dept)}, ${toISODate(e.date)}`;
}

export async function updateHandover(formData: FormData): Promise<ActionResult> {
  const id = Number(formData.get("id"));
  const qty = Number(formData.get("qty"));
  const dateStr = String(formData.get("date") ?? "").trim();
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };
  if (!Number.isFinite(qty)) return { ok: false, error: "Invalid quantity." };

  const entry = await prisma.handoverEntry.findUnique({ where: { id } });
  if (!entry) return { ok: false, error: "Record not found." };
  // a panel is one thing — every other LV write path insists on whole panels
  if (isLvItem(entry.item) && !Number.isInteger(qty)) return { ok: false, error: "Panels are recorded by the piece — enter a whole number." };
  // a return's deduction is negative and may keep its figure (a date change);
  // nothing else goes below zero
  if (qty < 0 && qty !== entry.qty) return { ok: false, error: "Invalid quantity." };
  // the Daily log is the record of what the floor recorded: only an admin
  // corrects a row here (a supervisor takes pieces back on the weekly plan)
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  if (qty !== entry.qty) {
    const tied = await returnRowEditRefusal(entry);
    if (tied) return { ok: false, error: tied };
  }

  // the note keeps the audit trail of WHO changed the row
  const data: { qty: number; note: string; date?: Date; shift?: string | null } = {
    qty,
    note: editedNote(entry.note, guard.user?.name),
  };
  // the shift the pieces were made on, when the form names it
  const shift = shiftChoice(formData.get("shift"));
  if (shift === "invalid") return { ok: false, error: "Choose the day or the night shift." };
  // Delivered is a hand-over, not a shift's work
  if (shift !== undefined && shift !== entry.shift && entry.dept !== DELIVERED_STAGE) data.shift = shift;
  if (dateStr) {
    const date = parseISODate(dateStr);
    if (!date) return { ok: false, error: "Invalid date." };
    data.date = date;
  }

  // physical chain guard: painted ≤ shot blasted ≤ welded ≤ cut ≤ order qty (edit included)
  const chainError = await checkOutputChain({
    dept: entry.dept, bom: entry.bom, mo: entry.mo, item: entry.item, qty, excludeId: id,
  });
  if (chainError) return { ok: false, error: chainError };

  let follow: MirrorFollow;
  try {
    follow = await prisma.$transaction(async (tx) => {
      await recheckChainLocked(tx, { dept: entry.dept, bom: entry.bom, mo: entry.mo, item: entry.item, qty, excludeId: id });
      await tx.handoverEntry.update({ where: { id }, data });
      // the row's Close-out row follows it while nobody has worked that row yet;
      // a worked one gives up the pieces taken off until it is marked Done
      const followed = await syncMirroredCloseoutLog(tx, id, { qty, was: entry.qty, date: data.date, item: entry.item });
      // fewer of a part painted are fewer boxes closed, on whichever part's row closed them
      if (qty < entry.qty) await settleBoxRowsOf(tx, [entry]);
      return followed;
    });
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
  revalidateEverywhere();
  const moved = data.date && data.date.getTime() !== entry.date.getTime() ? ` to ${dateStr}` : "";
  const was = qty !== entry.qty ? ` (was ${entry.qty})` : "";
  const onShift = data.shift !== undefined ? `, ${shiftWords(data.shift)}` : "";
  if (moved || was || onShift) await emitEvent({
    type: "dailylog.changed",
    subject: entry.mo || entry.bom,
    summary: `Edited the Daily log row ${rowWords({ ...entry, qty })}${was}${moved ? `, moved${moved}` : ""}${onShift}`,
    data: { action: "edited", id, dept: entry.dept, mo: entry.mo, bom: entry.bom, item: entry.item, qty, was: entry.qty },
  });
  const notice = closedOnCloseoutNotice(follow);
  return { ok: true, ...(notice ? { notice } : {}) };
}

/** Bulk re-date: move MANY selected log rows to a new date in one go.
 *  Permission is checked per department present in the selection (same dept
 *  rules as single-row edits). A date-only change can never break the
 *  physical chain — totals are all-time — so no chain re-check is needed. */
export async function bulkSetHandoverDate(formData: FormData): Promise<ActionResult & { updated?: number }> {
  const dateStr = String(formData.get("date") ?? "").trim();
  const ids = String(formData.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const date = parseISODate(dateStr);
  if (!date) return { ok: false, error: "Choose a valid date." };
  if (ids.length === 0) return { ok: false, error: "No rows selected." };
  if (ids.length > 500) return { ok: false, error: "Too many rows at once — max 500." };

  const entries = await prisma.handoverEntry.findMany({ where: { id: { in: ids } }, select: { id: true, dept: true, item: true, mo: true, qty: true, date: true, note: true } });
  if (entries.length === 0) return { ok: false, error: "Records not found." };
  // only an admin corrects the Daily log
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const by = guard.user?.name ?? null;
  // the rows' Close-out closings move to the new day with them, as a single row's
  // edit already does; each row keeps what its note said
  await prisma.$transaction(async (tx) => {
    // one write per distinct resulting note (most rows carry none), not one per row
    const byNote = new Map<string, number[]>();
    for (const e of entries) {
      const note = editedNote(e.note, by);
      const list = byNote.get(note);
      if (list) list.push(e.id);
      else byNote.set(note, [e.id]);
    }
    for (const [note, ids] of byNote) await tx.handoverEntry.updateMany({ where: { id: { in: ids } }, data: { date, note } });
    for (const e of entries) {
      await syncMirroredCloseoutLog(tx, e.id, { qty: e.qty, date, item: e.item });
    }
  }, { timeout: 60_000 });
  revalidateEverywhere();
  const mos = [...new Set(entries.map((e) => e.mo).filter((m): m is string => !!m))];
  await emitEvent({
    type: "dailylog.changed",
    subject: listed(mos),
    summary: `Moved ${entries.length} Daily log row${entries.length === 1 ? "" : "s"} to ${dateStr}${mos.length ? ` — ${listed(mos, 6)}` : ""}`,
    data: { action: "redated", ids: entries.map((e) => e.id), date: dateStr, mos },
  });
  return { ok: true, updated: entries.length };
}

/** Put MANY selected log rows on one shift — the day's, the night's, or none.
 *  The morning's rule decides a record's shift by when it was typed
 *  (lib/domain/recordingSlot.ts); this is the admin's correction when the
 *  day people typed their own pieces early, or the night's came in late. */
export async function bulkSetHandoverShift(formData: FormData): Promise<ActionResult & { updated?: number }> {
  const ids = String(formData.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const shift = shiftChoice(formData.get("shift"));
  if (shift === undefined || shift === "invalid") return { ok: false, error: "Choose the day or the night shift." };
  if (ids.length === 0) return { ok: false, error: "No rows selected." };
  if (ids.length > 500) return { ok: false, error: "Too many rows at once — max 500." };
  // only an admin corrects the Daily log
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const by = guard.user?.name ?? null;

  const entries = await prisma.handoverEntry.findMany({ where: { id: { in: ids } }, select: { id: true, dept: true, item: true, mo: true, shift: true, note: true } });
  // Delivered is a hand-over, not a shift's work
  const rows = entries.filter((e) => e.shift !== shift && e.dept !== DELIVERED_STAGE);
  if (rows.length === 0) return { ok: false, error: entries.length === 0 ? "Records not found." : `The selected rows are ${shiftWords(shift)} already.` };
  await prisma.$transaction(async (tx) => {
    // one write per distinct resulting note (most rows carry none), not one per row
    const byNote = new Map<string, number[]>();
    for (const e of rows) {
      const note = editedNote(e.note, by);
      const list = byNote.get(note);
      if (list) list.push(e.id);
      else byNote.set(note, [e.id]);
    }
    for (const [note, list] of byNote) await tx.handoverEntry.updateMany({ where: { id: { in: list } }, data: { shift, note } });
  }, { timeout: 60_000 });
  revalidateEverywhere();
  const mos = [...new Set(rows.map((e) => e.mo).filter((m): m is string => !!m))];
  await emitEvent({
    type: "dailylog.changed",
    subject: listed(mos),
    summary: `Put ${rows.length} Daily log row${rows.length === 1 ? "" : "s"} ${shiftWords(shift)}${mos.length ? ` — ${listed(mos, 6)}` : ""}`,
    data: { action: "shift", ids: rows.map((e) => e.id), shift, mos },
  });
  return { ok: true, updated: rows.length };
}

/** The rows a return took off its department. Deleting one of an OPEN return
 *  takes the return back with it (cancelReturn's rule); one whose pieces were
 *  re-delivered since is refused, or the re-delivery would credit pieces that
 *  were never taken off. */
async function returnRowsRefusal(ids: readonly number[]): Promise<string | null> {
  const done = await prisma.returnEntry.findMany({ where: { handoverId: { in: [...ids] }, status: { not: "open" } }, select: { mo: true, bom: true, item: true, qty: true } });
  if (done.length === 0) return null;
  const r = done[0];
  return `That row is the return of ${r.qty} × ${r.item} on ${r.mo || r.bom}, and those pieces were re-delivered since — it stays, or the re-delivery would count pieces that were never taken off.`;
}

/** Delete SEVERAL log rows at once — the ticked rows on the Daily Log.
 *
 *  The batch is judged as a batch: the chain is re-checked once per affected
 *  scope with every selected row already gone, so deleting a cut row together
 *  with the weld row it fed passes, while deleting the cut row on its own
 *  still refuses. Nothing is deleted unless the whole batch is legal — a
 *  half-applied delete would leave the balances telling a story that never
 *  happened. */
export async function bulkDeleteHandover(formData: FormData): Promise<ActionResult & { deleted?: number }> {
  const ids = String(formData.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return { ok: false, error: "No rows selected." };
  if (ids.length > 200) return { ok: false, error: "Too many rows at once — max 200." };

  const entries = await prisma.handoverEntry.findMany({ where: { id: { in: ids } } });
  if (entries.length === 0) return { ok: false, error: "Records not found." };
  // only an admin corrects the Daily log
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };

  const leaving = entries.map((e) => e.id);
  const returnRefusal = await returnRowsRefusal(leaving);
  if (returnRefusal) return { ok: false, error: returnRefusal };
  // one check per scope the batch touches: an MO's item, or a BOM's item for
  // the rows that carry no MO
  const scopes = new Map<string, (typeof entries)[number]>();
  for (const e of entries) scopes.set(`${(e.mo ?? "").trim() || `bom:${e.bom}`}|${e.item}`, e);
  for (const e of scopes.values()) {
    const chainError = await checkOutputChain({
      dept: e.dept, bom: e.bom, mo: e.mo, item: e.item, qty: 0, excludeIds: leaving,
    });
    if (chainError) return { ok: false, error: chainError };
  }

  const failure = await prisma
    .$transaction(async (tx) => {
      // the orders the batch touches, all held first and in one order — two
      // batches, or a batch and a merged row's record, never wait on each other
      await lockOrders(tx, [...scopes.values()].map(orderLockKey));
      for (const e of scopes.values()) {
        await recheckChainLocked(tx, { dept: e.dept, bom: e.bom, mo: e.mo, item: e.item, qty: 0, excludeIds: leaving });
      }
      for (const e of entries) await dropLedgerRowIn(tx, e);
      // a return's own row deleted is the return taken back
      await tx.returnEntry.deleteMany({ where: { handoverId: { in: leaving }, status: "open" } });
      await tx.handoverEntry.deleteMany({ where: { id: { in: leaving } } });
      await settleBoxRowsOf(tx, entries);
    // a long batch holds many orders and judges each again: room to finish
    }, { timeout: 30_000 })
    .catch((e) => {
      if (e instanceof UserError) return e.message;
      throw e;
    });
  if (failure) return { ok: false, error: failure };
  revalidateEverywhere();
  const mos = [...new Set(entries.map((e) => e.mo).filter((m): m is string => !!m))];
  await emitEvent({
    type: "dailylog.changed",
    subject: listed(mos),
    summary: entries.length === 1 ? `Deleted the Daily log row ${rowWords(entries[0])}` : `Deleted ${entries.length} Daily log rows${mos.length ? ` — ${listed(mos, 6)}` : ""}`,
    data: { action: "deleted", ids: leaving, mos },
  });
  return { ok: true, deleted: entries.length };
}

export async function deleteHandover(formData: FormData): Promise<ActionResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };

  const entry = await prisma.handoverEntry.findUnique({ where: { id } });
  if (!entry) return { ok: false, error: "Record not found." };
  // only an admin corrects the Daily log
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };

  // deleting upstream output must not leave downstream hanging (weld > cut …)
  const chainError = await checkOutputChain({
    dept: entry.dept, bom: entry.bom, mo: entry.mo, item: entry.item, qty: 0, excludeId: id,
  });
  if (chainError) return { ok: false, error: chainError };
  const returnRefusal = await returnRowsRefusal([id]);
  if (returnRefusal) return { ok: false, error: returnRefusal };

  const failure = await prisma
    .$transaction(async (tx) => {
      await recheckChainLocked(tx, { dept: entry.dept, bom: entry.bom, mo: entry.mo, item: entry.item, qty: 0, excludeId: id });
      await dropLedgerRowIn(tx, entry);
      // a return's own row deleted is the return taken back
      await tx.returnEntry.deleteMany({ where: { handoverId: id, status: "open" } });
      await tx.handoverEntry.delete({ where: { id } });
      await settleBoxRowsOf(tx, [entry]);
    })
    .catch((e) => {
      if (e instanceof UserError) return e.message;
      throw e;
    });
  if (failure) return { ok: false, error: failure };
  revalidateEverywhere();
  await emitEvent({
    type: "dailylog.changed",
    subject: entry.mo || entry.bom,
    summary: `Deleted the Daily log row ${rowWords(entry)}`,
    data: { action: "deleted", ids: [id], dept: entry.dept, mo: entry.mo, bom: entry.bom, item: entry.item, qty: entry.qty },
  });
  return { ok: true };
}


/** Spread a BOM's Daily log rows that carry no MO onto its open orders in the
 *  fill order (the weekly plan's first, then the monthly sheet's rows), each
 *  MO taking only what its chain has room for — so the tracker, the Close-out
 *  log and the fill order see them. Only the rows of the stages this
 *  person may edit in the Daily log are moved; every moved row says so in
 *  its note. */
export async function spreadLooseBomOutput(formData: FormData): Promise<ActionResult & { message?: string }> {
  const bom = String(formData.get("bom") ?? "").trim();
  if (!bom) return { ok: false, error: "Missing BOM." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  const may = (dept: string, item: string) => hasPerm(user, ledgerPermKey(dept, item));
  try {
    const plan = await spreadLooseOutput(bom, user.name, may);
    if (plan.length === 0) return { ok: false, error: `Nothing on ${bom} you can spread — no row without an MO in a stage you may edit, or no open order.` };
    revalidateEverywhere();
    // no output event: the pieces were already recorded — only their MO changed
    return { ok: true, message: loosePlanWords(plan) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
}

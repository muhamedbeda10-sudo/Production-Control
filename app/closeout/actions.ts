"use server";

import { emitEvent, listed } from "@/lib/server/events";
import { revalidatePath } from "next/cache";
import { getActiveLine } from "@/lib/server/line";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { linePermKey } from "@/lib/domain/permissions";
import { parseISODate } from "@/lib/domain/dates";
import { CANCEL_NEEDS_NOTE, isCancelledStatus, isDoneStatus } from "@/lib/domain/closeout";
import { REASON_NOTES, cancelRefused, noteMoTyped } from "@/lib/server/closeoutNotes";
import { UserError } from "@/lib/server/errors";

// The Close-out log's writes — a daily log of close attempts. Rows are plain
// entries: no identity key, because the same ERP MO retried tomorrow is a
// second, separate attempt and the log must keep both.
//
// A row is born from a closing on the floor; the planner
// gives it its ERP MO, moves the status and adds notes. Notes are their own rows (CloseoutNote), each
// with its time and author, added, rewritten and deleted one at a time.

export interface CloseoutActionResult {
  ok: boolean;
  error?: string;
  /** addCloseoutNote / updateCloseoutNote: the note's id. */
  id?: number;
}

function revalidateCloseout() {
  revalidatePath("/closeout");
  revalidatePath("/tracker");
}

// The tab shows both product lines at once: a write is guarded by the ERP
// permission of the line(s) of the rows it touches. Rows are born only from
// a closing on the floor (lib/server/closeoutMirror.ts) — never typed or
// imported here — so each one carries the order it was closed on.

async function guardRows(ids: number[]) {
  const rows = ids.length ? await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { line: true } }) : [];
  const lines = [...new Set(rows.map((r) => r.line))];
  if (lines.length === 0) lines.push(await getActiveLine());
  let guard: Awaited<ReturnType<typeof requirePerm>> = { error: "Nothing to change." };
  for (const l of lines) {
    guard = await requirePerm(linePermKey(l, "closeout"));
    if (guard.error) return guard;
  }
  return guard;
}

interface Fields {
  date: Date | null;
  soi: string | null;
  /** Null when the form does not carry it — the tab no longer asks for it;
   *  an imported or born row keeps the one it has. */
  fgCode: string | null;
  product: string;
  closeoutMo: string;
  qty: number | null;
  status: string;
}

const text = (v: FormDataEntryValue | null) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

const STALE = "Someone changed this row since the page was loaded — refresh and try again.";

/** A row of a merged line that moved between updateCloseoutGroup's check and its
 *  write: thrown inside the transaction so the whole line rolls back. */
class StaleRow extends UserError {}

/** The row's last change as the page drew it ("version") — the edit's
 *  optimistic lock; null when the caller sent none (the assistant, which
 *  re-reads the row before it writes). */
function versionOf(formData: FormData): Date | null {
  const raw = String(formData.get("version") ?? "");
  const d = new Date(raw);
  return raw && !Number.isNaN(d.getTime()) ? d : null;
}

function read(formData: FormData): Fields {
  const qtyRaw = text(formData.get("qty"));
  const qty = qtyRaw === "" ? null : Number(qtyRaw);
  return {
    date: parseISODate(text(formData.get("date"))),
    soi: text(formData.get("soi")).toUpperCase() || null,
    fgCode: formData.has("fgCode") ? text(formData.get("fgCode")).toUpperCase() : null,
    product: text(formData.get("product")),
    closeoutMo: text(formData.get("closeoutMo")).toUpperCase(),
    qty: Number.isFinite(qty as number) ? qty : NaN,
    status: text(formData.get("status")) || "MO to be close",
  };
}

/** `born`: a row that came from a painting / shot-blast record may keep an
 *  empty MO until the office fills it — it is the ledger's row, not a typed
 *  one. The FG-CODE is not asked for. */
function validate(f: Fields, born = false): string | null {
  if (!f.date) return "Enter the date.";
  if (!f.product) return "Enter the product (Tank, Top Cover, …).";
  if (!f.closeoutMo && !born) return "Enter the ERP MO number.";
  if (f.qty === null || Number.isNaN(f.qty)) return "Enter the quantity.";
  if (f.qty < 0) return "Quantity cannot be negative.";
  return null;
}

/** An EXISTING row moved to Done is closed now, whatever day it was logged —
 *  the status pill's rule (setCloseoutStatus), so the dashboard's closed day and
 *  lead time read the same whichever control the planner used; a row already
 *  Done keeps the moment it was closed on. */
function doneAtOnEdit(nextStatus: string, prev: { status: string; doneAt: Date | null }, now: Date): Date | null {
  if (!isDoneStatus(nextStatus)) return null;
  return isDoneStatus(prev.status) && prev.doneAt ? prev.doneAt : now;
}

export async function updateCloseoutEntry(formData: FormData): Promise<CloseoutActionResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows([id]);
  if (guard.error) return { ok: false, error: guard.error };
  const f = read(formData);

  const prev = await prisma.closeoutEntry.findUnique({ where: { id }, select: { status: true, doneAt: true, ledgerId: true, fgCode: true, fgGuessed: true, updatedAt: true, line: true, closeoutMo: true } });
  if (!prev) return { ok: false, error: "That row no longer exists." };
  // the modal sends the row's last change as it drew it: saving a modal opened
  // before someone marked the row Done must not put it back to "to be close"
  const version = versionOf(formData);
  if (version && version.getTime() !== prev.updatedAt.getTime()) return { ok: false, error: STALE };
  const bad = validate(f, prev.ledgerId !== null);
  if (bad) return { ok: false, error: bad };
  if (await cancelRefused([id], f.status, [prev.status])) return { ok: false, error: CANCEL_NEEDS_NOTE };
  const res = await prisma.$transaction(async (tx) => {
    const moved = await tx.closeoutEntry.updateMany({
      where: { id, updatedAt: prev.updatedAt },
      data: {
        date: f.date!, soi: f.soi, fgCode: f.fgCode ?? prev.fgCode, product: f.product, closeoutMo: f.closeoutMo,
        qty: f.qty!, status: f.status, doneAt: doneAtOnEdit(f.status, prev, new Date()), recordedBy: guard.user?.name ?? null,
        // a corrected FG-CODE is a guess no more; an untouched one stays flagged
        // (this edit may have been about the qty)
        // the Edit form carries the FG-CODE — saving it, changed or not, is the office's look at it
        fgGuessed: prev.fgGuessed && f.fgCode === null,
      },
    });
    // an MO typed here is said on the row, with who typed it
    if (moved.count > 0) await noteMoTyped(tx, [{ id, closeoutMo: prev.closeoutMo }], f.closeoutMo, guard.user?.name);
    return moved;
  });
  if (res.count === 0) return { ok: false, error: STALE };
  revalidateCloseout();
  await statusEvent([{ closeoutMo: f.closeoutMo, product: f.product, status: prev.status, line: prev.line }], f.status);
  return { ok: true };
}

/** Type the ERP's MO onto a row born from a closing — the clerk's one missing
 *  column, filled in place. */
/** The rows an action applies to: one id, or the `ids` of a merged line —
 *  the log folds the rows that are the same closing onto one line, and the MO
 *  and the status typed there belong to every row under it. */
function idsOf(formData: FormData): number[] {
  const many = String(formData.get("ids") ?? "").split(",").map((x) => Number(x.trim())).filter(Number.isInteger);
  if (many.length > 0) return [...new Set(many)];
  const one = Number(formData.get("id"));
  return Number.isInteger(one) ? [one] : [];
}

export async function setCloseoutMo(formData: FormData): Promise<CloseoutActionResult> {
  const ids = idsOf(formData);
  if (ids.length === 0) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows(ids);
  if (guard.error) return { ok: false, error: guard.error };
  const closeoutMo = text(formData.get("closeoutMo")).toUpperCase();
  const by = guard.user?.name ?? null;
  // the MO typed is said on the row, with who typed it — read and written as one
  const error = await prisma.$transaction(async (tx) => {
    const prev = await tx.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, ledgerId: true, closeoutMo: true } });
    if (prev.length === 0) return "That row no longer exists.";
    // a typed row must keep an MO; a born one may be emptied back to "no MO yet"
    if (!closeoutMo && prev.some((p) => p.ledgerId === null)) return "Enter the ERP MO number.";
    await tx.closeoutEntry.updateMany({ where: { id: { in: prev.map((p) => p.id) } }, data: { closeoutMo, recordedBy: by } });
    await noteMoTyped(tx, prev, closeoutMo, by);
    return null;
  });
  if (error) return { ok: false, error };
  revalidateCloseout();
  return { ok: true };
}

/** Confirm or correct a guessed FG-CODE in place. */
export async function setCloseoutFgCode(formData: FormData): Promise<CloseoutActionResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows([id]);
  if (guard.error) return { ok: false, error: guard.error };
  const fgCode = text(formData.get("fgCode")).toUpperCase();
  if (!fgCode) return { ok: false, error: "Enter the FG-CODE." };
  const prev = await prisma.closeoutEntry.findUnique({ where: { id }, select: { id: true } });
  if (!prev) return { ok: false, error: "That row no longer exists." };
  await prisma.closeoutEntry.update({ where: { id }, data: { fgCode, fgGuessed: false, recordedBy: guard.user?.name ?? null } });
  revalidateCloseout();
  return { ok: true };
}

/** Move just the Status of one row — the planner's column. */
export async function setCloseoutStatus(formData: FormData): Promise<CloseoutActionResult> {
  const ids = idsOf(formData);
  if (ids.length === 0) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows(ids);
  if (guard.error) return { ok: false, error: guard.error };
  const status = text(formData.get("status"));
  if (!status) return { ok: false, error: "Pick a status." };
  const prev = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, doneAt: true, closeoutMo: true, product: true, line: true } });
  if (prev.length === 0) return { ok: false, error: "That row no longer exists." };
  if (await cancelRefused(ids, status, prev.map((p) => p.status))) return { ok: false, error: CANCEL_NEEDS_NOTE };
  // the planner closing a row is closing it NOW, whatever day it was logged —
  // but a row already Done keeps the moment it was closed on
  const now = new Date();
  const by = guard.user?.name ?? null;
  await prisma.$transaction(prev.map((p) => {
    const doneAt = !isDoneStatus(status) ? null : isDoneStatus(p.status) && p.doneAt ? p.doneAt : now;
    return prisma.closeoutEntry.update({ where: { id: p.id }, data: { status, doneAt, recordedBy: by } });
  }));
  revalidateCloseout();
  await statusEvent(prev, status);
  return { ok: true };
}

/** Tell the "on event" automations rows moved to another status — only the
 *  rows that did move; a save that kept the status says nothing. */
async function statusEvent(rows: readonly { closeoutMo: string; product: string; status: string; line: string }[], status: string) {
  const moved = rows.filter((r) => r.status !== status);
  if (moved.length === 0) return;
  const about = [...new Set(moved.map((r) => r.closeoutMo || r.product))];
  const lv = moved.every((r) => r.line === "LV") ? " — LV" : "";
  await emitEvent({
    type: "closeout.status",
    subject: listed(about),
    summary: `Moved Close-out ${listed(about, 6)} to “${status}”${lv}`,
    data: { status, rows: moved.length, mos: about },
  });
}

/** Add one note to a row. */
export async function addCloseoutNote(formData: FormData): Promise<CloseoutActionResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows([id]);
  if (guard.error) return { ok: false, error: guard.error };
  const body = String(formData.get("text") ?? "").trim();
  if (!body) return { ok: false, error: "Type the note first." };
  const entry = await prisma.closeoutEntry.findUnique({ where: { id }, select: { id: true, closeoutMo: true, product: true, soi: true, line: true } });
  if (!entry) return { ok: false, error: "That row no longer exists." };
  const note = await prisma.closeoutNote.create({ data: { entryId: id, text: body, recordedBy: guard.user?.name ?? null }, select: { id: true } });
  revalidateCloseout();
  // a born row may not have its MO yet: it is told by its product then
  const about = entry.closeoutMo || entry.product;
  await emitEvent({
    type: "closeout.noted",
    subject: about,
    summary: `Noted on the ERP ${about}${entry.soi ? ` (${entry.soi})` : ""}${entry.line === "LV" ? " — LV" : ""}: “${body.replace(/\s+/g, " ")}”`,
    data: { line: entry.line, entryId: id, noteId: note.id, closeoutMo: entry.closeoutMo, product: entry.product },
  });
  return { ok: true, id: note.id };
}

/** Rewrite one note's text — it keeps its time and author; an empty text is
 *  refused (delete the note instead). */
export async function updateCloseoutNote(formData: FormData): Promise<CloseoutActionResult> {
  const noteId = Number(formData.get("noteId"));
  if (!Number.isInteger(noteId)) return { ok: false, error: "Invalid note." };
  const body = String(formData.get("text") ?? "").trim();
  if (!body) return { ok: false, error: "Type the note first — delete it to remove it." };
  const note = await prisma.closeoutNote.findUnique({ where: { id: noteId }, select: { entryId: true, auto: true, text: true } });
  const guard = await guardRows(note ? [note.entryId] : []);
  if (guard.error) return { ok: false, error: guard.error };
  if (!note) return { ok: false, error: "That note no longer exists." };
  // the log's own note rewritten is the person's from then on: theirs by name, and a reason like any other
  const changed = await prisma.closeoutNote.updateMany({ where: { id: noteId }, data: { text: body, ...(note.auto ? { auto: false, recordedBy: guard.user?.name ?? null } : {}) } });
  if (changed.count === 0) return { ok: false, error: "That note no longer exists." };
  revalidateCloseout();
  return { ok: true, id: noteId };
}

/** Delete one note — the row and its other notes stay. */
export async function deleteCloseoutNote(formData: FormData): Promise<CloseoutActionResult> {
  const noteId = Number(formData.get("noteId"));
  if (!Number.isInteger(noteId)) return { ok: false, error: "Invalid note." };
  const note = await prisma.closeoutNote.findUnique({ where: { id: noteId }, select: { entryId: true, auto: true, text: true, entry: { select: { status: true, _count: { select: { notes: { where: REASON_NOTES } } } } } } });
  const guard = await guardRows(note ? [note.entryId] : []);
  if (guard.error) return { ok: false, error: guard.error };
  // a cancelled row keeps the reason it was cancelled for (the log's own trail is not one)
  if (note && !note.auto && isCancelledStatus(note.entry.status) && note.entry._count.notes <= 1) {
    return { ok: false, error: "This note is why the row was cancelled — reopen the row before deleting it." };
  }
  await prisma.closeoutNote.deleteMany({ where: { id: noteId } });
  revalidateCloseout();
  return { ok: true };
}

export async function deleteCloseoutEntry(formData: FormData): Promise<CloseoutActionResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows([id]);
  if (guard.error) return { ok: false, error: guard.error };
  const gone = await prisma.closeoutEntry.deleteMany({ where: { id } });
  revalidateCloseout();
  return gone.count === 0 ? { ok: false, error: "That row no longer exists." } : { ok: true };
}

/** A merged line's head, edited like a row: the SOI, product, MO and status
 *  typed there land on every row under it. Each row keeps its own date and
 *  quantity — those are what tell the closings apart. */
export async function updateCloseoutGroup(formData: FormData): Promise<CloseoutActionResult> {
  const ids = idsOf(formData);
  if (ids.length === 0) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows(ids);
  if (guard.error) return { ok: false, error: guard.error };
  const f = read(formData);
  if (!f.product) return { ok: false, error: "Enter the product (Tank, Top Cover, …)." };
  const prev = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, doneAt: true, date: true, ledgerId: true, updatedAt: true, line: true, closeoutMo: true } });
  if (prev.length === 0) return { ok: false, error: "That row no longer exists." };
  if (prev.length < ids.length) return { ok: false, error: STALE };
  // the modal sends each row's last change as it drew them: saving a modal
  // opened before someone closed one of the rows must not put it back
  const versions = String(formData.get("versions") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  if (versions.length > 0) {
    const posted = String(formData.get("ids") ?? "").split(",").map((x) => Number(x.trim()));
    const seen = new Map(posted.map((id, n) => [id, versions[n]]));
    if (prev.some((p) => seen.get(p.id) !== undefined && new Date(seen.get(p.id)!).getTime() !== p.updatedAt.getTime())) return { ok: false, error: STALE };
  }
  if (!f.closeoutMo && prev.some((p) => p.ledgerId === null)) return { ok: false, error: "Enter the ERP MO number." };
  if (await cancelRefused(ids, f.status, prev.map((p) => p.status))) return { ok: false, error: CANCEL_NEEDS_NOTE };
  const by = guard.user?.name ?? null;
  const now = new Date();
  // all or nothing: a row that moved between the check and the write rolls
  // the whole line back, so "refresh and try again" is the truth
  try {
    await prisma.$transaction(async (tx) => {
      for (const p of prev) {
        const moved = await tx.closeoutEntry.updateMany({
          where: { id: p.id, updatedAt: p.updatedAt },
          data: { soi: f.soi, product: f.product, closeoutMo: f.closeoutMo, status: f.status, doneAt: doneAtOnEdit(f.status, p, now), recordedBy: by },
        });
        if (moved.count === 0) throw new StaleRow(STALE);
      }
      await noteMoTyped(tx, prev, f.closeoutMo, by);
    });
  } catch (e) {
    if (e instanceof StaleRow) {
      revalidateCloseout();
      return { ok: false, error: STALE };
    }
    throw e;
  }
  revalidateCloseout();
  await statusEvent(prev.map((p) => ({ closeoutMo: f.closeoutMo, product: f.product, status: p.status, line: p.line })), f.status);
  return { ok: true };
}

/** Delete every row of a merged line at once. */
export async function deleteCloseoutEntries(formData: FormData): Promise<CloseoutActionResult> {
  const ids = idsOf(formData);
  if (ids.length === 0) return { ok: false, error: "Invalid entry." };
  const guard = await guardRows(ids);
  if (guard.error) return { ok: false, error: guard.error };
  await prisma.closeoutEntry.deleteMany({ where: { id: { in: ids } } });
  revalidateCloseout();
  return { ok: true };
}

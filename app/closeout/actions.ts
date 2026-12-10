"use server";

import { revalidatePath } from "next/cache";
import { getActiveLine } from "@/lib/server/line";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { action } from "@/lib/server/action";
import { linePermKey } from "@/lib/domain/permissions";
import { parseISODate } from "@/lib/domain/dates";
import { CANCEL_NEEDS_NOTE, isCancelledStatus, isDoneStatus } from "@/lib/domain/closeout";
import { REASON_NOTES, cancelRefused, noteMoTyped } from "@/lib/server/closeoutNotes";
import { UserError } from "@/lib/server/errors";
import { addClosingRows } from "@/lib/server/closeout";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { normMo } from "@/lib/domain/mo";
import {
  addCloseoutNoteSchema, addFromPlanTrackerSchema, closeoutEntrySchema, closeoutRowsSchema, deleteCloseoutNoteSchema, setCloseoutMoSchema,
  setCloseoutStatusSchema, updateCloseoutEntrySchema, updateCloseoutGroupSchema, updateCloseoutNoteSchema,
} from "@/lib/schemas/closeout";
import type { z } from "zod";

// The Close-out log's writes — a daily log of close attempts. Rows are plain
// entries: no identity key, because the same ERP MO retried tomorrow is a
// second, separate attempt and the log must keep both.
//
// A row is born from a closing on the floor; the planner
// gives it its ERP MO, moves the status and adds notes. Notes are their own rows (CloseoutNote), each
// with its time and author, added, rewritten and deleted one at a time.

function revalidateCloseout() {
  revalidatePath("/closeout");
  revalidatePath("/tracker");
  // a row ticked Done leaves this page for the Closed dashboard; one opened again comes back
  revalidatePath("/dashboards/closeout");
}

// The tab shows both product lines at once: a write is guarded by the ERP
// permission of the line(s) of the rows it touches. Rows are born from what the
// floor finished (Waiting to close, from the Plan Tracker since 10-12) — never typed
// here — so each one carries the order it is for.

/** The account that may change these rows (the Closing key of each of their lines); refused: `forbidden`. */
async function guardRows(ids: number[]) {
  const rows = ids.length ? await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { line: true } }) : [];
  const lines = [...new Set(rows.map((r) => r.line))];
  if (lines.length === 0) lines.push(await getActiveLine());
  let by: string | null = null;
  for (const l of lines) {
    const guard = await requirePerm(linePermKey(l, "closeout"));
    if (guard.error) throw new UserError(guard.error, "forbidden");
    by = guard.user?.name ?? null;
  }
  return by;
}

const STALE = "Someone changed this row since the page was loaded — refresh and try again.";
const stale = () => new UserError(STALE, "stale");
const GONE = () => new UserError("That row no longer exists.", "stale");

type Entry = z.output<typeof updateCloseoutEntrySchema>;

/** The row's fields as typed: the date read, the MO normalised, the quantity a number (NaN when it is not one). */
function read(f: Pick<Entry, "date" | "soi" | "fgCode" | "product" | "closeoutMo" | "qty" | "status">) {
  const qty = f.qty === "" ? null : Number(f.qty);
  return {
    date: parseISODate(f.date),
    soi: f.soi.toUpperCase() || null,
    /** Null when the form does not carry it — the tab no longer asks for it; an imported or born row keeps the one it has. */
    fgCode: f.fgCode,
    product: f.product,
    closeoutMo: normMo(f.closeoutMo),
    qty: Number.isFinite(qty as number) ? qty : NaN,
    status: f.status || "MO to be close",
  };
}
type Fields = ReturnType<typeof read>;

/** The row's last change as the page drew it ("version") — the edit's
 *  optimistic lock; null when the caller sent none (the assistant, which
 *  re-reads the row before it writes). */
function versionOf(raw: string): Date | null {
  const d = new Date(raw);
  return raw && !Number.isNaN(d.getTime()) ? d : null;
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

export const updateCloseoutEntry = action(updateCloseoutEntrySchema, "signedIn", async (input) => {
  const { id } = input;
  const by = await guardRows([id]);
  const f = read(input);

  const prev = await prisma.closeoutEntry.findUnique({ where: { id }, select: { status: true, doneAt: true, ledgerId: true, fgCode: true, fgGuessed: true, updatedAt: true, line: true, closeoutMo: true } });
  if (!prev) throw GONE();
  // the modal sends the row's last change as it drew it: saving a modal opened
  // before someone marked the row Done must not put it back to "to be close"
  const version = versionOf(input.version);
  if (version && version.getTime() !== prev.updatedAt.getTime()) throw stale();
  const bad = validate(f, prev.ledgerId !== null);
  if (bad) throw new UserError(bad);
  if (await cancelRefused([id], f.status, [prev.status])) throw new UserError(CANCEL_NEEDS_NOTE);
  const res = await prisma.$transaction(async (tx) => {
    const moved = await tx.closeoutEntry.updateMany({
      where: { id, updatedAt: prev.updatedAt },
      data: {
        date: f.date!, soi: f.soi, fgCode: f.fgCode ?? prev.fgCode, product: f.product, closeoutMo: f.closeoutMo,
        qty: f.qty!, status: f.status, doneAt: doneAtOnEdit(f.status, prev, new Date()), recordedBy: by,
        // a corrected FG-CODE is a guess no more; an untouched one stays flagged
        // (this edit may have been about the qty)
        // the Edit form carries the FG-CODE — saving it, changed or not, is the office's look at it
        fgGuessed: prev.fgGuessed && f.fgCode === null,
      },
    });
    // an MO typed here is said on the row, with who typed it
    if (moved.count > 0) await noteMoTyped(tx, [{ id, closeoutMo: prev.closeoutMo }], f.closeoutMo, by);
    return moved;
  });
  if (res.count === 0) throw stale();
  revalidateCloseout();
}, "save the row");

/** The rows an action applies to: one id, or the `ids` of a merged line —
 *  the log folds the rows that are the same closing onto one line, and the MO
 *  and the status typed there belong to every row under it. Refused when it names none. */
function idsOf(input: { ids: string; id: string }): number[] {
  const many = input.ids.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
  if (many.length > 0) return [...new Set(many)];
  const one = Number(input.id);
  if (Number.isInteger(one) && one > 0) return [one];
  throw new UserError("Invalid entry.");
}

/** Type the ERP's MO onto a row born from a closing — the clerk's one missing column, filled in place. */
export const setCloseoutMo = action(setCloseoutMoSchema, "signedIn", async (input) => {
  const ids = idsOf(input);
  const by = await guardRows(ids);
  const closeoutMo = normMo(input.closeoutMo);
  // the MO typed is said on the row, with who typed it — read and written as one
  await prisma.$transaction(async (tx) => {
    const prev = await tx.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, ledgerId: true, closeoutMo: true } });
    if (prev.length === 0) throw GONE();
    // a typed row must keep an MO; a born one may be emptied back to "no MO yet"
    if (!closeoutMo && prev.some((p) => p.ledgerId === null)) throw new UserError("Enter the ERP MO number.");
    await tx.closeoutEntry.updateMany({ where: { id: { in: prev.map((p) => p.id) } }, data: { closeoutMo, recordedBy: by } });
    await noteMoTyped(tx, prev, closeoutMo, by);
  });
  revalidateCloseout();
}, "save the MO");

/** Move just the Status of one row — the planner's column. */
export const setCloseoutStatus = action(setCloseoutStatusSchema, "signedIn", async (input) => {
  const ids = idsOf(input);
  const by = await guardRows(ids);
  const { status } = input;
  if (!status) throw new UserError("Pick a status.");
  const prev = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, doneAt: true } });
  if (prev.length === 0) throw GONE();
  if (await cancelRefused(ids, status, prev.map((p) => p.status))) throw new UserError(CANCEL_NEEDS_NOTE);
  // the planner closing a row is closing it NOW, whatever day it was logged —
  // but a row already Done keeps the moment it was closed on
  const now = new Date();
  await prisma.$transaction(prev.map((p) => {
    const doneAt = !isDoneStatus(status) ? null : isDoneStatus(p.status) && p.doneAt ? p.doneAt : now;
    return prisma.closeoutEntry.update({ where: { id: p.id }, data: { status, doneAt, recordedBy: by } });
  }));
  revalidateCloseout();
}, "save the status");

/** Add one note to a row. Answers the note's id. */
export const addCloseoutNote = action(addCloseoutNoteSchema, "signedIn", async ({ id, text }) => {
  const by = await guardRows([id]);
  if (!text) throw new UserError("Type the note first.");
  const entry = await prisma.closeoutEntry.findUnique({ where: { id }, select: { id: true } });
  if (!entry) throw GONE();
  const note = await prisma.closeoutNote.create({ data: { entryId: id, text, recordedBy: by }, select: { id: true } });
  revalidateCloseout();
  return { id: note.id };
}, "add the note");

/** Rewrite one note's text — it keeps its time and author; an empty text is
 *  refused (delete the note instead). Answers the note's id. */
export const updateCloseoutNote = action(updateCloseoutNoteSchema, "signedIn", async ({ noteId, text }) => {
  if (!text) throw new UserError("Type the note first — delete it to remove it.");
  const note = await prisma.closeoutNote.findUnique({ where: { id: noteId }, select: { entryId: true, auto: true } });
  const by = await guardRows(note ? [note.entryId] : []);
  if (!note) throw new UserError("That note no longer exists.", "stale");
  // the log's own note rewritten is the person's from then on: theirs by name, and a reason like any other
  const changed = await prisma.closeoutNote.updateMany({ where: { id: noteId }, data: { text, ...(note.auto ? { auto: false, recordedBy: by } : {}) } });
  if (changed.count === 0) throw new UserError("That note no longer exists.", "stale");
  revalidateCloseout();
  return { id: noteId };
}, "save the note");

/** Delete one note — the row and its other notes stay. */
export const deleteCloseoutNote = action(deleteCloseoutNoteSchema, "signedIn", async ({ noteId }) => {
  const note = await prisma.closeoutNote.findUnique({ where: { id: noteId }, select: { entryId: true, auto: true, entry: { select: { status: true, _count: { select: { notes: { where: REASON_NOTES } } } } } } });
  await guardRows(note ? [note.entryId] : []);
  // a cancelled row keeps the reason it was cancelled for (the log's own trail is not one)
  if (note && !note.auto && isCancelledStatus(note.entry.status) && note.entry._count.notes <= 1) {
    throw new UserError("This note is why the row was cancelled — reopen the row before deleting it.");
  }
  await prisma.closeoutNote.deleteMany({ where: { id: noteId } });
  revalidateCloseout();
}, "delete the note");

export const deleteCloseoutEntry = action(closeoutEntrySchema, "signedIn", async ({ id }) => {
  await guardRows([id]);
  const gone = await prisma.closeoutEntry.deleteMany({ where: { id } });
  revalidateCloseout();
  if (gone.count === 0) throw GONE();
}, "delete the row");

/** A merged line's head, edited like a row: the SOI, product, MO and status
 *  typed there land on every row under it. Each row keeps its own date and
 *  quantity — those are what tell the closings apart. */
export const updateCloseoutGroup = action(updateCloseoutGroupSchema, "signedIn", async (input) => {
  const ids = idsOf(input);
  const by = await guardRows(ids);
  const f = read(input);
  if (!f.product) throw new UserError("Enter the product (Tank, Top Cover, …).");
  const prev = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, doneAt: true, ledgerId: true, updatedAt: true, closeoutMo: true } });
  if (prev.length === 0) throw GONE();
  if (prev.length < ids.length) throw stale();
  // the modal sends each row's last change as it drew them: saving a modal
  // opened before someone closed one of the rows must not put it back
  const versions = input.versions.split(",").map((v) => v.trim()).filter(Boolean);
  if (versions.length > 0) {
    const posted = input.ids.split(",").map((x) => Number(x.trim()));
    const seen = new Map(posted.map((id, n) => [id, versions[n]]));
    if (prev.some((p) => seen.get(p.id) !== undefined && new Date(seen.get(p.id)!).getTime() !== p.updatedAt.getTime())) throw stale();
  }
  if (!f.closeoutMo && prev.some((p) => p.ledgerId === null)) throw new UserError("Enter the ERP MO number.");
  if (await cancelRefused(ids, f.status, prev.map((p) => p.status))) throw new UserError(CANCEL_NEEDS_NOTE);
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
        if (moved.count === 0) throw stale();
      }
      await noteMoTyped(tx, prev, f.closeoutMo, by);
    });
  } catch (e) {
    // the page reads the rows again, so what moved shows
    if (e instanceof UserError && e.code === "stale") revalidateCloseout();
    throw e;
  }
  revalidateCloseout();
}, "save the line");

/** Delete every row of a merged line at once. */
export const deleteCloseoutEntries = action(closeoutRowsSchema, "signedIn", async (input) => {
  const ids = idsOf(input);
  await guardRows(ids);
  await prisma.closeoutEntry.deleteMany({ where: { id: { in: ids } } });
  revalidateCloseout();
}, "delete the rows");

/** Put on the log what the Plan Tracker shows finished and the log does not hold yet (the "Waiting to close" panel):
 *  the order's components posted (`keys`, closingKey), on the lines the user may record. Answers how many were added. */
export const addFromPlanTracker = action(addFromPlanTrackerSchema, "signedIn", async ({ keys }) => {
  if (!keys.length) throw new UserError("Nothing to add.");
  const lines: string[] = [];
  let by: string | null = null, refused: string | null = null;
  for (const l of PRODUCT_LINES) {
    const g = await requirePerm(linePermKey(l, "closeout"));
    if (g.error) refused = g.error;
    else { lines.push(l); by = g.user?.name ?? by; }
  }
  if (!lines.length) throw new UserError(refused ?? "Not allowed.", "forbidden");
  const added = await addClosingRows(keys, lines, by);
  revalidateCloseout();
  return { added };
}, "add the rows to Closing");

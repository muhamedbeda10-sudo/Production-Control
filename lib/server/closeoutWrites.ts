import "server-only";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { UserError } from "@/lib/server/errors";
import { linePermKey } from "@/lib/domain/permissions";
import { CANCEL_NEEDS_NOTE, isDoneStatus } from "@/lib/domain/closeout";
import { cancelRefused, noteMoTyped } from "@/lib/server/closeoutNotes";
import { normMo } from "@/lib/domain/mo";

// Closing's writes the page and the API's cards share (#633): the ERP MO typed on rows, their status, a note. Each is
// guarded by the Closing key of the rows' lines (the person's own, as on the page).

const GONE = () => new UserError("That row no longer exists.", "stale");

/** The account that may change these rows (the Closing key of each of their lines); refused: `forbidden`. */
export async function guardRows(ids: number[]) {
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

/** Change rows as one write: a note on each, the ERP MO typed (said on each row with who typed it), the status (a row
 *  closed now is closed NOW, one already Done keeps its moment; Cancelled needs a note, here or kept). Every check before
 *  the write; all or nothing. */
export async function changeRows(ids: number[], c: { mo?: string; status?: string; note?: string }) {
  const by = await guardRows(ids);
  const closeoutMo = c.mo === undefined ? null : normMo(c.mo);
  if (c.mo !== undefined && !closeoutMo) throw new UserError("Enter the ERP MO number.");
  if (c.status === "") throw new UserError("Pick a status.");
  const note = c.note?.trim();
  if (c.note !== undefined && !note) throw new UserError("Type the note first.");
  const prev = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, doneAt: true, closeoutMo: true } });
  if (prev.length === 0) throw GONE();
  const { status } = c;
  if (status && !note && await cancelRefused(ids, status, prev.map((p) => p.status))) throw new UserError(CANCEL_NEEDS_NOTE);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (note) await tx.closeoutNote.createMany({ data: prev.map((p) => ({ entryId: p.id, text: note, recordedBy: by })) });
    if (closeoutMo) {
      await tx.closeoutEntry.updateMany({ where: { id: { in: prev.map((p) => p.id) } }, data: { closeoutMo, recordedBy: by } });
      await noteMoTyped(tx, prev, closeoutMo, by);
    }
    if (status) for (const p of prev) {
      const doneAt = !isDoneStatus(status) ? null : isDoneStatus(p.status) && p.doneAt ? p.doneAt : now;
      await tx.closeoutEntry.update({ where: { id: p.id }, data: { status, doneAt, recordedBy: by } });
    }
  });
}

/** Add one note to a row; answers its id. */
export async function addRowNote(id: number, text: string) {
  const by = await guardRows([id]);
  if (!text) throw new UserError("Type the note first.");
  const entry = await prisma.closeoutEntry.findUnique({ where: { id }, select: { id: true } });
  if (!entry) throw GONE();
  const note = await prisma.closeoutNote.create({ data: { entryId: id, text, recordedBy: by }, select: { id: true } });
  return { id: note.id };
}

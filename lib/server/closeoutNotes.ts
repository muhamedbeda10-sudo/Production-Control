import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cancelsOpenRow, moTypedNote } from "@/lib/domain/closeout";

/** The notes that count as work on a row — every note but the log's own
 *  trail (`auto`): what "untouched" and "a reason to cancel" are counted on. */
export const REASON_NOTES = { auto: false } as const;

/** A note of the log's own trail on a row (`auto`): nobody's by name, and not work on the row. */
export async function addTrailNote(db: Pick<Prisma.TransactionClient, "closeoutNote">, entryId: number, text: string): Promise<void> {
  await db.closeoutNote.create({ data: { entryId, text, recordedBy: null, auto: true } });
}

/**
 * The log's trail of an MO typed, changed or emptied by hand: one note per
 * MO the rows had before, on the first of those rows — a merged line shows
 * its rows' notes together, so one says it for the line. Rows whose MO did
 * not change get none. Called inside the write's own transaction.
 */
export async function noteMoTyped(
  db: Pick<Prisma.TransactionClient, "closeoutNote">,
  rows: readonly { id: number; closeoutMo: string }[],
  to: string,
  by: string | null | undefined,
): Promise<void> {
  // the first row of each MO the rows had
  const firstOf = new Map<string, number>();
  for (const r of rows) firstOf.set(r.closeoutMo, Math.min(r.id, firstOf.get(r.closeoutMo) ?? r.id));
  for (const [from, id] of firstOf) {
    const text = moTypedNote(by, from, to);
    if (text) await addTrailNote(db, id, text);
  }
}

/** A row is cancelled only with a reason: refused while none of the rows
 *  moving to Cancelled from an open status carries a note of the office's. */
export async function cancelRefused(ids: readonly number[], next: string, prevStatuses: readonly string[]): Promise<boolean> {
  if (!cancelsOpenRow(next, prevStatuses)) return false;
  return (await prisma.closeoutNote.count({ where: { entryId: { in: [...ids] }, ...REASON_NOTES } })) === 0;
}

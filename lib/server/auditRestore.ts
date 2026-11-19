import "server-only";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAdmin, requirePerm } from "@/lib/server/auth";
import { linePermKey } from "@/lib/domain/permissions";
import { runAsRestore } from "@/lib/server/auditActor";
import { recheckChainLocked } from "@/lib/server/outputGuard";
import { UNLINKED_NOTE } from "@/lib/server/closeoutMirror";
import { emitEvent } from "@/lib/server/events";
import { UserError, userMessage } from "@/lib/server/errors";
import { AUDIT_TABLE_LABEL, RESTORE_TABLES, restoreData, restoreRefusal, type RestoreField } from "@/lib/domain/audit";
import { deptLabel } from "@/lib/domain/constants";
import { formatQty } from "@/lib/domain/format";

// Putting a deleted row back from the audit log: the log keeps a deleted row
// whole (the audit_rows trigger's `before`), so it is written again under its
// own id, exactly as it was — and what left with it in the same delete (a
// Daily log record's Close-out rows, a close-out row's notes) comes back with it.
// An admin's alone, like the deletes it undoes. A Daily log record goes back
// under its order's lock and only while the chain still holds with it.

type Tx = Prisma.TransactionClient;
type Logged = Record<string, unknown>;

export type RestoreOutcome = { ok: true; what: string } | { ok: false; error: string };

const GONE = "That row is already back.";

const record = (v: unknown): Logged | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Logged) : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** A table's own columns, as Prisma writes them. */
function fieldsOf(table: string): RestoreField[] {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === table);
  if (!model) throw new UserError("This row cannot be put back from the history.");
  return model.fields.filter((f) => f.kind !== "object" && f.name !== "updatedAt").map((f) => ({ name: f.name, date: f.type === "DateTime", json: f.type === "Json" }));
}

const dataOf = (table: string, before: Logged) => restoreData(fieldsOf(table), before);

/** The Close-out log's own key for the line of the row (or of the row a note is
 *  on): an admin follows it like everyone — what deleting the row asked for. */
async function closeoutRefusal(table: string, before: Logged): Promise<string | null> {
  if (table !== "CloseoutEntry" && table !== "CloseoutNote") return null;
  const entryId = int(before.entryId);
  const line = table === "CloseoutEntry" ? text(before.line)
    : entryId === null ? "" : (await prisma.closeoutEntry.findUnique({ where: { id: entryId }, select: { line: true } }))?.line ?? "";
  // a note whose row is gone is refused further down, with its own words
  if (!line) return null;
  return (await requirePerm(linePermKey(line, "closeout"))).error ?? null;
}

/** The rows of `table` deleted in the same delete as the row being put back —
 *  one delete is one transaction, and the log stamps a transaction's rows
 *  with one moment. */
async function deletedWith(tx: Tx, at: Date, table: string): Promise<Logged[]> {
  const rows = await tx.auditLog.findMany({ where: { at, table, action: "delete" }, orderBy: { id: "asc" }, select: { before: true } });
  return rows.map((r) => record(r.before)).filter((r): r is Logged => r !== null);
}

/** Write Close-out rows back with the notes deleted with them. A row whose
 *  closing is held by another row now, or is gone, comes back without it. */
async function putCloseoutRowsBack(tx: Tx, at: Date, rows: readonly Logged[]): Promise<number[]> {
  const back: number[] = [];
  for (const before of rows) {
    const id = int(before.id);
    if (id === null || (await tx.closeoutEntry.findUnique({ where: { id }, select: { id: true } }))) continue;
    const data = dataOf("CloseoutEntry", before);
    const ledgerId = int(before.ledgerId);
    if (ledgerId !== null) {
      const [ledger, holder] = await Promise.all([
        tx.handoverEntry.findUnique({ where: { id: ledgerId }, select: { id: true } }),
        tx.closeoutEntry.findUnique({ where: { ledgerId }, select: { id: true } }),
      ]);
      if (!ledger || holder) data.ledgerId = null;
    }
    await tx.closeoutEntry.create({ data: data as Prisma.CloseoutEntryUncheckedCreateInput });
    back.push(id);
  }
  if (back.length === 0) return back;
  for (const note of await deletedWith(tx, at, "CloseoutNote")) {
    const id = int(note.id);
    const entryId = int(note.entryId);
    if (id === null || entryId === null || !back.includes(entryId)) continue;
    if (await tx.closeoutNote.findUnique({ where: { id }, select: { id: true } })) continue;
    await tx.closeoutNote.create({ data: dataOf("CloseoutNote", note) as Prisma.CloseoutNoteUncheckedCreateInput });
  }
  return back;
}

/** A Daily log record, with what its delete took off the Close-out log: the open
 *  rows born from it (and the rest split off them) come back, and a
 *  row the ERP had closed — it stayed, unlinked — is its closing's again. */
async function putLedgerRowBack(tx: Tx, at: Date, before: Logged): Promise<number[]> {
  const id = int(before.id);
  if (id === null) throw new UserError("This row cannot be put back from the history.");
  const qty = typeof before.qty === "number" ? before.qty : 0;
  const mo = text(before.mo) || null;
  // the order held, and the chain judged with the record in it again
  await recheckChainLocked(tx, { dept: text(before.dept), bom: text(before.bom), mo, item: text(before.item), qty });
  if (await tx.handoverEntry.findUnique({ where: { id }, select: { id: true } })) throw new UserError(GONE);
  const data = dataOf("HandoverEntry", before);
  const machineId = int(before.machineId);
  if (machineId !== null && !(await tx.machine.findUnique({ where: { id: machineId }, select: { id: true } }))) data.machineId = null;
  await tx.handoverEntry.create({ data: data as Prisma.HandoverEntryUncheckedCreateInput });

  // the Done row that stayed without its closing takes it back
  const kept = await tx.auditLog.findMany({ where: { at, table: "CloseoutEntry", action: "update", changed: { has: "ledgerId" } }, select: { rowId: true, before: true } });
  const family = new Set<number>();
  for (const k of kept) {
    const was = record(k.before);
    const rowId = Number(k.rowId);
    if (!was || int(was.ledgerId) !== id || !Number.isInteger(rowId)) continue;
    family.add(rowId);
    const now = await tx.closeoutEntry.findUnique({ where: { id: rowId }, select: { ledgerId: true } });
    if (!now || now.ledgerId !== null) continue;
    await tx.closeoutEntry.update({ where: { id: rowId }, data: { ledgerId: id, orderMo: text(was.orderMo) || null, orderItem: text(was.orderItem) || null } });
    await tx.closeoutNote.deleteMany({ where: { entryId: rowId, text: UNLINKED_NOTE, recordedBy: null } });
  }
  // the rows deleted with it: its own, then whatever was split off the family
  const deleted = await deletedWith(tx, at, "CloseoutEntry");
  const mine: Logged[] = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const row of deleted) {
      const rowId = int(row.id);
      if (rowId === null || mine.includes(row)) continue;
      // split off the family, or the skid base row made beside one of it
      const split = int(row.splitFromId), skidOf = int(row.skidOfId);
      if (int(row.ledgerId) !== id && (split === null || !family.has(split)) && (skidOf === null || !family.has(skidOf))) continue;
      mine.push(row);
      family.add(rowId);
      grew = true;
    }
  }
  return putCloseoutRowsBack(tx, at, mine);
}

const REVALIDATE: Record<string, readonly string[]> = {
  HandoverEntry: ["/handover", "/", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/tracker", "/trace", "/closeout"],
  MasterOrder: ["/orders", "/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/trace", "/"],
  CloseoutEntry: ["/closeout", "/tracker"],
  CloseoutNote: ["/closeout"],
};

/** Put the row a line of the log deleted back. `auditId`: the line's id. */
export async function restoreDeleted(auditId: number): Promise<RestoreOutcome> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  if (!Number.isInteger(auditId) || auditId <= 0) return { ok: false, error: "Invalid history line." };
  const line = await prisma.auditLog.findUnique({ where: { id: auditId } });
  const before = record(line?.before);
  if (!line || line.action !== "delete" || !before || !RESTORE_TABLES.includes(line.table)) return { ok: false, error: "This row cannot be put back from the history." };
  const refusal = restoreRefusal(line.table, before);
  if (refusal) return { ok: false, error: refusal };
  const id = int(before.id);
  if (id === null) return { ok: false, error: "This row cannot be put back from the history." };
  const noKey = await closeoutRefusal(line.table, before);
  if (noKey) return { ok: false, error: noKey };

  try {
    await runAsRestore(() =>
      prisma.$transaction(async (tx) => {
        if (line.table === "HandoverEntry") {
          await putLedgerRowBack(tx, line.at, before);
        } else if (line.table === "MasterOrder") {
          const mo = text(before.mo);
          const taken = await tx.masterOrder.findFirst({ where: { OR: [{ id }, { mo }] }, select: { id: true } });
          if (taken) throw new UserError(`${mo} is in the Orders Registry already.`);
          await tx.masterOrder.create({ data: dataOf("MasterOrder", before) as Prisma.MasterOrderUncheckedCreateInput });
        } else if (line.table === "CloseoutEntry") {
          if ((await putCloseoutRowsBack(tx, line.at, [before])).length === 0) throw new UserError(GONE);
        } else {
          const entryId = int(before.entryId);
          if (await tx.closeoutNote.findUnique({ where: { id }, select: { id: true } })) throw new UserError(GONE);
          if (entryId === null || !(await tx.closeoutEntry.findUnique({ where: { id: entryId }, select: { id: true } }))) {
            throw new UserError("The Close-out log row this note was on is gone — put the row back first.");
          }
          await tx.closeoutNote.create({ data: dataOf("CloseoutNote", before) as Prisma.CloseoutNoteUncheckedCreateInput });
        }
      }, { timeout: 30_000 }),
    );
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "put the row back") };
  }

  for (const p of [...(REVALIDATE[line.table] ?? []), "/admin/history"]) revalidatePath(p);
  const kind = AUDIT_TABLE_LABEL[line.table] ?? "Row";
  if (line.table === "HandoverEntry") {
    const words = `${formatQty(typeof before.qty === "number" ? before.qty : 0)} × ${text(before.item)} on ${text(before.mo) || text(before.bom)} — ${deptLabel(text(before.dept))}`;
    await emitEvent({
      type: "dailylog.changed",
      subject: text(before.mo) || text(before.bom),
      summary: `Put back the deleted Daily log row ${words}`,
      data: { action: "restored", ids: [id], dept: text(before.dept), mo: text(before.mo) || null, bom: text(before.bom), item: text(before.item), qty: typeof before.qty === "number" ? before.qty : 0 },
    });
  } else if (line.table === "MasterOrder") {
    await emitEvent({ type: "order.edited", subject: text(before.mo), summary: `Put ${text(before.mo)} back in the Orders Registry`, data: { action: "restored", mo: text(before.mo) } });
  }
  return { ok: true, what: `${kind} put back.` };
}

/** Of these deleted rows of the log, the ones still gone — the rest were put
 *  back (or made again under the same id). `rows`: table and row id. */
export async function stillGone(rows: readonly { table: string; rowId: string }[]): Promise<Set<string>> {
  const gone = new Set<string>();
  const byTable = new Map<string, number[]>();
  for (const r of rows) {
    const id = Number(r.rowId);
    if (!RESTORE_TABLES.includes(r.table) || !Number.isInteger(id)) continue;
    byTable.set(r.table, [...(byTable.get(r.table) ?? []), id]);
  }
  await Promise.all([...byTable].map(async ([table, ids]) => {
    const where = { where: { id: { in: ids } }, select: { id: true } } as const;
    const there = table === "HandoverEntry" ? await prisma.handoverEntry.findMany(where)
      : table === "MasterOrder" ? await prisma.masterOrder.findMany(where)
        : table === "CloseoutEntry" ? await prisma.closeoutEntry.findMany(where)
          : await prisma.closeoutNote.findMany(where);
    const have = new Set(there.map((t) => t.id));
    for (const id of ids) if (!have.has(id)) gone.add(`${table}|${id}`);
  }));
  return gone;
}

import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Renaming an order's MO.
//
// Nothing in the database points at an order by its id: every record of an
// order — the daily log, the weekly plans, the worklists, the material, the
// nesting, the close-out's leftovers — carries the plan's MO as text. So a
// rename moves that text in every one of them, in the same transaction as
// the order itself, or the order would lose its history.
//
// It never merges: if anything is already filed under the new MO (an order,
// or records left behind by one), the rename is refused and the tables that
// hold them are named, so nothing is mixed up with another order's rows.
//
// Columns that look like an MO but are another series are left alone: the
// ERP's SF01 numbers on the Close-out log (closeoutMo), a material line's own
// MO (MaterialUsage.mo) and the MO a closing was closed on (MoMaterialEntry.closedMo).

type Db = Prisma.TransactionClient | typeof prisma;
type Where = { mo: string | { equals: string; mode: "insensitive" } };

/** Every table that files a record under the plan's MO, and how to read and move it. */
const TABLES: { name: string; label: string; count: (db: Db, w: Where) => Promise<number>; move: (db: Db, from: string, to: string) => Promise<unknown> }[] = [
  { name: "PlanOrder", label: "weekly plan rows", count: (db, w) => db.planOrder.count({ where: w }), move: (db, a, b) => db.planOrder.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "PlanSchedule", label: "weekly plan days", count: (db, w) => db.planSchedule.count({ where: w }), move: (db, a, b) => db.planSchedule.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "HandoverEntry", label: "Daily log entries", count: (db, w) => db.handoverEntry.count({ where: w }), move: (db, a, b) => db.handoverEntry.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "WorklistDateOverride", label: "worklist date moves", count: (db, w) => db.worklistDateOverride.count({ where: w }), move: (db, a, b) => db.worklistDateOverride.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "WorklistLineHide", label: "hidden worklist lines", count: (db, w) => db.worklistLineHide.count({ where: w }), move: (db, a, b) => db.worklistLineHide.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "WorklistPush", label: "orders sent to a worklist", count: (db, w) => db.worklistPush.count({ where: w }), move: (db, a, b) => db.worklistPush.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "WorklistMachine", label: "worklist machine picks", count: (db, w) => db.worklistMachine.count({ where: w }), move: (db, a, b) => db.worklistMachine.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "ReturnEntry", label: "returns", count: (db, w) => db.returnEntry.count({ where: w }), move: (db, a, b) => db.returnEntry.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "QueueNote", label: "worklist notes", count: (db, w) => db.queueNote.count({ where: w }), move: (db, a, b) => db.queueNote.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "RunOrderEntry", label: "run-order entries", count: (db, w) => db.runOrderEntry.count({ where: w }), move: (db, a, b) => db.runOrderEntry.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "PartRecord", label: "part records and opening balance", count: (db, w) => db.partRecord.count({ where: w }), move: (db, a, b) => db.partRecord.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "ProductionLogLine", label: "production desk lines", count: (db, w) => db.productionLogLine.count({ where: w }), move: (db, a, b) => db.productionLogLine.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "SheetCutLog", label: "sheet cut records", count: (db, w) => db.sheetCutLog.count({ where: w }), move: (db, a, b) => db.sheetCutLog.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "NestRunPart", label: "nesting parts", count: (db, w) => db.nestRunPart.count({ where: w }), move: (db, a, b) => db.nestRunPart.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "FloorReminder", label: "floor reminders", count: (db, w) => db.floorReminder.count({ where: w }), move: (db, a, b) => db.floorReminder.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "ClosedBaseline", label: "Closed column baselines", count: (db, w) => db.closedBaseline.count({ where: w }), move: (db, a, b) => db.closedBaseline.updateMany({ where: { mo: a }, data: { mo: b } }) },
  { name: "CloseoutEntry", label: "Closing rows", count: (db, w) => db.closeoutEntry.count({ where: { orderMo: w.mo } }), move: (db, a, b) => db.closeoutEntry.updateMany({ where: { orderMo: a }, data: { orderMo: b } }) },
  { name: "MaterialUsage", label: "material lines", count: (db, w) => db.materialUsage.count({ where: { parentMo: w.mo } }), move: (db, a, b) => db.materialUsage.updateMany({ where: { parentMo: a }, data: { parentMo: b } }) },
  // the 🧱 material keeps the MO in upper case
  { name: "MoMaterialBom", label: "🧱 material BOMs", count: (db, w) => db.moMaterialBom.count({ where: w }), move: (db, a, b) => db.moMaterialBom.updateMany({ where: { mo: { equals: a, mode: "insensitive" } }, data: { mo: b.toUpperCase() } }) },
  { name: "MoMaterialSpec", label: "🧱 material specs", count: (db, w) => db.moMaterialSpec.count({ where: w }), move: (db, a, b) => db.moMaterialSpec.updateMany({ where: { mo: { equals: a, mode: "insensitive" } }, data: { mo: b.toUpperCase() } }) },
  { name: "MoMaterialEntry", label: "🧱 material entries", count: (db, w) => db.moMaterialEntry.count({ where: w }), move: (db, a, b) => db.moMaterialEntry.updateMany({ where: { mo: { equals: a, mode: "insensitive" } }, data: { mo: b.toUpperCase() } }) },
];

/** What is already filed under `mo` (any case), table by table — an empty
 *  list when the MO is free to take. The order itself counts. */
export async function moTaken(mo: string, db: Db = prisma): Promise<string[]> {
  const w: Where = { mo: { equals: mo, mode: "insensitive" } };
  const [orders, ...counts] = await Promise.all([db.masterOrder.count({ where: w }), ...TABLES.map((t) => t.count(db, w))]);
  const taken = TABLES.map((t, i) => ({ t, n: counts[i] })).filter((x) => x.n > 0).map((x) => `${x.n} ${x.t.label}`);
  return orders > 0 ? [`an order in the registry`, ...taken] : taken;
}

/** Move every record of the order `from` to `to` — the order's own row is
 *  the caller's. Run inside the caller's transaction (`tx`), after moTaken. */
export async function moveOrderRecords(tx: Prisma.TransactionClient, from: string, to: string): Promise<void> {
  for (const t of TABLES) await t.move(tx, from, to);
}

/** The tables a rename moves, by model name — for the tests. */
export const RENAMED_TABLES: readonly string[] = TABLES.map((t) => t.name);

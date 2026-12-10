import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import { isBoxLine, type ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import { engineTracker } from "@/lib/server/tracking";

/** The mark store a line keeps its BOMs in: the panels and the meter boxes share the one stamped LV (a BOM belongs to
 *  one line, and the marks made before the boxes were a line of their own stay where they are; ADR 0026). */
const storeOf = (line: ProductLine): ProductLine => (line === "MB" ? "LV" : line);
import { BOM_MAX, bomPrepKey, bomPrepRefusal, isBomPrepState, type BomPrepEventView, type BomPrepMark, type BomPrepState } from "@/lib/domain/bomPrep";

// A BOM's drawing and nesting marks (lib/domain/bomPrep.ts): read for a sheet
// of BOMs, read as one BOM's history, and made — a new row each time, never a
// change to one before.

/** The rows of one BOM's history read at most. */
const HISTORY_MAX = 200;

type Row = { id: number; state: string; date: Date; note: string | null; by: string | null; createdAt: Date };

const view = (r: Row): BomPrepEventView => ({
  id: r.id,
  state: isBomPrepState(r.state) ? r.state : "none",
  dateISO: toISODate(r.date),
  by: r.by,
  atISO: r.createdAt.toISOString(),
  note: r.note,
});

/** The latest mark of each of these BOMs of a line, by bomPrepKey — a BOM
 *  with no mark, or stepped back to "none", is left out. */
export async function bomPrepMarks(line: ProductLine, boms: readonly string[]): Promise<Record<string, BomPrepMark>> {
  const keys = [...new Set(boms.map(bomPrepKey).filter((b) => b.length > 0 && b.length <= BOM_MAX))];
  if (keys.length === 0) return {};
  // the newest row of each BOM: one row a BOM, read in the database
  const rows = await prisma.bomPrepEvent.findMany({
    where: { line: storeOf(line), bom: { in: keys } },
    orderBy: [{ bom: "asc" }, { id: "desc" }],
    distinct: ["bom"],
    select: { id: true, bom: true, state: true, date: true, note: true, by: true, createdAt: true },
  });
  const out: Record<string, BomPrepMark> = {};
  for (const r of rows) {
    const v = view(r);
    if (v.state !== "none") out[r.bom] = { state: v.state, dateISO: v.dateISO, by: v.by, atISO: v.atISO, note: v.note };
  }
  return out;
}

/** One BOM's marks, the newest first — the first is its state now. */
export async function bomPrepHistory(line: ProductLine, bom: string): Promise<BomPrepEventView[]> {
  const key = bomPrepKey(bom);
  if (!key || key.length > BOM_MAX) return [];
  const rows = await prisma.bomPrepEvent.findMany({
    where: { line: storeOf(line), bom: key },
    orderBy: { id: "desc" },
    take: HISTORY_MAX,
    select: { id: true, state: true, date: true, note: true, by: true, createdAt: true },
  });
  return rows.map(view);
}

/** Whether a line has an order on this BOM — a mark is made only on a BOM the registry knows. A box line (LV, MB)
 *  asks its own plan's orders as the engine counts them: the two share a store, so the store's line would let one
 *  line's right mark the other's BOMs (ADR 0026). */
export async function bomOnLine(line: ProductLine, bom: string): Promise<boolean> {
  const key = bomPrepKey(bom);
  if (!key || key.length > BOM_MAX) return false;
  if (isBoxLine(line)) return rowsOfLine((await engineTracker())?.lv ?? [], line).some((r) => bomPrepKey(r.bom) === key);
  // matched as the marks key it: trimmed, upper-cased
  const hit = await prisma.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM "MasterOrder" WHERE "line" = ${storeOf(line)} AND upper(btrim("bom")) = ${key} LIMIT 1`;
  return hit.length > 0;
}

/** Mark a BOM of a line: what is ready now, the day it was ready, a note. A
 *  new row — the marks before it stay as its history. */
export async function setBomPrep(
  input: { line: ProductLine; bom: string; state: BomPrepState; dateISO: string; note: string | null },
  user: Pick<User, "id" | "name">,
): Promise<{ from: BomPrepState; mark: BomPrepEventView }> {
  const key = bomPrepKey(input.bom);
  if (!key || key.length > BOM_MAX) throw new UserError("Pick a BOM.");
  if (!(await bomOnLine(input.line, key))) throw new UserError(`${key} is not a BOM of an order on this line.`);
  const note = input.note?.trim() ? input.note.trim() : null;
  const date = parseISODate(input.dateISO);
  if (!date) throw new UserError("Pick the day it was ready.");
  return prisma.$transaction(async (tx) => {
    // one mark of a BOM at a time: the next waits for this one, so each reads the one before it
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bomPrep|${storeOf(input.line)}|${key}`}))`;
    const last = await tx.bomPrepEvent.findFirst({
      where: { line: storeOf(input.line), bom: key },
      orderBy: { id: "desc" },
      select: { id: true, state: true, date: true, note: true, by: true, createdAt: true },
    });
    const current = last ? view(last) : null;
    const refusal = bomPrepRefusal({ state: input.state, dateISO: input.dateISO, note }, current, factoryDayISO(new Date()));
    if (refusal) throw new UserError(refusal);
    const row = await tx.bomPrepEvent.create({
      data: { line: storeOf(input.line), bom: key, state: input.state, date, note, byId: user.id, by: user.name },
      select: { id: true, state: true, date: true, note: true, by: true, createdAt: true },
    });
    return { from: current?.state ?? "none", mark: view(row) };
  });
}

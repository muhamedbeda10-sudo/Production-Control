import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ChainRefused, sameTotal } from "@/lib/server/outputGuard";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { dayMovedRefusal, importFileRef, isSha256, shiftOfLine, type DayRecordedRow, type DayScope, type ImportFileRef, type ImportKind, type PriorImport } from "@/lib/domain/importGuard";

// The server side of the guard against a file counted twice
// (lib/domain/importGuard.ts): the file's hash and the saves already made
// from it (ImportFile), and what the Daily log already holds on a day.

type Db = Prisma.TransactionClient | typeof prisma;

const MS_PER_DAY = 86_400_000;

/** The SHA-256 of a file's bytes, lower-case hex. */
export const sha256Hex = (bytes: ArrayBuffer | Uint8Array): string => createHash("sha256").update(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).digest("hex");

/** The server's word that it hashed these bytes itself, for this person (audit SEC-10): a read route
 *  hands it out beside the hash it computed, and the save takes a file's hash only when its seal
 *  matches — a hash the browser made up, or one read for someone else, names no file. */
export function fileSeal(sha256: string, userId: number): string {
  const key = process.env.AI_SECRET || process.env.DATABASE_URL || "dev";
  return createHmac("sha256", `file-seal:${key}`).update(`${userId}:${sha256}`).digest("hex");
}

/** A save's file when the server read it for this person (its seal matches), else null: the save goes on as
 *  typed by hand, with no file named. */
export function sealedFileRef(x: unknown, userId: number): ImportFileRef | null {
  const ref = importFileRef(x);
  const seal = x && typeof x === "object" ? (x as { seal?: unknown }).seal : undefined;
  if (!ref || typeof seal !== "string" || !/^[0-9a-f]{64}$/.test(seal)) return null;
  return timingSafeEqual(Buffer.from(seal, "hex"), Buffer.from(fileSeal(ref.sha256, userId), "hex")) ? ref : null;
}

/** The saves already made from each file, the newest first (five at most), by its hash. `except`: rows left
 *  out — the ones this popup's own earlier save made. */
export async function priorImports(kind: ImportKind, hashes: readonly string[], except: readonly number[] = []): Promise<Map<string, PriorImport[]>> {
  const out = new Map<string, PriorImport[]>();
  const wanted = [...new Set(hashes.filter(isSha256))];
  if (wanted.length === 0) return out;
  const rows = await prisma.importFile.findMany({
    where: { kind, sha256: { in: wanted }, ...(except.length ? { id: { notIn: [...except] } } : {}) },
    orderBy: { id: "desc" },
    take: 200,
  });
  for (const r of rows) {
    const list = out.get(r.sha256) ?? [];
    if (list.length < 5) list.push({ id: r.id, atISO: r.createdAt.toISOString(), by: r.by, about: r.about, lines: r.lines, again: r.again });
    out.set(r.sha256, list);
  }
  return out;
}

/** The rows a save may call its own: the ones its files name that this person made of these same files. */
export async function ownImportIds(kind: ImportKind, files: readonly ImportFileRef[], userId: number): Promise<number[]> {
  const named = files.filter((f) => f.importId !== null);
  if (named.length === 0) return [];
  const rows = await prisma.importFile.findMany({ where: { kind, byId: userId, id: { in: named.map((f) => f.importId!) } }, select: { id: true, sha256: true } });
  return rows.filter((r) => named.some((f) => f.importId === r.id && f.sha256 === r.sha256)).map((r) => r.id);
}

/** A save made from a file, kept: a new row, or — the popup saving again from the file it already saved
 *  from — more lines on its own row. The row's id, or null when it could not be kept (the save itself stands). */
export async function noteImport(a: {
  kind: ImportKind; file: ImportFileRef; own: readonly number[]; line: string | null; about: string; lines: number; again: boolean; user: { id: number; name: string | null };
}): Promise<number | null> {
  try {
    if (a.file.importId !== null && a.own.includes(a.file.importId)) {
      await prisma.importFile.update({ where: { id: a.file.importId }, data: { lines: { increment: a.lines }, ...(a.again ? { again: true } : {}) } });
      return a.file.importId;
    }
    const row = await prisma.importFile.create({
      data: { kind: a.kind, sha256: a.file.sha256, fileName: a.file.name, size: a.file.size, line: a.line, about: a.about.slice(0, 300), lines: a.lines, again: a.again, byId: a.user.id, by: a.user.name },
      select: { id: true },
    });
    return row.id;
  } catch (e) {
    console.error("[import file] not kept", e);
    return null;
  }
}

/** The Daily log rows a line's day total is read from — on the shift its save goes on (shiftOfLine). */
function scopeWhere(s: DayScope, shift: string | null): Prisma.HandoverEntryWhereInput | null {
  const date = parseISODate(s.dayISO);
  if (!date) return null;
  const day = { date: { gte: date, lt: new Date(date.getTime() + MS_PER_DAY) }, dept: s.dept, item: s.item, shift: shiftOfLine(s.dept, shift) };
  if (s.mo) return { ...day, mo: s.mo };
  const any: Prisma.HandoverEntryWhereInput[] = [...(s.bom ? [{ bom: s.bom }] : []), ...(s.mos?.length ? [{ mo: { in: [...s.mos] } }] : [])];
  return any.length ? { ...day, OR: any } : null;
}

/** The pieces the Daily log holds on a day for a line's order (or BOM), item and stage — corrections taken
 *  off, never below 0. Read through the transaction that writes when one is given. */
export async function dayRecorded(db: Db, s: DayScope, shift: string | null): Promise<number> {
  const where = scopeWhere(s, shift);
  if (!where) return 0;
  const sum = await db.handoverEntry.aggregate({ _sum: { qty: true }, where });
  return Math.max(0, Math.round((sum._sum.qty ?? 0) * 1000) / 1000);
}

/** A top-up's figure judged again under the order's lock: the day must still hold what the save read, or
 *  the line is refused — two people saving the same report at once cannot both add. */
export async function assertDayHolds(tx: Prisma.TransactionClient, s: DayScope, holds: number | null, shift: string | null): Promise<void> {
  if (holds === null) return;
  const now = await dayRecorded(tx, s, shift);
  if (!sameTotal(now, holds)) throw new ChainRefused(dayMovedRefusal(holds, now));
}

/** `dayHolds` as a record's form carries it: the figure, or null when the write is not a top-up. */
export function dayHoldsOf(formData: FormData): number | null {
  const v = formData.get("dayHolds");
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** What the Daily log holds on these days, summed by order, item and stage — what the popups show beside a
 *  line and the saves top up against. */
export async function dayRecordedRows(dayISOs: readonly string[]): Promise<DayRecordedRow[]> {
  const days = [...new Set(dayISOs)].map((d) => parseISODate(d)).filter((d): d is Date => d !== null).slice(0, 31);
  if (days.length === 0) return [];
  const rows = await prisma.handoverEntry.groupBy({
    by: ["date", "dept", "item", "mo", "bom", "shift"],
    where: { OR: days.map((d) => ({ date: { gte: d, lt: new Date(d.getTime() + MS_PER_DAY) } })) },
    _sum: { qty: true },
  });
  return rows.map((r) => ({ dayISO: toISODate(r.date), dept: r.dept, item: r.item, mo: r.mo, bom: r.bom, shift: r.shift, qty: r._sum.qty ?? 0 }));
}

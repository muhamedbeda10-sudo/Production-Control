import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { importFileRef, isSha256, type ImportFileRef, type ImportKind, type PriorImport } from "@/lib/domain/importGuard";

// The server side of the guard against a file counted twice
// (lib/domain/importGuard.ts): the file's hash and the saves already made
// from it (ImportFile).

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

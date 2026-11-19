import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { MATERIAL_HISTORY_PERM } from "@/lib/domain/permissions";
import { XLSX_TYPE, cleanFileName } from "@/lib/domain/aiFiles";
import type { ProductLine } from "@/lib/domain/lines";
import {
  materialChanges, materialFigures, materialLineLabel, materialSnapshot,
  type MaterialFieldChange, type MaterialRevisionAction, type MaterialSnapshot,
} from "@/lib/domain/materialHistory";

// MATERIAL's history (lib/domain/materialHistory.ts): every upload of the
// sheet is kept with its file, and every line it added, changed or removed is
// written beside the change itself — in the same transaction — with the line
// before and after, so what the table read on any day can be shown and the
// sheet that changed it downloaded again.

/** The upload a run of the importer writes its revisions under. */
export interface MaterialImportRun {
  importId: number;
  line: ProductLine;
  by: string;
  byId: number | null;
}

export interface MaterialUpload {
  name: string;
  type: string;
  byId: number | null;
}

/** Keep the uploaded file and open the upload's record. The same bytes kept
 *  before are not stored twice: the record names them by their sha256. */
export async function openMaterialImport(o: {
  line: ProductLine; bytes: ArrayBuffer; upload: MaterialUpload | null; by: string | null; prune: boolean; sheet: string;
}): Promise<MaterialImportRun> {
  const bytes = new Uint8Array(o.bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const kept = await prisma.materialImport.findFirst({ where: { sha256, data: { not: null } }, select: { id: true } });
  const by = o.by?.trim() || "Unknown";
  const name = o.upload?.name.trim() ? cleanFileName(o.upload.name) : "material.xlsx";
  const row = await prisma.materialImport.create({
    data: {
      line: o.line, fileName: name, type: /^application\/[\w.+-]+$/.test(o.upload?.type ?? "") ? o.upload!.type : XLSX_TYPE, size: bytes.byteLength,
      sha256, data: kept ? null : bytes, sheet: o.sheet, prune: o.prune, by, byId: o.upload?.byId ?? null,
    },
    select: { id: true },
  });
  return { importId: row.id, line: o.line, by, byId: o.upload?.byId ?? null };
}

type Totals = { added: number; updated: number; unchanged: number };

/** Run an upload's writes, and keep its totals on its record whatever
 *  happens to them — an upload stopped part-way still says what it set out
 *  to do, beside the changes it did write. An upload with no record (it
 *  changed no figure) just writes. */
export async function writeUpload<T extends { removed: number }>(run: MaterialImportRun | null, totals: Totals, write: () => Promise<T>): Promise<T> {
  if (!run) return write();
  const close = (removed: number) => prisma.materialImport.update({ where: { id: run.importId }, data: { ...totals, removed } });
  try {
    const res = await write();
    await close(res.removed);
    return res;
  } catch (e) {
    await close(0).catch(() => {});
    throw e;
  }
}

type Row = Record<string, unknown> & { id: number };

/** Whether a line's figures (what a person reads) differ before and after —
 *  a row that only moved in the sheet, or a stamp, is no change. */
export const lineChanged = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  materialChanges(materialSnapshot(before), materialSnapshot(after)).length > 0;

/** The revision for one line — added (no before), removed (no after) or
 *  changed — or null when nothing a person reads changed (a row that only
 *  moved in the sheet, a stamp). */
export function revisionOf(run: MaterialImportRun, before: Row | null, after: Row | null): Prisma.MaterialRevisionCreateManyInput | null {
  const was = before ? materialSnapshot(before) : null;
  const now = after ? materialSnapshot(after) : null;
  const row = after ?? before;
  const named = now ?? was;
  if (!row || !named || typeof row.id !== "number") return null;
  if (was && now && materialChanges(was, now).length === 0) return null;
  const action: MaterialRevisionAction = !was ? "add" : !now ? "remove" : "update";
  return {
    importId: run.importId, usageId: row.id, line: run.line, action, label: materialLineLabel(named),
    before: was ? (was as unknown as Prisma.InputJsonValue) : undefined,
    after: now ? (now as unknown as Prisma.InputJsonValue) : undefined,
    by: run.by, byId: run.byId,
  };
}

export const revisionsOf = (run: MaterialImportRun | null, pairs: readonly { before: Row | null; after: Row | null }[]) =>
  run ? pairs.map((p) => revisionOf(run, p.before, p.after)).filter((r) => r !== null) : [];

/** Drop lines the file no longer carries, each with its revision — what it
 *  read is kept in the history. The number removed. */
export async function removeLines(run: MaterialImportRun | null, lines: readonly Row[]): Promise<number> {
  if (lines.length === 0) return 0;
  const revs = revisionsOf(run, lines.map((r) => ({ before: r, after: null })));
  const [del] = await prisma.$transaction([
    prisma.materialUsage.deleteMany({ where: { id: { in: lines.map((r) => r.id) } } }),
    ...(revs.length ? [prisma.materialRevision.createMany({ data: revs })] : []),
  ]);
  return (del as Prisma.BatchPayload).count;
}

// ---- reading it back: the tab's History ----

/** Who may read the History and download its sheets: someone who sees the
 *  MATERIAL tab and holds its right. Null for anyone else. */
export async function materialViewer() {
  const user = await getCurrentUser();
  return user && canSeePath(hiddenTabsOf(user), "/material") && hasPerm(user, MATERIAL_HISTORY_PERM) ? user : null;
}

export interface MaterialImportView {
  id: number;
  at: string;
  by: string;
  fileName: string;
  size: number;
  sheet: string;
  prune: boolean;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  /** Lines this upload changed, as the history counts them. */
  changes: number;
}

export interface MaterialRevisionView {
  id: number;
  importId: number | null;
  usageId: number;
  at: string;
  by: string;
  action: MaterialRevisionAction;
  label: string;
  /** Changed: each field's before → after. */
  changes: MaterialFieldChange[];
  /** Added or removed: the figures the line carried. */
  figures: { label: string; value: string }[];
}

/** The uploads of a line's sheet, newest first. */
export async function getMaterialImports(line: ProductLine, take = 100): Promise<MaterialImportView[]> {
  const rows = await prisma.materialImport.findMany({
    // an upload is listed for the lines it changed — one that wrote none (the
    // same lines added a moment earlier by another upload) has nothing to show
    where: { line, revisions: { some: {} } }, orderBy: { at: "desc" }, take,
    select: { id: true, at: true, by: true, fileName: true, size: true, sheet: true, prune: true, added: true, updated: true, unchanged: true, removed: true },
  });
  // the changes counted for these uploads alone, not the whole history
  const counts = rows.length === 0 ? [] : await prisma.materialRevision.groupBy({ by: ["importId"], where: { importId: { in: rows.map((r) => r.id) } }, _count: { _all: true } });
  const changes = new Map(counts.map((c) => [c.importId, c._count._all]));
  return rows.map(({ at, ...r }) => ({ ...r, at: at.toISOString(), changes: changes.get(r.id) ?? 0 }));
}

const asAction = (a: string): MaterialRevisionAction => (a === "add" || a === "remove" ? a : "update");
const snap = (j: Prisma.JsonValue | null): MaterialSnapshot | null =>
  j && typeof j === "object" && !Array.isArray(j) ? materialSnapshot(j as Record<string, unknown>) : null;

function revisionView(r: { id: number; importId: number | null; usageId: number; at: Date; by: string; action: string; label: string; before: Prisma.JsonValue | null; after: Prisma.JsonValue | null }): MaterialRevisionView {
  const action = asAction(r.action);
  const before = snap(r.before), after = snap(r.after);
  return {
    id: r.id, importId: r.importId, usageId: r.usageId, at: r.at.toISOString(), by: r.by, action, label: r.label,
    changes: before && after ? materialChanges(before, after) : [],
    figures: action === "add" && after ? materialFigures(after) : action === "remove" && before ? materialFigures(before) : [],
  };
}

export const MATERIAL_REVISIONS_SHOWN = 500;

/** The changes to a line's table — of one upload, or every upload's
 *  matching a search — newest first, at most `take`. */
export async function getMaterialRevisions(line: ProductLine, f: { importId?: number; q?: string; take?: number }): Promise<{ rows: MaterialRevisionView[]; more: boolean }> {
  const q = f.q?.trim();
  const take = Math.min(f.take ?? MATERIAL_REVISIONS_SHOWN, MATERIAL_REVISIONS_SHOWN);
  const where: Prisma.MaterialRevisionWhereInput = {
    line,
    ...(f.importId ? { importId: f.importId } : {}),
    ...(q ? { OR: [{ label: { contains: q, mode: "insensitive" } }, { by: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const rows = await prisma.materialRevision.findMany({ where, orderBy: [{ at: "desc" }, { id: "desc" }], take: take + 1 });
  return { rows: rows.slice(0, take).map((r) => revisionView(r)), more: rows.length > take };
}

/** An upload's file, for its download — the bytes wherever they are kept. */
export async function materialImportFile(id: number): Promise<{ name: string; type: string; line: string; data: Uint8Array } | null> {
  const row = await prisma.materialImport.findUnique({ where: { id }, select: { fileName: true, type: true, line: true, sha256: true, data: true } });
  if (!row) return null;
  const data = row.data ?? (await prisma.materialImport.findFirst({ where: { sha256: row.sha256, data: { not: null } }, select: { data: true } }))?.data;
  return data ? { name: row.fileName, type: row.type, line: row.line, data } : null;
}

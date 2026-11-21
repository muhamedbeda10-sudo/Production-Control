import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ProductLine } from "@/lib/domain/lines";
import { materialChanges, materialFigures, materialSnapshot, type MaterialFieldChange, type MaterialRevisionAction, type MaterialSnapshot } from "@/lib/domain/materialHistory";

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

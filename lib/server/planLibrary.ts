import "server-only";
import { prisma } from "@/lib/db";
import { LIB_TABLES, toCsv, type LibRow, type LibTableSpec } from "@/lib/domain/planLibrary";

// The planning library as the app keeps it (ADR 0043, #418): a table's rows in the file's order, and the table as the
// planner's file (the planner reads it back through GET /api/planning/library, #418 phase 2).

const reader: Record<LibTableSpec["model"], () => Promise<LibRow[]>> = {
  LibModel: () => prisma.libModel.findMany({ orderBy: { ord: "asc" } }),
  LibCutPart: () => prisma.libCutPart.findMany({ orderBy: { ord: "asc" } }),
  LibGap: () => prisma.libGap.findMany({ orderBy: [{ ord: "asc" }, { id: "asc" }] }),
  LibSheetCutTime: () => prisma.libSheetCutTime.findMany({ orderBy: { ord: "asc" } }),
  LibFinRate: () => prisma.libFinRate.findMany({ orderBy: { ord: "asc" } }),
};

/** A table's rows, in the file's order. */
export const libraryRows = (spec: LibTableSpec): Promise<LibRow[]> => reader[spec.model]();

/** Every table as the planner's file: { file: csv text }. */
export async function libraryFiles(): Promise<Record<string, string>> {
  const files = await Promise.all(LIB_TABLES.map(async (s) => [s.file, toCsv(s, await libraryRows(s))] as const));
  return Object.fromEntries(files);
}

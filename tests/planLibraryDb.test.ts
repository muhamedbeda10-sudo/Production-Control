import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIB_TABLES, libTable } from "@/lib/domain/planLibrary";

// ADR 0043 (#418): the migration seeds the planning library from the planner's files; read back from PostgreSQL and
// written as files they are the files, byte for byte, and each table holds as many rows as its file.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it only reads): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("the planning library in the database (#418)", () => {
  let L: typeof import("@/lib/server/planLibrary");
  let db: typeof import("@/lib/db").prisma;
  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    L = await import("@/lib/server/planLibrary");
    db = (await import("@/lib/db")).prisma;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("holds every file's rows and gives each file back as it is", async () => {
    const files = await L.libraryFiles();
    for (const spec of LIB_TABLES) {
      const text = readFileSync(join(process.cwd(), "planner", spec.file), "utf8");
      expect(files[spec.file], spec.file).toBe(text);
    }
  });

  it("changes a row only after review, refuses a stale or bad one, and adds and deletes", async () => {
    const view = await L.libraryView("finRates", null);
    const row = view.rows[0], cells = [...row.cells];
    const kva = view.columns.findIndex((c) => c.kind !== "text");
    const edited = cells.map((c, i) => (i === kva ? String(Number(c) + 1) : c));
    const review = await L.reviewLibraryChange({ table: "finRates", key: row.key, version: row.version, cells: edited });
    expect(review.changes).toEqual([{ header: view.columns[kva].header, from: cells[kva], to: edited[kva] }]);
    await expect(L.reviewLibraryChange({ table: "finRates", key: row.key, version: row.version, cells })).rejects.toThrow("Nothing changed.");
    await expect(L.reviewLibraryChange({ table: "finRates", key: row.key, version: row.version, cells: cells.map((c, i) => (i === kva ? "abc" : c)) }))
      .rejects.toMatchObject({ fields: { [view.columns[kva].header]: expect.any(String) } });
    try {
      await L.saveLibraryChange({ table: "finRates", key: row.key, version: row.version, cells: edited });
      // in Change history under the row's own key (the table's key is bandId, not id)
      const logged = await db.auditLog.findFirst({ where: { table: "LibFinRate", rowId: row.key }, orderBy: { id: "desc" } });
      expect(logged).toMatchObject({ action: "update" });
      // the version read before the save is stale now
      await expect(L.saveLibraryChange({ table: "finRates", key: row.key, version: row.version, cells })).rejects.toThrow(/Someone changed this row/);
      const after = (await L.libraryView("finRates", null)).rows.find((r) => r.key === row.key)!;
      expect(after.cells).toEqual(edited);
      await L.saveLibraryChange({ table: "finRates", key: row.key, version: after.version, cells });
    } finally {
      const now = (await L.libraryView("finRates", null)).rows.find((r) => r.key === row.key)!;
      if (now.cells.join() !== cells.join()) await L.saveLibraryChange({ table: "finRates", key: row.key, version: now.version, cells });
    }
    // a gap (rows are their place) of a model the library does not list: warned, added last, then deleted
    const gaps = libTable("gaps")!;
    const gap = gaps.columns.map((c) => (c.field === "modelId" ? "ZZ-TEST-BOM" : c.field === "issue" ? "test" : ""));
    expect((await L.reviewLibraryChange({ table: "gaps", key: null, version: null, cells: gap })).warnings).toHaveLength(1);
    const before = await db.libGap.count();
    await L.saveLibraryChange({ table: "gaps", key: null, version: null, cells: gap });
    const made = await db.libGap.findFirstOrThrow({ where: { modelId: "ZZ-TEST-BOM" } });
    expect(made.ord).toBe((await db.libGap.aggregate({ _max: { ord: true } }))._max.ord);
    await L.saveLibraryChange({ table: "gaps", key: String(made.id), version: made.updatedAt.toISOString(), cells: null });
    expect(await db.libGap.count()).toBe(before);
    await expect(L.saveLibraryChange({ table: "gaps", key: null, version: null, cells: null })).rejects.toThrow("Pick the row to delete.");
    expect(await db.libGap.count()).toBe(before);
  });
});

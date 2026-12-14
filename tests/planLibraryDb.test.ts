import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLANNER_FILES, libTable } from "@/lib/domain/planLibrary";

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
    for (const spec of PLANNER_FILES) {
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

  it("saves a BoM's cut parts in one go, numbered, each row in Change history, and only while its parts read as reviewed (ADR 0075)", async () => {
    const spec = libTable("parts")!;
    const BOM = "ZZ-TEST-PARTS";
    const part = (name: string, group: string, thk: string) =>
      spec.columns.map((c) => ({ partName: name, planGroup: group, thkMm: thk, qtyPerAssy: "1", qtyPerUnit: "2" } as Record<string, string>)[c.field] ?? "");
    try {
      const add = { model: BOM, mode: "add" as const, rows: [part("Base", "TN", "3"), part("Lug", "TC", "10")] };
      const review = await L.reviewLibraryParts(add);
      expect(review.rows.map((r) => [r[0], r[1]])).toEqual([[`${BOM}-TN-001`, BOM], [`${BOM}-TC-001`, BOM]]);
      expect(review.warnings).toEqual([`${BOM} is not in Models (BOM): the planner plans no order of it until it is.`]);
      const audited = await db.auditLog.count({ where: { table: "LibCutPart" } });
      await L.saveLibraryParts(add, review.sig);
      expect((await db.libCutPart.findMany({ where: { modelId: BOM }, orderBy: { ord: "asc" } })).map((r) => r.partId)).toEqual([`${BOM}-TN-001`, `${BOM}-TC-001`]);
      expect(await db.auditLog.count({ where: { table: "LibCutPart" } })).toBe(audited + 2);
      // the list read before that save is stale now; adding again numbers after the group's highest
      await expect(L.saveLibraryParts(add, review.sig)).rejects.toThrow(/changed since/);
      expect((await L.reviewLibraryParts(add)).rows.map((r) => r[0])).toEqual([`${BOM}-TN-002`, `${BOM}-TC-002`]);
      // an id the BoM holds, or a bad cell: refused with the part named
      await expect(L.reviewLibraryParts({ ...add, rows: [[`${BOM}-TN-001`, ...part("Base", "TN", "3").slice(1)]] })).rejects.toThrow(/already a part of/);
      await expect(L.reviewLibraryParts({ ...add, rows: [part("Base", "XX", "3")] })).rejects.toThrow(/plan_group/);
      // replace: the old two go, the new one is in their place, numbered from 1
      const put = { model: BOM, mode: "replace" as const, rows: [part("Wall", "TN", "4")] };
      const r2 = await L.reviewLibraryParts(put);
      expect(r2.had).toBe(2);
      await L.saveLibraryParts(put, r2.sig);
      expect((await db.libCutPart.findMany({ where: { modelId: BOM } })).map((r) => [r.partId, r.partName])).toEqual([[`${BOM}-TN-001`, "Wall"]]);
    } finally {
      await db.libCutPart.deleteMany({ where: { modelId: BOM } });
    }
  });

  it("keeps the factory's settings with the same editor (ADR 0083): a paper names its department, a change moves the inputs' stamp", async () => {
    const DEPT = "ZZ Test dept";
    await db.trackMeta.upsert({ where: { id: 1 }, create: { id: 1, rd: null, shift: "", source: "file", rows: 0, engineVer: "t", importedAt: new Date("2026-01-01") }, update: {} });
    const stamp = async () => (await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime();
    try {
      // a department, its attendance area blank kept as "" (the column holds no null)
      const before = await stamp();
      await L.saveLibraryChange({ table: "depts", key: null, version: null, cells: [DEPT, ""] });
      const dept = await db.plantDept.findUniqueOrThrow({ where: { name: DEPT } });
      expect(dept.area).toBe("");
      expect(await stamp()).toBeGreaterThan(before); // the engine reads its inputs again
      await expect(L.reviewLibraryChange({ table: "depts", key: null, version: null, cells: [DEPT, "TR"] })).rejects.toThrow(/already in Departments/);
      // its expected paper: the department by name, the ticks yes / no
      await expect(L.reviewLibraryChange({ table: "deptPapers", key: null, version: null, cells: ["ZZ Nowhere", "TX", "yes", "no"] }))
        .rejects.toMatchObject({ fields: { Department: expect.stringMatching(/not in Departments/) } });
      await expect(L.reviewLibraryChange({ table: "deptPapers", key: null, version: null, cells: [DEPT, "TX", "maybe", "no"] }))
        .rejects.toMatchObject({ fields: { "Day paper": expect.any(String) } });
      const review = await L.reviewLibraryChange({ table: "deptPapers", key: null, version: null, cells: [DEPT, "TX", "yes", "no"] });
      expect(review.changes.map((c) => c.to)).toEqual([DEPT, "TX", "yes", "no"]);
      await L.saveLibraryChange({ table: "deptPapers", key: null, version: null, cells: [DEPT, "TX", "yes", "no"] });
      const view = await L.libraryView("deptPapers", null);
      const mine = view.rows.find((r) => r.cells[0] === DEPT)!;
      expect(mine.cells).toEqual([DEPT, "TX", "yes", "no"]);
      expect(view.file).toBeNull();
      await expect(L.reviewLibraryChange({ table: "deptPapers", key: null, version: null, cells: [DEPT, "TX", "no", "yes"] })).rejects.toThrow(/already in Expected papers/);
      await L.saveLibraryChange({ table: "deptPapers", key: mine.key, version: mine.version, cells: [DEPT, "TX", "yes", "yes"] });
      expect(await db.plantDeptPaper.count({ where: { deptId: dept.id, nightPaper: true } })).toBe(1);
      // none of them is a planner file
      expect(Object.keys(await L.libraryFiles())).not.toContain(null);
    } finally {
      await db.plantDept.deleteMany({ where: { name: DEPT } });
    }
  });
});

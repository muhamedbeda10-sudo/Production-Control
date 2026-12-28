import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { libTable } from "@/lib/domain/planLibrary";

// ADR 0043 (#418): the planning library's tables in PostgreSQL, changed through review then Confirm.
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

  it("adds a gap row last, changes it only after review, refuses a stale or bad one, and deletes it", async () => {
    const gaps = libTable("gaps")!;
    const num = gaps.columns.findIndex((c) => c.kind !== "text");
    const gap = gaps.columns.map((c) => (c.field === "modelId" ? "ZZ-TEST-BOM" : c.field === "issue" ? "test" : ""));
    const before = await db.libGap.count();
    try {
      await L.saveLibraryChange({ table: "gaps", key: null, version: null, cells: gap });
      const made = await db.libGap.findFirstOrThrow({ where: { modelId: "ZZ-TEST-BOM" } });
      expect(made.ord).toBe((await db.libGap.aggregate({ _max: { ord: true } }))._max.ord);
      const key = String(made.id), version = made.updatedAt.toISOString();
      const edited = gap.map((c, i) => (i === num ? "2" : c));
      const review = await L.reviewLibraryChange({ table: "gaps", key, version, cells: edited });
      expect(review.changes).toMatchObject([{ header: gaps.columns[num].header, from: "" }]);
      await expect(L.reviewLibraryChange({ table: "gaps", key, version, cells: gap })).rejects.toThrow("Nothing changed.");
      await expect(L.reviewLibraryChange({ table: "gaps", key, version, cells: gap.map((c, i) => (i === num ? "abc" : c)) }))
        .rejects.toMatchObject({ fields: { [gaps.columns[num].header]: expect.any(String) } });
      await L.saveLibraryChange({ table: "gaps", key, version, cells: edited });
      expect(await db.auditLog.findFirst({ where: { table: "LibGap", rowId: key }, orderBy: { id: "desc" } })).toMatchObject({ action: "update" });
      // the version read before the save is stale now
      await expect(L.saveLibraryChange({ table: "gaps", key, version, cells: gap })).rejects.toThrow(/Someone changed this row/);
      const now = await db.libGap.findUniqueOrThrow({ where: { id: made.id } });
      await L.saveLibraryChange({ table: "gaps", key, version: now.updatedAt.toISOString(), cells: null });
      expect(await db.libGap.count()).toBe(before);
      await expect(L.saveLibraryChange({ table: "gaps", key: null, version: null, cells: null })).rejects.toThrow("Pick the row to delete.");
    } finally {
      await db.libGap.deleteMany({ where: { modelId: "ZZ-TEST-BOM" } });
    }
  });

  it("a project's cutting programs (ADR 0150): in Change history, moves the inputs' stamp, a number once a project, no day until the list is whole", async () => {
    const FG = "ZZ-FG-PROGRAMS", cells = (no: string, name: string, from = "") => [FG, no, name, "", "2", "14", "Punch 1", from];
    await db.trackMeta.upsert({ where: { id: 1 }, create: { id: 1, rd: null, shift: "", source: "file", rows: 0, engineVer: "t", importedAt: new Date("2026-01-01") }, update: {} });
    const stamp = async () => (await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime();
    try {
      const before = await stamp();
      await L.saveLibraryChange({ table: "cutPrograms", key: null, version: null, cells: cells("1", "LEFT PILLAR-001") });
      expect(await stamp()).toBeGreaterThan(before);
      const made = await db.cutProgram.findFirstOrThrow({ where: { fg: FG } });
      expect(made).toMatchObject({ no: 1, minutes: 14, fromDay: "" });
      expect(await db.auditLog.findFirst({ where: { table: "CutProgram", rowId: String(made.id) } })).toMatchObject({ action: "insert" });
      await expect(L.reviewLibraryChange({ table: "cutPrograms", key: null, version: null, cells: cells("1", "RIGHT PILLAR-002") })).rejects.toThrow(/already in Cutting programs/);
      await expect(L.reviewLibraryChange({ table: "cutPrograms", key: null, version: null, cells: cells("2", "RIGHT PILLAR-002", "soon") })).rejects.toMatchObject({ fields: expect.any(Object) });
      await L.saveLibraryChange({ table: "cutPrograms", key: String(made.id), version: made.updatedAt.toISOString(), cells: cells("1", "LEFT PILLAR-001", "27-12-2026") });
      await expect(L.saveLibraryChange({ table: "cutPrograms", key: null, version: null, cells: cells("2", "left pillar 001") })).rejects.toMatchObject({ fields: { Program: expect.stringMatching(/already/) } });
      const { plantSettings } = await import("@/lib/server/plantSettings");
      expect((await plantSettings()).programs?.filter((p) => p.fg === FG)).toMatchObject([{ name: "LEFT PILLAR-001", fromDay: "2026-12-27" }]);
    } finally {
      await db.cutProgram.deleteMany({ where: { fg: FG } });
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
      expect(view.group).toBe("settings");
      await expect(L.reviewLibraryChange({ table: "deptPapers", key: null, version: null, cells: [DEPT, "TX", "no", "yes"] })).rejects.toThrow(/already in Expected papers/);
      await L.saveLibraryChange({ table: "deptPapers", key: mine.key, version: mine.version, cells: [DEPT, "TX", "yes", "yes"] });
      expect(await db.plantDeptPaper.count({ where: { deptId: dept.id, nightPaper: true } })).toBe(1);
    } finally {
      await db.plantDept.deleteMany({ where: { name: DEPT } });
    }
  });
  it("ADR 0114: the one machine list: a machine is added, changed, and with stops switched off, never deleted", async () => {
    const NAME = `Test press ${Date.now()}`;
    const cells = [NAME, "", "Cut", "Bending", "yes"];
    await L.saveLibraryChange({ table: "machines", key: null, version: null, cells });
    const m = await db.machine.findUniqueOrThrow({ where: { name: NAME } });
    expect(m).toMatchObject({ code: null, dept: "Cut", center: "Bending", active: true });
    try {
      await db.machineDowntime.create({ data: { date: new Date("2026-12-15T00:00:00Z"), machineId: m.id, hours: 1 } });
      const del = { table: "machines" as const, key: String(m.id), version: m.updatedAt.toISOString(), cells: null };
      await expect(L.reviewLibraryChange(del)).rejects.toThrow(/set Active to no/);
      const review = await L.reviewLibraryChange({ table: "machines", key: String(m.id), version: m.updatedAt.toISOString(), cells: [NAME, "", "Cut", "Bending", "no"] });
      expect(review.changes).toEqual([{ header: "Active", from: "yes", to: "no" }]);
    } finally {
      await db.machineDowntime.deleteMany({ where: { machineId: m.id } });
      await db.machine.deleteMany({ where: { id: m.id } });
    }
  });
});

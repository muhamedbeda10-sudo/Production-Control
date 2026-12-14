import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Cell } from "@/lib/tracking/engine";
import type { ImportLine } from "@/lib/domain/importPlan";
import { weeklyPlanRows, weeklyPlansOf } from "@/lib/tracking/weeklyRows";

// A weekly plan imported on Orders against a real PostgreSQL (ADR 0029, #253, ADR 0084): the engine's Weekly Plan rows
// of that week are the plan's one store; the week's rows in force are voided (kept, with why), the new ones go in after
// the last, other weeks untouched; a Change history row each and one for the plan; the inputs' stamp moves; the plan
// reads back from the rows.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("ADR 0029: saveWeeklyPlan on a real database", () => {
  let T: typeof import("@/lib/server/tracking");
  let db: typeof import("@/lib/db").prisma;
  const by = { id: null, name: "Test" };
  const w49: Cell[] = [49, "MO/1", "S1", "B1", 46361, "CF", 5, ""];
  const w50old: Cell[] = [50, "MO/1", "S1", "B1", 46368, "CF", 5, ""];
  const line = (qty: number): ImportLine => ({ bom: "B2", soi: "S2", mo: "MO/2", description: "1000 kVA", requiredQty: qty, remark: "2 CF BALANCE FROM WEEK-49", cells: [{ item: "TN", dayOffset: 1, qty }] });
  const w50 = (qty: number): Cell[][] => weeklyPlanRows([line(qty)], 50, 46368);
  const weekly = () => db.trackRow.findMany({ where: { tab: "weekly" }, orderBy: { rowNo: "asc" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    T = await import("@/lib/server/tracking");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("no tracking inputs yet: nothing is written", async () => {
    expect(await T.saveWeeklyPlan(50, w50(3), by, "w50.xlsx")).toBeNull();
    expect(await db.trackRow.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("replaces the week's rows (voided, kept), leaves the other weeks, moves the stamp, a history row each", async () => {
    const was = new Date(Date.now() + 60_000);
    await db.trackMeta.create({ data: { id: 1, rd: 46364, shift: "Shift: Day + Night", source: "file", rows: 2, engineVer: "test", importedAt: was } });
    await db.trackRow.createMany({ data: [{ tab: "weekly", rowNo: 0, cells: w49 }, { tab: "weekly", rowNo: 1, cells: w50old }] });

    expect(await T.saveWeeklyPlan(50, w50(3), by, "w50.xlsx")).toEqual({ replaced: 1, added: 2 });
    const rows = await weekly();
    expect(rows.map((r) => [r.rowNo, r.origin, r.voidedAt !== null, (r.cells as Cell[])[0]])).toEqual([
      [0, "sheet", false, 49], [1, "sheet", true, 50], [1_000_000, "app", false, 50], [1_000_001, "app", false, 50],
    ]);
    expect(rows[1].voidReason).toMatch(/^replaced by weekly plan 50 imported \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(rows[2]).toMatchObject({ recordedBy: "Test", fromFile: "w50.xlsx" });
    const meta = await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } });
    expect(meta.importedAt.getTime()).toBeGreaterThan(was.getTime());
    expect(meta.rows).toBe(4);
    const audit = await db.auditLog.findMany({ where: { table: "TrackRow" }, orderBy: { id: "asc" }, select: { table: true, rowId: true, action: true, subject: true, before: true, after: true, reason: true, line: true } });
    expect(audit.map((a) => [a.table, a.rowId, a.action, a.subject])).toEqual([
      ["TrackRow", String(rows[1].id), "update", "Weekly plan 50 MO/1"],
      ["TrackRow", String(rows[2].id), "insert", "Weekly plan 50 MO/2"],
      ["TrackRow", String(rows[3].id), "insert", "Weekly plan 50 MO/2"],
    ]);
    expect(audit[0].after).toEqual({ cells: w50old, voided: true });
    expect([audit[0].reason, audit[0].line]).toEqual([rows[1].voidReason, "TR"]);
    expect(audit[1].after).toEqual({ cells: w50(3)[0], file: "w50.xlsx" });
    // one row for the plan: the sheet's week before it was no plan of the app's, its rows are counted
    const planAudit = await db.auditLog.findMany({ where: { table: "Plan" }, select: { rowId: true, action: true, before: true, after: true, reason: true } });
    expect(planAudit).toEqual([{ rowId: "50", action: "update", before: { rows: 1 }, after: { startDate: "2026-12-12", orders: 4, ovenDays: 1 }, reason: "Imported from w50.xlsx" }]);

    // the week imported again: the first import's rows are voided in turn, W49 still untouched
    expect(await T.saveWeeklyPlan(50, w50(4), by, "w50 v2.xlsx")).toEqual({ replaced: 2, added: 2 });
    const live = (await weekly()).filter((r) => !r.voidedAt).map((r) => r.cells as Cell[]);
    expect(live).toEqual([w49, ...w50(4)]);
    // the plan reads back from its rows: its first oven day, its orders and oven days
    const [p] = weeklyPlansOf(live);
    expect(p.planNo).toBe(50);
    expect(p.startDate.toISOString()).toBe("2026-12-12T00:00:00.000Z");
    expect(p.orders.find((o) => o.item === "TN")).toMatchObject({ mo: "MO/2", description: "1000 kVA", requiredQty: 4, targetQty: 4, remark: "2 CF BALANCE FROM WEEK-49" });
    expect(p.schedules.map((s) => [s.item, s.ovenDate.toISOString().slice(0, 10), s.qty])).toEqual([["TN", "2026-12-13", 4]]);
  });
});

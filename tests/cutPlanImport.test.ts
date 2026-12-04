import { describe, it, expect, vi, beforeEach } from "vitest";

// Bringing a plan onto the machines (lib/server/cutPlan.ts importPlannerPlan):
// it replaces the older open plans that start by its last day (spec #124,
// decision 4) and counts the pieces they cut beyond their complete units on
// its own lines (decision 13); taking it off opens them again.

const h = vi.hoisted(() => {
  const tx = {
    cutPlan: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    cutPlanLine: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    partRecord: { count: vi.fn() },
    handoverEntry: { groupBy: vi.fn() },
    $queryRaw: vi.fn(),
  };
  return {
    tx,
    planner: vi.fn(),
    prisma: {
      machine: { findMany: vi.fn() },
      cutPlan: { findMany: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/plannerApi", () => ({
  planner: h.planner,
  plannerAccepted: vi.fn(),
  plannerActuals: (path: string) => h.planner(`/api/plan/actuals?path=${encodeURIComponent(path)}`).catch(() => null),
}));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: vi.fn(), lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(), getSettings: vi.fn() }));

import { importPlannerPlan, removeMachinePlan } from "@/lib/server/cutPlan";

const row = (day: string, part: string, units: number, qty: number) => ({
  Day: day, Machine: "Bodor 1", "Model (BOM)": "B-1", MO: "MO-1", Assy: "TC", Part: part, Units: units, "Qty (pcs)": qty,
});
const PLAN = { path: "90_Plans/new.xlsx", name: "New", days: ["08-Dec Tue"], bodor: [row("08-Dec Tue", "cover", 4, 4), row("09-Dec Wed", "arm", 4, 8)] };

/** What Planning answers: the new plan accepted, its plan, and an older plan's Actual cuts rows. */
const answers = (oldRows: object[] | null = null) =>
  h.planner.mockImplementation(async (url: string) => {
    if (url.includes("old.xlsx")) return oldRows ? { accepted: true, rows: oldRows } : { accepted: false, rows: [] };
    return url.startsWith("/api/plan/actuals") ? { accepted: true, plan_id: "R9", rows: [] } : PLAN;
  });
const OLD = { id: 2, name: "Old", plannerPath: "90_Plans/old.xlsx", firstDay: new Date("2026-12-01T00:00:00Z"), active: true };

beforeEach(() => {
  vi.clearAllMocks();
  answers();
  h.prisma.cutPlan.findMany.mockResolvedValue([]);
  h.tx.$queryRaw.mockResolvedValue([]);
  h.tx.handoverEntry.groupBy.mockResolvedValue([]);
  h.prisma.machine.findMany.mockResolvedValue([{ id: 5, planCode: "BOD1", active: true }]);
  h.tx.cutPlan.findUnique.mockResolvedValue(null);
  h.tx.cutPlan.create.mockResolvedValue({ id: 9 });
});

describe("importPlannerPlan", () => {
  const oldLines = (cover: number, arm: number) => [
    // the old plan: 6 TC planned, cover 1 a unit, arm 2 a unit
    { cutPlanId: 2, model: "B-1", mo: "MO-1", item: "TC", part: "cover", units: 6, qtyPcs: 6, cutPcs: cover, carriedPcs: 0 },
    { cutPlanId: 2, model: "B-1", mo: "MO-1", item: "TC", part: "arm", units: 6, qtyPcs: 12, cutPcs: arm, carriedPcs: 0 },
  ];

  it("replaces the older open plans (locked) and carries the pieces they cut beyond complete units", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([OLD]);
    h.tx.$queryRaw.mockResolvedValue([{ id: 2, name: "Old", carriedLogged: {} }]);
    h.tx.cutPlanLine.findMany.mockResolvedValue(oldLines(5, 6)); // 3 complete; 2 covers left over
    const r = await importPlannerPlan(PLAN.path, "Beda");
    expect(r).toMatchObject({ id: 9, lines: 2, replaced: ["Old"], carriedPcs: 2, aheadPcs: 0 });
    expect(h.prisma.cutPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { plannerPath: { not: PLAN.path }, firstDay: { lte: new Date("2026-12-09T00:00:00Z") }, OR: [{ active: true }, { replacedBy: { plannerPath: PLAN.path } }] },
    }));
    expect(h.tx.cutPlan.updateMany).toHaveBeenCalledWith({ where: { id: { in: [2] } }, data: expect.objectContaining({ active: false, replacedById: 9 }) });
    const made = h.tx.cutPlanLine.createMany.mock.calls[0][0].data;
    expect(made.map((l: { part: string; carriedPcs: number; machineId: number }) => [l.part, l.carriedPcs, l.machineId])).toEqual([["cover", 2, 5], ["arm", 0, 5]]);
  });

  it("units the old plan finished after Planning counted it carry over whole, with their Daily log", async () => {
    // Planning counted 1 unit when it built the new plan; the floor has 3 complete since, all 3 on the Daily log
    answers([{ model: "B-1", mo: "MO-1", assy: "TC", cut_units: 1 }]);
    h.prisma.cutPlan.findMany.mockResolvedValue([OLD]);
    h.tx.$queryRaw.mockResolvedValue([{ id: 2, name: "Old", carriedLogged: {} }]);
    h.tx.cutPlanLine.findMany.mockResolvedValue(oldLines(5, 6));
    h.tx.handoverEntry.groupBy.mockResolvedValue([{ cutPlanId: 2, mo: "MO-1", item: "TC", _sum: { qty: 3 } }]);
    const r = await importPlannerPlan(PLAN.path, null);
    // covers: 5 - 1 = 4 carried (the new plan asks 4); arms: 6 - 2 = 4 of 8
    expect(r).toMatchObject({ carriedPcs: 8, aheadPcs: 0 });
    expect(h.tx.cutPlan.create).toHaveBeenCalledWith({ data: expect.objectContaining({ plannerPlanId: "R9", carriedLogged: { "MO-1|TC": 2 } }) });
  });

  it("a plan older than one on the machines for its days is refused", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([{ ...OLD, name: "W50", firstDay: new Date("2026-12-09T00:00:00Z") }]);
    await expect(importPlannerPlan(PLAN.path, null)).rejects.toThrow(/W50 is on the machines for these days and is newer/);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("with no older plan open, replaces nothing", async () => {
    const r = await importPlannerPlan(PLAN.path, null);
    expect(r).toMatchObject({ replaced: [], carriedPcs: 0, aheadPcs: 0 });
    expect(h.tx.cutPlan.updateMany).not.toHaveBeenCalled();
    expect(h.tx.cutPlanLine.findMany).not.toHaveBeenCalled();
  });

  it("a plan not accepted in Planning does not come in", async () => {
    h.planner.mockResolvedValue({ accepted: false });
    await expect(importPlannerPlan(PLAN.path, null)).rejects.toThrow(/accept it there first/);
  });
});

describe("removeMachinePlan", () => {
  it("opens the plans it replaced again", async () => {
    h.tx.partRecord.count.mockResolvedValue(0);
    h.tx.cutPlan.findMany.mockResolvedValue([{ name: "Old" }]);
    expect(await removeMachinePlan(9)).toEqual(["Old"]);
    expect(h.tx.cutPlan.updateMany).toHaveBeenCalledWith({ where: { replacedById: 9 }, data: { active: true, replacedById: null, replacedAt: null } });
    expect(h.tx.cutPlan.deleteMany).toHaveBeenCalledWith({ where: { id: 9 } });
  });

  it("stays while cuts are recorded on it", async () => {
    h.tx.partRecord.count.mockResolvedValue(3);
    await expect(removeMachinePlan(9)).rejects.toThrow(/3 cut\(s\) are recorded/);
    expect(h.tx.cutPlan.deleteMany).not.toHaveBeenCalled();
  });
});

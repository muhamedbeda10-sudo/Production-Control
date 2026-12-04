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
  };
  return {
    tx,
    planner: vi.fn(),
    prisma: {
      machine: { findMany: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/plannerApi", () => ({ planner: h.planner, plannerAccepted: vi.fn() }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: vi.fn(), lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(), getSettings: vi.fn() }));

import { importPlannerPlan, removeMachinePlan } from "@/lib/server/cutPlan";

const row = (day: string, part: string, units: number, qty: number) => ({
  Day: day, Machine: "Bodor 1", "Model (BOM)": "B-1", MO: "MO-1", Assy: "TC", Part: part, Units: units, "Qty (pcs)": qty,
});
const PLAN = { path: "90_Plans/new.xlsx", name: "New", days: ["08-Dec Tue"], bodor: [row("08-Dec Tue", "cover", 4, 4), row("09-Dec Wed", "arm", 4, 8)] };

beforeEach(() => {
  vi.clearAllMocks();
  h.planner.mockImplementation(async (url: string) => (url.startsWith("/api/plan/actuals") ? { accepted: true } : PLAN));
  h.prisma.machine.findMany.mockResolvedValue([{ id: 5, planCode: "BOD1", active: true }]);
  h.tx.cutPlan.findUnique.mockResolvedValue(null);
  h.tx.cutPlan.create.mockResolvedValue({ id: 9 });
});

describe("importPlannerPlan", () => {
  it("replaces the older open plans and carries the pieces they cut beyond complete units", async () => {
    h.tx.cutPlan.findMany.mockResolvedValue([{ id: 2, name: "Old" }]);
    // the old plan: 6 TC planned, cover 1 a unit (5 cut), arm 2 a unit (6 cut) → 3 complete; 2 covers left over
    h.tx.cutPlanLine.findMany.mockResolvedValue([
      { model: "B-1", mo: "MO-1", item: "TC", part: "cover", units: 6, qtyPcs: 6, cutPcs: 5, carriedPcs: 0 },
      { model: "B-1", mo: "MO-1", item: "TC", part: "arm", units: 6, qtyPcs: 12, cutPcs: 6, carriedPcs: 0 },
    ]);
    const r = await importPlannerPlan(PLAN.path, "Beda");
    expect(r).toMatchObject({ id: 9, lines: 2, replaced: ["Old"], carriedPcs: 2, aheadPcs: 0 });
    expect(h.tx.cutPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { not: 9 }, firstDay: { lte: new Date("2026-12-09T00:00:00Z") }, OR: [{ active: true }, { replacedById: 9 }] },
    }));
    expect(h.tx.cutPlan.updateMany).toHaveBeenCalledWith({ where: { id: { in: [2] } }, data: expect.objectContaining({ active: false, replacedById: 9 }) });
    const made = h.tx.cutPlanLine.createMany.mock.calls[0][0].data;
    expect(made.map((l: { part: string; carriedPcs: number; machineId: number }) => [l.part, l.carriedPcs, l.machineId])).toEqual([["cover", 2, 5], ["arm", 0, 5]]);
  });

  it("with no older plan open, replaces nothing", async () => {
    h.tx.cutPlan.findMany.mockResolvedValue([]);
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

import { describe, it, expect, vi, beforeEach } from "vitest";
import { serialOf } from "@/lib/domain/dates";

// Bringing a plan onto the machines (lib/server/cutPlan.ts importPlannerPlan):
// it replaces the older open plans that start by its last day (spec #124,
// decision 4) and counts the pieces they cut beyond their complete units on
// its own lines (decision 13) — what they cut is what the cutting papers cut
// in their window (owner 10-12); taking it off opens them again.

const h = vi.hoisted(() => {
  const tx = {
    cutPlan: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    cutPlanLine: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    partRecord: { count: vi.fn() },
    auditLog: { createMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  return {
    tx,
    planner: vi.fn(),
    report: vi.fn(),
    prisma: {
      machine: { findMany: vi.fn() },
      cutPlan: { findMany: vi.fn(), findUnique: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma, auditActorNow: async () => null, auditReasonNow: () => null, withAuditReason: (_r: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/server/plannerApi", () => ({
  planner: h.planner,
  plannerAccepted: vi.fn(),
  plannerActuals: (path: string) => h.planner(`/api/plan/actuals?path=${encodeURIComponent(path)}`).catch(() => null),
}));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/tracking", () => ({ reportFor: h.report, engineTracker: async () => ({ tr: [], lv: [] }) }));

import { importPlannerPlan, removeMachinePlan } from "@/lib/server/cutPlan";
import { getRecordingSlot } from "@/lib/server/recordingSlot";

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
const OLD_LOCKED = { id: 2, name: "Old", firstDay: OLD.firstDay, importedAt: new Date("2026-12-01T06:00:00Z") };

/** The cutting papers: covers (part 1) and arms (part 2) of B-1's top cover for MO-1, on a day. */
const papers = (cover: number, arm: number, day = "2026-12-03") => {
  const row = (qty: number, part: string) => [serialOf(day), "Day", "Cutting", "Bodor 1 (B4-09)", "FG-B-1", "Top Cover", qty, "", part, "MO-1", "B-1"];
  h.report.mockResolvedValue({
    inp: { log: [row(cover, "1"), row(arm, "2")], pmap: [["TX", "B-1", "Top Cover", 1, "Cover", 1, "cover"], ["TX", "B-1", "Top Cover", 2, "Arm", 2, "arm"]] },
    out: { result: { logChecks: [{ check: "✓", line: "TX", placed: "MO-1 · unit not complete yet", placements: [{ mo: "MO-1", mos: ["MO-1"], units: null }], byUnits: false }, { check: "✓", line: "TX", placed: "MO-1 · unit not complete yet", placements: [{ mo: "MO-1", mos: ["MO-1"], units: null }], byUnits: false }] } },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  answers();
  h.prisma.cutPlan.findMany.mockResolvedValue([]);
  h.tx.$queryRaw.mockResolvedValue([]);
  papers(0, 0);
  h.prisma.machine.findMany.mockResolvedValue([{ id: 5, code: "B4-09", name: "Bodor 6K watt", planCode: "BOD1", active: true }]);
  h.tx.cutPlan.findUnique.mockResolvedValue(null);
  h.tx.cutPlan.create.mockResolvedValue({ id: 9 });
});

describe("importPlannerPlan", () => {
  // the old plan: 6 TC planned, cover 1 a unit, arm 2 a unit
  const D = new Date("2026-12-02T00:00:00Z");
  const OLD_LINES = [
    { id: 21, cutPlanId: 2, day: D, planMachine: "BOD1", model: "B-1", mo: "MO-1", item: "TC", part: "cover", units: 6, qtyPcs: 6, carriedPcs: 0 },
    { id: 22, cutPlanId: 2, day: D, planMachine: "BOD1", model: "B-1", mo: "MO-1", item: "TC", part: "arm", units: 6, qtyPcs: 12, carriedPcs: 0 },
  ];

  it("replaces the older open plans (locked) and carries the pieces they cut beyond complete units", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([OLD]);
    h.tx.$queryRaw.mockResolvedValue([OLD_LOCKED]);
    h.tx.cutPlanLine.findMany.mockResolvedValue(OLD_LINES);
    papers(5, 6); // 3 complete; 2 covers left over
    const r = await importPlannerPlan(PLAN.path, "Beda");
    expect(r).toMatchObject({ id: 9, lines: 2, replaced: ["Old"], carriedPcs: 2, aheadPcs: 0 });
    expect(h.prisma.cutPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { plannerPath: { not: PLAN.path }, firstDay: { lte: new Date("2026-12-09T00:00:00Z") }, OR: [{ active: true }, { replacedBy: { plannerPath: PLAN.path } }] },
    }));
    expect(h.tx.cutPlan.updateMany).toHaveBeenCalledWith({ where: { id: { in: [2] } }, data: expect.objectContaining({ active: false, replacedById: 9 }) });
    const made = h.tx.cutPlanLine.createMany.mock.calls[0][0].data;
    expect(made.map((l: { part: string; carriedPcs: number; machineId: number }) => [l.part, l.carriedPcs, l.machineId])).toEqual([["cover", 2, 5], ["arm", 0, 5]]);
    // the lines brought in, in the audit log (#289)
    expect(h.tx.auditLog.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ table: "CutPlanLine", rowId: "9", after: { lines: 2 }, line: "TR", reason: "Brought in from Planning" })] });
  });

  it("units the old plan finished after Planning counted it carry over whole", async () => {
    // Planning counted 1 unit when it built the new plan; the papers have 3 complete since
    answers([{ model: "B-1", mo: "MO-1", assy: "TC", cut_units: 1 }]);
    h.prisma.cutPlan.findMany.mockResolvedValue([OLD]);
    h.tx.$queryRaw.mockResolvedValue([OLD_LOCKED]);
    h.tx.cutPlanLine.findMany.mockResolvedValue(OLD_LINES);
    papers(5, 6);
    const r = await importPlannerPlan(PLAN.path, null);
    // covers: 5 - 1 = 4 carried (the new plan asks 4); arms: 6 - 2 = 4 of 8
    expect(r).toMatchObject({ carriedPcs: 8, aheadPcs: 0 });
    expect(h.tx.cutPlan.create).toHaveBeenCalledWith({ data: expect.objectContaining({ plannerPlanId: "R9" }) });
  });

  it("papers cut on or after the new plan's first day are not the old plan's", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([OLD]);
    h.tx.$queryRaw.mockResolvedValue([OLD_LOCKED]);
    h.tx.cutPlanLine.findMany.mockResolvedValue(OLD_LINES);
    papers(5, 6, "2026-12-08");
    expect(await importPlannerPlan(PLAN.path, null)).toMatchObject({ carriedPcs: 0 });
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

  it("ADR 0072: a re-plan comes in only after the day the plan it re-planned keeps", async () => {
    h.planner.mockImplementation(async (url: string) =>
      (url.startsWith("/api/plan/actuals") ? { accepted: true, plan_id: "R9", rows: [], replan: { of: "R8", kept_until: "2026-12-07" } } : PLAN));
    const today = (dayISO: string) => vi.mocked(getRecordingSlot).mockResolvedValue({ dayISO, date: new Date(`${dayISO}T00:00:00Z`) } as Awaited<ReturnType<typeof getRecordingSlot>>);
    today("2026-12-07");      // the kept day is being cut: that plan stays on the machines
    await expect(importPlannerPlan(PLAN.path, null)).rejects.toThrow(/re-plan: plan R8 keeps its days up to 2026-12-07 .* Bring this one in from the day after/);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    today("2026-12-08");      // its first day
    expect(await importPlannerPlan(PLAN.path, null)).toMatchObject({ id: 9, lines: 2 });
  });
});

describe("removeMachinePlan", () => {
  const plan = (firstDay: string) => ({
    firstDay: new Date(`${firstDay}T00:00:00Z`), importedAt: new Date(`${firstDay}T06:00:00Z`), replacedBy: null,
    lines: [{ id: 31, day: new Date("2026-12-03T00:00:00Z"), planMachine: "BOD1", model: "B-1", mo: "MO-1", item: "TC", part: "cover", units: 4, qtyPcs: 4, carriedPcs: 0 }],
  });
  beforeEach(() => papers(2, 0));

  it("opens the plans it replaced again", async () => {
    h.prisma.cutPlan.findUnique.mockResolvedValue(plan("2026-12-05")); // the papers are from before its window
    h.tx.partRecord.count.mockResolvedValue(0);
    h.tx.cutPlan.findMany.mockResolvedValue([{ name: "Old" }]);
    expect(await removeMachinePlan(9)).toEqual(["Old"]);
    expect(h.tx.cutPlan.updateMany).toHaveBeenCalledWith({ where: { replacedById: 9 }, data: { active: true, replacedById: null, replacedAt: null } });
    expect(h.tx.cutPlan.deleteMany).toHaveBeenCalledWith({ where: { id: 9 } });
  });

  it("stays once the papers cut on its lines", async () => {
    h.prisma.cutPlan.findUnique.mockResolvedValue(plan("2026-12-01"));
    await expect(removeMachinePlan(9)).rejects.toThrow(/cutting papers cut 2 piece\(s\) on its lines/);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("stays while cuts recorded before the papers are on it", async () => {
    h.prisma.cutPlan.findUnique.mockResolvedValue(plan("2026-12-05"));
    h.tx.partRecord.count.mockResolvedValue(3);
    await expect(removeMachinePlan(9)).rejects.toThrow(/3 cut\(s\) are recorded/);
    expect(h.tx.cutPlan.deleteMany).not.toHaveBeenCalled();
  });
});

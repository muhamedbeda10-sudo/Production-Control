import { describe, it, expect, vi, beforeEach } from "vitest";
import { serialOf } from "@/lib/domain/dates";

// What plans' own lines make complete (lib/server/cutPlan.ts planUnitsDone):
// the planner's actual cuts for each plan, asked by its plan ids in one call —
// the cutting papers in that plan's window on its own lines (audit H4), an MO
// not on the Plan Tracker included (audit H3).

const day = serialOf("2026-12-03")!;
const paper = (item: string, qty: number, parts: string, mo: string, bom: string) => [day, "Day", "Cutting", "Bodor 1 (B4-09)", `FG-${bom}`, item, qty, "", parts, mo, bom];
const h = vi.hoisted(() => ({ prisma: { cutPlan: { findMany: vi.fn() }, machine: { findMany: vi.fn() } }, report: vi.fn(), tracker: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/tracking", () => ({ reportFor: h.report, engineTracker: h.tracker }));

import { planUnitsDone } from "@/lib/server/cutPlan";

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.machine.findMany.mockResolvedValue([{ code: "B4-09", name: "Bodor 6K watt", planCode: "BOD1" }]);
  h.tracker.mockResolvedValue({ tr: [], lv: [] });
  h.report.mockResolvedValue({
    inp: {
      log: [paper("Top Cover", 3, "1", "MO-9", "B"), paper("Top Cover", 8, "2", "MO-9", "B"), paper("Cable Box", 1, "", "", "B")],
      pmap: [["TX", "B", "Top Cover", 1, "Cover", 1, "Cover"], ["TX", "B", "Top Cover", 2, "Arm", 2, "Arm"]],
    },
    out: { result: { logChecks: [{ check: "✓", line: "TX", placed: "MO-9 · unit not complete yet", placements: [{ mo: "MO-9", mos: ["MO-9"], units: null }], byUnits: false }, { check: "✓", line: "TX", placed: "MO-9 ×3 units", placements: [{ mo: "MO-9", mos: ["MO-9"], units: 3 }], byUnits: true }, { check: "✓", line: "TX", placed: "pieces only · not on the plan", placements: [], byUnits: false }] } },
  });
});

const line = (id: number, mo: string, item: string, part: string, units: number, qtyPcs: number, carriedPcs = 0) =>
  ({ id, day: new Date("2026-12-03T00:00:00Z"), planMachine: "BOD1", model: "B", mo, item, part, units, qtyPcs, carriedPcs });

describe("planUnitsDone", () => {
  it("counts each plan's complete units from the papers on its own lines; a plan not on the machines made nothing", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([
      {
        id: 1, replacedById: null, plannerPlanId: "R1", firstDay: new Date("2026-12-01T00:00:00Z"), importedAt: new Date("2026-12-01T08:00:00Z"), replacedBy: null,
        lines: [line(1, "MO-9", "TC", "cover", 4, 4), line(2, "MO-9", "TC", "arm", 4, 8), line(3, "", "CB", "box", 2, 2, 1)],
      },
    ]);
    const { plans: r } = await planUnitsDone(["R1", "R2"]);
    expect(h.prisma.cutPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { plannerPlanId: { in: ["R1", "R2"] } } }));
    expect(r).toEqual({
      R1: {
        onMachines: true,
        units: [
          { order: "MO-9", model: "B", mo: "MO-9", assy: "TC", planned: 4, complete: 3 },
          { order: "BOM:B", model: "B", mo: "", assy: "CB", planned: 2, complete: 2 },
        ],
      },
      R2: { onMachines: false, units: [] },
    });
  });

  it("papers before the plan's window do not count; no inputs, nothing cut", async () => {
    const plan = { id: 1, replacedById: null, plannerPlanId: "R1", firstDay: new Date("2026-12-05T00:00:00Z"), importedAt: new Date("2026-12-05T08:00:00Z"), replacedBy: null, lines: [line(1, "MO-9", "TC", "cover", 4, 4)] };
    h.prisma.cutPlan.findMany.mockResolvedValue([plan]);
    expect((await planUnitsDone(["R1"])).plans.R1.units[0].complete).toBe(0);
    h.report.mockResolvedValue(null);
    h.prisma.cutPlan.findMany.mockResolvedValue([{ ...plan, firstDay: new Date("2026-12-01T00:00:00Z"), importedAt: new Date("2026-12-01T00:00:00Z") }]);
    expect((await planUnitsDone(["R1"])).plans.R1.units[0].complete).toBe(0);
  });

  it("orders: every paper for the MO since the earliest plan's window, no end, once (ADR 0032)", async () => {
    // R1 (from 1 Dec) was replaced by R2 on 2 Dec: R1's own window ends 1 Dec, so the 3 Dec papers count for no plan
    // alone; across the plans they count on R1's lines, and the 4 pieces R2 carried from R1 are not counted again
    h.prisma.cutPlan.findMany.mockResolvedValue([
      {
        id: 1, replacedById: 2, plannerPlanId: "R1", firstDay: new Date("2026-12-01T00:00:00Z"), importedAt: new Date("2026-12-01T08:00:00Z"),
        replacedBy: { firstDay: new Date("2026-12-02T00:00:00Z"), importedAt: new Date("2026-12-02T08:00:00Z") },
        lines: [line(1, "MO-9", "TC", "cover", 4, 4), line(2, "MO-9", "TC", "arm", 4, 8)],
      },
      {
        id: 2, replacedById: null, plannerPlanId: "R2", firstDay: new Date("2026-12-02T00:00:00Z"), importedAt: new Date("2026-12-02T08:00:00Z"), replacedBy: null,
        lines: [line(3, "MO-9", "TC", "cover", 4, 4, 4)],
      },
    ]);
    const r = await planUnitsDone(["R1", "R2"]);
    expect(r.plans.R1.units[0].complete).toBe(0);
    expect(r.orders).toEqual([{ order: "MO-9", assy: "TC", complete: 3 }]);
  });

  it("pieces: each part's pieces cut beyond the item's complete units; a fin line counts in the units and sends none (ADR 0071)", async () => {
    const plan = (lines: object[]) =>
      ({ id: 1, replacedById: null, plannerPlanId: "R1", firstDay: new Date("2026-12-01T00:00:00Z"), importedAt: new Date("2026-12-01T08:00:00Z"), replacedBy: null, lines });
    // 3 covers and 8 arms (2 a unit) make 3 units: 2 arms are cut for the 4th
    h.prisma.cutPlan.findMany.mockResolvedValue([plan([line(1, "MO-9", "TC", "cover", 4, 4), line(2, "MO-9", "TC", "arm", 4, 8)])]);
    expect((await planUnitsDone(["R1"])).pieces).toEqual([{ order: "MO-9", assy: "TC", part: "arm", pieces: 2 }]);
    // its fins not made yet: no unit is complete, so every piece cut is beyond them
    h.prisma.cutPlan.findMany.mockResolvedValue([plan([line(1, "MO-9", "TC", "cover", 4, 4), line(2, "MO-9", "TC", "arm", 4, 8), { ...line(3, "MO-9", "TC", "fin", 4, 4), kind: "fin" }])]);
    const r = await planUnitsDone(["R1"]);
    expect(r.orders).toEqual([{ order: "MO-9", assy: "TC", complete: 0 }]);
    expect(r.pieces).toEqual([{ order: "MO-9", assy: "TC", part: "cover", pieces: 3 }, { order: "MO-9", assy: "TC", part: "arm", pieces: 8 }]);
    h.prisma.cutPlan.findMany.mockResolvedValue([]);
    expect((await planUnitsDone(["R9"])).pieces).toEqual([]);
  });

  it("orders: a line takes no paper before its own plan began, and a paper for an MO on none of the plans stays out", async () => {
    const plan = (id: number, firstDay: string, lines: ReturnType<typeof line>[]) =>
      ({ id, replacedById: null, plannerPlanId: `R${id}`, firstDay: new Date(`${firstDay}T00:00:00Z`), importedAt: new Date(`${firstDay}T08:00:00Z`), replacedBy: null, lines });
    // R2 began 4 Dec: the 3 Dec papers for MO-9 are not its own, though R1 (MO-7 only) began before them
    h.prisma.cutPlan.findMany.mockResolvedValue([
      plan(1, "2026-12-01", [line(1, "MO-7", "TC", "cover", 4, 4), line(2, "MO-7", "TC", "arm", 4, 8)]),
      plan(2, "2026-12-04", [line(3, "MO-9", "TC", "cover", 4, 4), line(4, "MO-9", "TC", "arm", 4, 8)]),
    ]);
    const r = await planUnitsDone(["R1", "R2"]);
    expect(r.plans.R1.units[0].complete).toBe(3); // a plan alone still takes a paper of another MO of its model (audit H3)
    expect(r.orders).toEqual([{ order: "MO-7", assy: "TC", complete: 0 }, { order: "MO-9", assy: "TC", complete: 0 }]);
  });

  it("a planner plan brought onto the machines twice (its preview, then its nesting) counts every import in its own window", async () => {
    const at = (d: string) => new Date(`${d}T00:00:00Z`);
    const nested = { id: 2, replacedById: null, plannerPlanId: "R1", firstDay: at("2026-12-02"), importedAt: new Date("2026-12-02T10:00:00Z"), replacedBy: null, lines: [line(3, "MO-9", "TC", "cover", 4, 4), line(4, "MO-9", "TC", "arm", 4, 8)] };
    h.prisma.cutPlan.findMany.mockResolvedValue([nested]);
    const alone = (await planUnitsDone(["R1"])).plans.R1.units[0];
    // the preview's window ends where its nesting begins (2 Dec): the 3 Dec papers are the nesting's, counted once
    const preview = { id: 1, replacedById: 2, plannerPlanId: "R1", firstDay: at("2026-12-01"), importedAt: new Date("2026-12-01T08:00:00Z"), replacedBy: { firstDay: nested.firstDay, importedAt: nested.importedAt }, lines: [line(1, "MO-9", "TC", "cover", 4, 4), line(2, "MO-9", "TC", "arm", 4, 8)] };
    h.prisma.cutPlan.findMany.mockResolvedValue([nested, preview]);
    const both = await planUnitsDone(["R1"]);
    expect(alone.complete).toBeGreaterThan(0);
    expect(both.plans.R1).toEqual({ onMachines: true, units: [expect.objectContaining({ mo: "MO-9", complete: alone.complete })] });
    expect(both.orders).toEqual([{ order: "MO-9", assy: "TC", complete: alone.complete }]);
  });
});

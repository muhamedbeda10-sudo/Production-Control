import { describe, it, expect, vi, beforeEach } from "vitest";

// What plans' own lines make complete (lib/server/cutPlan.ts planUnitsDone):
// the planner's actual cuts for each plan, asked by its plan ids in one call —
// only that plan's records (audit H4), an MO missing from the Orders Registry
// included (audit H3).

const h = vi.hoisted(() => ({ prisma: { cutPlan: { findMany: vi.fn() } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: vi.fn(), lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(), getSettings: vi.fn() }));

import { planUnitsDone } from "@/lib/server/cutPlan";

beforeEach(() => vi.clearAllMocks());

describe("planUnitsDone", () => {
  it("counts each plan's complete units from its own lines; a plan not on the machines made nothing", async () => {
    h.prisma.cutPlan.findMany.mockResolvedValue([
      {
        plannerPlanId: "R1",
        lines: [
          { model: "B", mo: "MO-9", item: "TC", part: "cover", units: 4, qtyPcs: 4, cutPcs: 3, carriedPcs: 0 },
          { model: "B", mo: "MO-9", item: "TC", part: "arm", units: 4, qtyPcs: 8, cutPcs: 8, carriedPcs: 0 },
          { model: "B", mo: "", item: "CB", part: "box", units: 2, qtyPcs: 2, cutPcs: 1, carriedPcs: 1 },
        ],
      },
    ]);
    const r = await planUnitsDone(["R1", "R2"]);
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
});

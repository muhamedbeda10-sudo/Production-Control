import { describe, it, expect, vi, beforeEach } from "vitest";

// What a plan's own lines make complete (lib/server/cutPlan.ts planUnitsDone):
// the planner's actual cuts for that plan — only this plan's records (audit
// H4), an MO missing from the Orders Registry included (audit H3).

const h = vi.hoisted(() => ({ prisma: { cutPlan: { findUnique: vi.fn() }, cutPlanLine: { findMany: vi.fn() } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: vi.fn(), lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(), getSettings: vi.fn() }));

import { planUnitsDone } from "@/lib/server/cutPlan";

beforeEach(() => vi.clearAllMocks());

describe("planUnitsDone", () => {
  it("a plan not on the machines made nothing", async () => {
    h.prisma.cutPlan.findUnique.mockResolvedValue(null);
    expect(await planUnitsDone("90_Plans/a.xlsx")).toEqual({ onMachines: false, units: [] });
  });

  it("counts the complete units of its own lines only", async () => {
    h.prisma.cutPlan.findUnique.mockResolvedValue({ id: 3 });
    h.prisma.cutPlanLine.findMany.mockResolvedValue([
      { model: "B", mo: "MO-9", item: "TC", part: "cover", units: 4, qtyPcs: 4, cutPcs: 3 },
      { model: "B", mo: "MO-9", item: "TC", part: "arm", units: 4, qtyPcs: 8, cutPcs: 8 },
    ]);
    const r = await planUnitsDone("90_Plans/a.xlsx");
    expect(h.prisma.cutPlanLine.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { cutPlanId: 3 } }));
    expect(r).toEqual({ onMachines: true, units: [{ model: "B", mo: "MO-9", item: "TC", planned: 4, complete: 3 }] });
  });
});

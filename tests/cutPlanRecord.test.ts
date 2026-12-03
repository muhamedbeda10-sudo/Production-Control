import { describe, it, expect, vi, beforeEach } from "vitest";

// Recording on the Machine plan (lib/server/cutPlan.ts recordPlanCut): the
// line's pieces move, the record is kept, and the order's item's complete
// units — less what the Daily log already holds since the plan's window —
// go to the Daily log under Fabrication, once.

const h = vi.hoisted(() => {
  const tx = {
    cutPlanLine: { updateMany: vi.fn(), findMany: vi.fn() },
    cutPlanRecord: { create: vi.fn() },
    handoverEntry: { aggregate: vi.fn(), create: vi.fn() },
    $executeRaw: vi.fn(),
  };
  return {
    tx,
    prisma: {
      cutPlanLine: { findUnique: vi.fn() },
      masterOrder: { findUnique: vi.fn() },
      plan: { upsert: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
    chain: vi.fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: h.chain, lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: async () => ({ dayISO: "2026-12-03", shift: null, date: new Date("2026-12-03T00:00:00Z") }) }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: async () => [{ planNo: 49, startDate: new Date("2026-12-01T00:00:00Z") }], getSettings: async () => ({ leadCut: 4 }) }));

import { recordPlanCut } from "@/lib/server/cutPlan";

const PLAN = { id: 1, name: "Plan A", active: true, firstDay: new Date("2026-12-03T00:00:00Z"), importedAt: new Date("2026-12-02T10:00:00Z") };
const LINE = { id: 11, cutPlanId: 1, mo: "MO-1", item: "TC", model: "B-1", part: "051 Top cover", units: 4, qtyPcs: 4, cutPcs: 0, machineId: 5, cutPlan: PLAN };
// the item's two parts: top cover (1 a unit) and arm (2 a unit), 4 units planned
const sibs = (cover: number, arm: number) => [
  { model: "B-1", mo: "MO-1", item: "TC", part: "051 Top cover", units: 4, qtyPcs: 4, cutPcs: cover, cutPlan: PLAN },
  { model: "B-1", mo: "MO-1", item: "TC", part: "027 Arm", units: 4, qtyPcs: 8, cutPcs: arm, cutPlan: PLAN },
];

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.cutPlanLine.findUnique.mockResolvedValue(LINE);
  h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: null });
  h.tx.cutPlanLine.updateMany.mockResolvedValue({ count: 1 });
  h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 0 } });
  h.chain.mockResolvedValue(null);
});

describe("recordPlanCut", () => {
  it("keeps the record on its machine and day; no Daily log while a part of the item is short", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 0));
    const r = await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: "Op" });
    expect(r).toEqual({ cutPcs: 4, logged: 0 });
    expect(h.tx.cutPlanLine.updateMany).toHaveBeenCalledWith({ where: { id: 11, cutPcs: 0 }, data: { cutPcs: 4 } });
    expect(h.tx.cutPlanRecord.create).toHaveBeenCalledWith({ data: expect.objectContaining({ lineId: 11, qtyPcs: 4, machineId: 5, createdBy: "Op" }) });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("writes the complete units, less what the Daily log holds since the plan's window, under Fabrication", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 6)); // arms for 3 units
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } }); // one recorded by hand already
    const r = await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: "Op" });
    expect(r.logged).toBe(2);
    // counted from the day it came in (before its first day)
    expect(h.tx.handoverEntry.aggregate).toHaveBeenCalledWith({ where: { dept: "Cut", mo: "MO-1", item: "TC", date: { gte: new Date("2026-12-02T00:00:00Z") } }, _sum: { qty: true } });
    expect(h.tx.handoverEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ dept: "Cut", bom: "B-1", mo: "MO-1", item: "TC", qty: 2, planNo: 49, machineId: 5, source: "cutplan" }) });
  });

  it("refuses more than the line asks, below nothing, a stale figure and a closed plan", async () => {
    await expect(recordPlanCut({ lineId: 11, qty: 5, base: 0, by: null })).rejects.toThrow(/at most 4 more/);
    await expect(recordPlanCut({ lineId: 11, qty: -1, base: 0, by: null })).rejects.toThrow(/below 0/);
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 2, by: null })).rejects.toThrow(/meanwhile/);
    await expect(recordPlanCut({ lineId: 11, qty: 0, base: 0, by: null })).rejects.toThrow(/whole number/);
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, cutPlan: { ...PLAN, active: false } });
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null })).rejects.toThrow(/closed/);
    expect(h.tx.cutPlanRecord.create).not.toHaveBeenCalled();
  });

  it("keeps the pieces but writes no Daily log for an order on hold, an LV order, or one the chain refuses", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 8));
    h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: new Date() });
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null })).logNote).toMatch(/on hold/);
    h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "LV", holdAt: null });
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null })).logNote).toMatch(/LV order/);
    h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: null });
    h.chain.mockResolvedValue("cut would pass the order");
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null })).logNote).toMatch(/Not written to the Daily log: cut would pass/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.tx.cutPlanRecord.create).toHaveBeenCalledTimes(3);
  });

  it("someone else's record between the read and the write is refused", async () => {
    h.tx.cutPlanLine.updateMany.mockResolvedValue({ count: 0 });
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null })).rejects.toThrow(/meanwhile/);
    expect(h.tx.cutPlanRecord.create).not.toHaveBeenCalled();
  });
});

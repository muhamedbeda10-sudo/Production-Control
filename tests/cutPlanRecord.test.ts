import { describe, it, expect, vi, beforeEach } from "vitest";

// Recording on the Machine plan (lib/server/cutPlan.ts recordPlanCut): the
// line's pieces move, the record is kept, and the order's item's complete
// units — less what the Daily log already holds since the plan's window —
// go to the Daily log under Fabrication, once.

const h = vi.hoisted(() => {
  const tx = {
    cutPlanLine: { updateMany: vi.fn(), findMany: vi.fn() },
    partRecord: { create: vi.fn() },
    masterOrder: { findUnique: vi.fn() },
    handoverEntry: { aggregate: vi.fn(), groupBy: vi.fn(), create: vi.fn() },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
  };
  return {
    tx,
    prisma: {
      cutPlanLine: { findUnique: vi.fn() },
      plan: { upsert: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
    chain: vi.fn(),
    takeBack: vi.fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: h.chain, lockOrders: vi.fn() }));
vi.mock("@/lib/server/takeBack", () => ({ takeBackRecorded: h.takeBack }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: async () => ({ dayISO: "2026-12-03", shift: null, date: new Date("2026-12-03T00:00:00Z") }) }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: async () => [{ planNo: 49, startDate: new Date("2026-12-01T00:00:00Z") }], getSettings: async () => ({ leadCut: 4 }) }));

import { recordPlanCut } from "@/lib/server/cutPlan";

const PLAN = { id: 1, name: "Plan A", active: true, firstDay: new Date("2026-12-03T00:00:00Z"), importedAt: new Date("2026-12-02T10:00:00Z"), carriedLogged: {} };
const LINE = { id: 11, cutPlanId: 1, mo: "MO-1", item: "TC", model: "B-1", part: "051 Top cover", units: 4, qtyPcs: 4, cutPcs: 0, carriedPcs: 0, machineId: 5, cutPlan: PLAN };
// the item's two parts: top cover (1 a unit) and arm (2 a unit), 4 units planned
const sibs = (cover: number, arm: number) => [
  { model: "B-1", mo: "MO-1", item: "TC", part: "051 Top cover", units: 4, qtyPcs: 4, cutPcs: cover, carriedPcs: 0, cutPlanId: 1, cutPlan: PLAN },
  { model: "B-1", mo: "MO-1", item: "TC", part: "027 Arm", units: 4, qtyPcs: 8, cutPcs: arm, carriedPcs: 0, cutPlanId: 1, cutPlan: PLAN },
];

/** The Daily log's Fabrication for MO-1 TC since the window (one day's total, by hand). */
const logged = (qty: number, extra: object[] = []) =>
  h.tx.handoverEntry.groupBy.mockResolvedValue([...(qty ? [{ mo: "MO-1", item: "TC", date: new Date("2026-12-02T00:00:00Z"), cutPlanId: null, _sum: { qty } }] : []), ...extra]);

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.cutPlanLine.findUnique.mockResolvedValue(LINE);
  h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: null });
  h.tx.cutPlanLine.updateMany.mockResolvedValue({ count: 1 });
  logged(0);
  h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 0 } });
  h.chain.mockResolvedValue(null);
  h.tx.$queryRaw.mockResolvedValue([{ active: true }]); // the plan's row, read under a share lock
});

describe("recordPlanCut", () => {
  it("keeps the record on its machine and day; no Daily log while a part of the item is short", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 0));
    const r = await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: "Op", shift: "S9" });
    expect(r).toEqual({ cutPcs: 4, logged: 0 });
    expect(h.tx.cutPlanLine.updateMany).toHaveBeenCalledWith({ where: { id: 11, cutPcs: 0 }, data: { cutPcs: 4 } });
    expect(h.tx.partRecord.create).toHaveBeenCalledWith({ data: expect.objectContaining({ cutPlanLineId: 11, qty: 4, machineId: 5, stage: "Cut", line: "TR", mo: "MO-1", item: "TC", part: "051 Top cover", kind: "good", source: "planLine", createdBy: "Op", shift: "S9" }) });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("writes the complete units, less what the Daily log holds since the plan's window, under Fabrication", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 6)); // arms for 3 units
    logged(1); // one recorded by hand already
    const r = await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: "Op", shift: "S11" });
    expect(r.logged).toBe(2);
    // counted from the day it came in (before its first day)
    expect(h.tx.handoverEntry.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { dept: "Cut", mo: { in: ["MO-1"] }, date: { gte: new Date("2026-12-02T00:00:00Z") } } }));
    expect(h.tx.handoverEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ dept: "Cut", bom: "B-1", mo: "MO-1", item: "TC", qty: 2, planNo: 49, machineId: 5, source: "cutplan", shift: "S11" }) });
  });

  it("refuses more than the line asks, below nothing, a stale figure and a closed plan", async () => {
    await expect(recordPlanCut({ lineId: 11, qty: 5, base: 0, by: null, shift: "S9" })).rejects.toThrow(/at most 4 more/);
    await expect(recordPlanCut({ lineId: 11, qty: -1, base: 0, by: null, shift: "S9" })).rejects.toThrow(/below 0/);
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 2, by: null, shift: "S9" })).rejects.toThrow(/meanwhile/);
    await expect(recordPlanCut({ lineId: 11, qty: 0, base: 0, by: null, shift: "S9" })).rejects.toThrow(/whole number/);
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, cutPlan: { ...PLAN, active: false } });
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null, shift: "S9" })).rejects.toThrow(/closed/);
    expect(h.tx.partRecord.create).not.toHaveBeenCalled();
  });

  it("keeps the pieces but writes no Daily log for an order on hold, an LV order, or one the chain refuses", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 8));
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: new Date() });
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).logNote).toMatch(/on hold/);
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "LV", holdAt: null });
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).logNote).toMatch(/LV order/);
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "B-1", line: "TR", holdAt: null });
    h.chain.mockResolvedValue("cut would pass the order");
    expect((await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).logNote).toMatch(/Not written to the Daily log: cut would pass/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.tx.partRecord.create).toHaveBeenCalledTimes(3);
  });

  it("a minus takes back the complete units it undid, from this plan's own rows (takeBackRecorded)", async () => {
    // 4 units complete (cover 4, arm 8) and on the Daily log; the arm is corrected by -2 → 3 complete: 1 unit undone
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, id: 12, part: "027 Arm", cutPcs: 8, qtyPcs: 8 });
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 6).map((x, i) => ({ ...x, id: 11 + i })));
    logged(4);
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 4 } }); // this plan's own rows
    const r = await recordPlanCut({ lineId: 12, qty: -2, base: 8, by: "Op", shift: "S9" });
    expect(r).toEqual({ cutPcs: 6, logged: -1 });
    expect(h.chain).toHaveBeenCalledWith(expect.objectContaining({ dept: "Cut", mo: "MO-1", item: "TC", qty: -1 }), h.tx);
    expect(h.takeBack).toHaveBeenCalledWith(h.tx, expect.objectContaining({ dept: "Cut", mo: "MO-1", item: "TC", qty: 1, only: { source: "cutplan", cutPlanId: 1 } }));
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("a minus takes back no more than the Daily log holds beyond what stays complete", async () => {
    // 4 complete but only 2 on the Daily log (2 waited on a hold): a minus to 3 complete takes nothing back
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, id: 12, part: "027 Arm", cutPcs: 8, qtyPcs: 8 });
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 6).map((x, i) => ({ ...x, id: 11 + i })));
    logged(2);
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 2 } });
    expect(await recordPlanCut({ lineId: 12, qty: -2, base: 8, by: "Op", shift: "S9" })).toEqual({ cutPcs: 6, logged: 0 });
    expect(h.takeBack).not.toHaveBeenCalled();
  });

  it("a plus never takes back; a later stage that took the units stops the minus", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 6).map((x, i) => ({ ...x, id: 11 + i })));
    logged(6); // a hand surplus on the Daily log
    expect(await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).toEqual({ cutPcs: 4, logged: 0 });
    expect(h.takeBack).not.toHaveBeenCalled();
    // cover 4 → 3 with the arm complete: 1 undone, but Welding has it
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, cutPcs: 4 });
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(3, 8).map((x, i) => ({ ...x, id: 11 + i })));
    logged(4);
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 4 } });
    h.chain.mockResolvedValue("Welding already has 4.");
    await expect(recordPlanCut({ lineId: 11, qty: -1, base: 4, by: null, shift: "S9" })).rejects.toThrow(/cannot take these units back: Welding already has 4/);
    expect(h.takeBack).not.toHaveBeenCalled();
  });

  it("counts pieces carried from a replaced plan: toward complete units, and in what the line still takes", async () => {
    // the cover line carries 3 from the plan it replaced: 1 more closes it
    h.prisma.cutPlanLine.findUnique.mockResolvedValue({ ...LINE, carriedPcs: 3 });
    await expect(recordPlanCut({ lineId: 11, qty: 2, base: 0, by: null, shift: "S9" })).rejects.toThrow(/3 already cut \(3 carried from the plan it replaced\) — at most 1 more/);
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(1, 8).map((x, i) => (i === 0 ? { ...x, carriedPcs: 3 } : x)));
    expect(await recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null, shift: "S9" })).toEqual({ cutPcs: 1, logged: 4 });
  });

  it("leaves out the Daily log rows a replaced plan wrote: its complete units are its own", async () => {
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 8));
    const row = (plan: number, qty: number) => ({ mo: "MO-1", item: "TC", date: new Date("2026-12-03T00:00:00Z"), cutPlanId: plan, _sum: { qty } });
    logged(0, [row(7, 3), row(1, 1)]); // plan 7 was replaced; plan 1 is this one
    expect(await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).toEqual({ cutPcs: 4, logged: 3 });
    // what this plan carries as written from the plans it replaced counts too
    h.tx.cutPlanLine.findMany.mockResolvedValue(sibs(4, 8).map((x) => ({ ...x, cutPlan: { ...PLAN, carriedLogged: { "MO-1|TC": 2 } } })));
    expect(await recordPlanCut({ lineId: 11, qty: 4, base: 0, by: null, shift: "S9" })).toEqual({ cutPcs: 4, logged: 1 });
  });

  it("a plan closed by a newer one brought in meanwhile takes no record (read under the lock)", async () => {
    h.tx.$queryRaw.mockResolvedValue([{ active: false }]);
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null, shift: "S9" })).rejects.toThrow(/closed — a newer plan/);
    expect(h.tx.cutPlanLine.updateMany).not.toHaveBeenCalled();
  });

  it("someone else's record between the read and the write is refused", async () => {
    h.tx.cutPlanLine.updateMany.mockResolvedValue({ count: 0 });
    await expect(recordPlanCut({ lineId: 11, qty: 1, base: 0, by: null, shift: "S9" })).rejects.toThrow(/meanwhile/);
    expect(h.tx.partRecord.create).not.toHaveBeenCalled();
  });
});

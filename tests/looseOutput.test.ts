import { beforeEach, describe, expect, it, vi } from "vitest";

// Spreading a BOM's Daily log rows that carry no MO onto its open orders in
// the fill order — what the tracker's "Spread over its MOs" writes.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = {
    $executeRaw: fn(),
    masterOrder: { findMany: fn() },
    handoverEntry: { findMany: fn(), groupBy: fn(), update: fn(), create: fn() },
    closeoutEntry: { findMany: fn() },
  };
  return {
    tx,
    prisma: { $transaction: vi.fn(async (body: (t: typeof tx) => Promise<unknown>) => body(tx)) },
    fillOrderedMos: vi.fn(),
    mirror: vi.fn(),
    sync: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/groupRecord", () => ({ fillOrderedMos: h.fillOrderedMos }));
vi.mock("@/lib/server/closeoutMirror", () => ({ mirrorLedgerToCloseoutLog: h.mirror, syncMirroredCloseoutLog: h.sync }));

import { spreadLooseOutput } from "@/lib/server/looseOutput";

const order = (mo: string) => ({
  mo, bom: "B", line: "TR", planQty: 10, kva: "1000", rating: null, excludedItems: null, includedItems: null,
  ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, createdAt: new Date("2026-11-01T08:00:00Z"),
});
const loose = (id: number, dept: string, qty: number) => ({
  id, date: new Date("2026-11-03T00:00:00Z"), dept, bom: "B", bomRaw: null, mo: null, item: "TN", qty, planNo: 40, machineId: null, source: "manual", createdBy: "Clerk", note: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.tx.masterOrder.findMany.mockResolvedValue([order("MO-1"), order("MO-2")]);
  h.fillOrderedMos.mockResolvedValue(["MO-2", "MO-1"]); // the weekly plan promised MO-2 first
  h.tx.handoverEntry.groupBy.mockResolvedValue([]);
  h.tx.closeoutEntry.findMany.mockResolvedValue([]);
  h.tx.handoverEntry.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 99, ...data }));
});

describe("spreadLooseOutput", () => {
  it("puts a row whole on the first MO of the fill order, and splits one that needs the next", async () => {
    h.tx.handoverEntry.findMany.mockResolvedValue([loose(1, "Cut", 4), loose(2, "Cut", 10)]);
    h.tx.closeoutEntry.findMany.mockResolvedValue([{ ledgerId: 2, closeoutMo: "", status: "MO to be close", _count: { notes: 0 } }]);
    const plan = await spreadLooseOutput("B", "Planner", () => true);

    expect(plan.map((p) => p.kind)).toEqual(["whole", "split"]);
    expect(h.tx.handoverEntry.update).toHaveBeenNthCalledWith(1, { where: { id: 1 }, data: { mo: "MO-2", note: "put on MO-2 in the fill order (was on the BOM) by Planner" } });
    // row 2: MO-2 has 6 left, MO-1 takes the other 4 on a row of its own
    expect(h.tx.handoverEntry.update).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { id: 2 }, data: expect.objectContaining({ mo: "MO-2", qty: 6 }) }));
    expect(h.sync).toHaveBeenCalledWith(h.tx, 2, { qty: 6, was: 10, item: "TN" });
    expect(h.tx.handoverEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ mo: "MO-1", qty: 4, dept: "Cut", date: loose(2, "Cut", 10).date, note: "spread from Daily log row #2 in the fill order by Planner" }) });
    expect(h.mirror).toHaveBeenCalledTimes(1);
  });

  it("gives a share no Close-out log row when the row it came from had none", async () => {
    h.tx.handoverEntry.findMany.mockResolvedValue([loose(2, "Cut", 14)]);
    await spreadLooseOutput("B", "Planner", () => true);
    expect(h.tx.handoverEntry.create).toHaveBeenCalledTimes(1);
    expect(h.mirror).not.toHaveBeenCalled();
  });

  it("works under the BOM's lock and reads only the rows since its open orders came in", async () => {
    h.tx.handoverEntry.findMany.mockResolvedValue([]);
    await spreadLooseOutput("B", "Planner", () => true);
    expect(h.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(h.tx.handoverEntry.findMany.mock.calls[0][0].where).toMatchObject({ bom: "B", date: { gte: new Date("2026-11-01T00:00:00Z") }, qty: { gt: 0 } });
  });

  it("leaves the rows of stages this person may not edit", async () => {
    h.tx.handoverEntry.findMany.mockResolvedValue([loose(1, "Cut", 2), loose(2, "Welding", 1)]);
    const plan = await spreadLooseOutput("B", "Painter", (dept) => dept === "Painting");
    expect(plan).toEqual([]);
    expect(h.tx.handoverEntry.update).not.toHaveBeenCalled();
  });

  it("moves nothing when the BOM has no open order", async () => {
    h.tx.masterOrder.findMany.mockResolvedValue([]);
    expect(await spreadLooseOutput("B", "Planner", () => true)).toEqual([]);
    expect(h.tx.handoverEntry.findMany).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- the physical chain guard's ceiling: what the plant MAKES of an order.
// The pieces bought out (OSP) are never cut here, so cut may reach
// planQty − osp, not planQty — the merged-row path (capsFor) and the worklist's
// own target already read it so; the single-MO path used to let 4 outsourced
// cores be cut twice.

const h = vi.hoisted(() => ({
  prisma: { handoverEntry: { groupBy: vi.fn(), aggregate: vi.fn() }, masterOrder: { findUnique: vi.fn() } },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { ChainRefused, checkOutputChain, lockOrders, orderHoldError, orderLockKey, recheckChainLocked, sameTotal } from "@/lib/server/outputGuard";

const sums = (rows: Record<string, number>) => Object.entries(rows).map(([dept, qty]) => ({ dept, _sum: { qty } }));
const ORDER = { mo: "MO-1", planQty: 10, ospCF: 4, ospTC: 0, ospTN: 0, ospCB: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.masterOrder.findUnique.mockResolvedValue(ORDER);
});

describe("checkOutputChain — the order's in-house share", () => {
  it("lets cut reach the in-house share and no further when part of the component is outsourced", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 5 }));
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 1 })).toBeNull();
    const over = await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 2 });
    expect(over).toMatch(/order MO-1 is for 10 pcs \(4 outsourced, 6 made here\) — cut would reach 7\. Max extra cut now: 1\./);
  });

  it("keeps the whole order quantity as the ceiling for a component made entirely here", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 9 }));
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "TC", qty: 1 })).toBeNull();
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "TC", qty: 2 })).toMatch(/cut would reach 11/);
  });

  it("lets a correction or a delete bring an over-cut order down — only a raise is refused", async () => {
    // the 4 outsourced cores were typed after 9 had been cut: 9 > the 6 made here
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 9 }));
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: -1 })).toBeNull();
    // a 1-piece row deleted: the others sum to 8 without it, the whole was 9
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 8 }));
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 9 } });
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 0, excludeId: 7 })).toBeNull();
    expect(h.prisma.handoverEntry.aggregate).toHaveBeenCalledWith({ where: { mo: "MO-1", item: "CF", dept: "Cut" }, _sum: { qty: true } });
    // an edit that raises the row from 1 to 3 is still refused, and says what is left (none)
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 3, excludeId: 7 })).toMatch(/cut would reach 11\. Max extra cut now: 0\./);
    // a plain add on top is refused too
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 9 }));
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 1 })).toMatch(/cut would reach 10/);
  });

  it("does not refuse another stage for a cut that is already over the order", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 12, Welding: 0 }));
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", qty: 1 })).toBeNull();
  });

  it("holds shot blast between welding and painting: painted ≤ shot blasted ≤ welded", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 10, Welding: 6, ShotBlast: 4, Painting: 4 }));
    expect(await checkOutputChain({ dept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: 1 })).toMatch(/painted must stay ≤ shot blasted/);
    expect(await checkOutputChain({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TN", qty: 2 })).toBeNull();
    expect(await checkOutputChain({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TN", qty: 3 })).toMatch(/shot blasted must stay ≤ welded/);
    // a blasted piece already painted cannot be taken back off shot blast
    expect(await checkOutputChain({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TN", qty: -1 })).toMatch(/painted must stay ≤ shot blasted/);
  });

  it("does not lock cutting and welding on an order painted ahead of its shot blast", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 10, Welding: 6, Painting: 3 }));
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TN", qty: 1 })).toBeNull();
    expect(await checkOutputChain({ dept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: 1 })).toMatch(/painted must stay ≤ shot blasted/);
  });

  it("still holds the stage order: welded never above cut", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 6, Welding: 6 }));
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "CF", qty: 1 })).toMatch(/welded must stay ≤ cut/);
  });
});

describe("checkOutputChain — an order on hold takes no new pieces until it is released", () => {
  const HELD = { ...ORDER, holdAt: new Date("2026-11-10T08:00:00Z") };
  const REFUSAL = "MO-1 is on hold — release it on the Plan Tracker first.";
  /** The ledger without the rows that leave, and those rows on their own (raisesStage reads them by id). */
  const ledger = (stays: Record<string, number>, leaves: Record<string, number>) =>
    h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { id?: { in?: number[] } } }) => sums(where.id?.in ? leaves : stays));

  beforeEach(() => h.prisma.masterOrder.findUnique.mockResolvedValue(HELD));

  it("refuses a new record at every stage, before the chain is judged, and lets a minus row through", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 5, Welding: 2 }));
    for (const dept of ["Cut", "Welding", "ShotBlast", "Delivered"]) {
      expect(await checkOutputChain({ dept, bom: "B", mo: "MO-1", item: "TC", qty: 1 })).toBe(REFUSAL);
    }
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", qty: -1 })).toBeNull();
  });

  it("refuses an edit that raises a row, and lets a lower figure, the same figure (a date change) and a delete through", async () => {
    // the row holds 2 welded of the 5 cut
    ledger({ Cut: 5 }, { Welding: 2 });
    const edit = (qty: number) => checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", qty, excludeId: 7 });
    expect(await edit(3)).toBe(REFUSAL);
    expect(await edit(2)).toBeNull();
    expect(await edit(1)).toBeNull();
    expect(await edit(0)).toBeNull();
  });

  it("refuses deleting a minus row — a correction, a return's deduction — which would put the pieces back", async () => {
    ledger({ Cut: 5, Welding: 3 }, { Welding: -1 });
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", qty: 0, excludeId: 7 })).toBe(REFUSAL);
    // a batch that drops a cut row together with a minus row of another stage raises that stage
    ledger({ Cut: 4, Welding: 3 }, { Cut: 1, Welding: -1 });
    expect(await checkOutputChain({ dept: "Cut", bom: "B", mo: "MO-1", item: "TC", qty: 0, excludeIds: [7, 8] })).toBe(REFUSAL);
  });

  it("holds a panel order the same way", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ planQty: 10, line: "LV", family: "", product: "LSS", mbKind: null, holdAt: new Date("2026-11-10T08:00:00Z") });
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ item: "PNL", dept: "Punching", _sum: { qty: 4 } }]);
    expect(await checkOutputChain({ dept: "Bending", bom: "LV-1", mo: "P-1", item: "PNL", qty: 1 })).toBe("P-1 is on hold — release it on the Plan Tracker first.");
    expect(await checkOutputChain({ dept: "Punching", bom: "LV-1", mo: "P-1", item: "PNL", qty: -1 })).toBeNull();
  });

  it("says nothing of an order that is running, of a row with no MO, or of an MO the registry does not hold", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue(sums({ Cut: 5 }));
    h.prisma.masterOrder.findUnique.mockResolvedValue({ ...ORDER, holdAt: null });
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", qty: 1 })).toBeNull();
    h.prisma.masterOrder.findUnique.mockResolvedValue(null);
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-9", item: "TC", qty: 1 })).toBeNull();
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: null, item: "TC", qty: 1 })).toBeNull();
  });
});

describe("checkOutputChain — a Delivered already ahead of the finish (from the MTRs read before) narrows only", () => {
  /** The ledger without the rows that leave, and those rows on their own (stageDeltas reads them by id). */
  const ledger = (stays: Record<string, number>, leaves: Record<string, number> = {}) =>
    h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { id?: { in?: number[] } } }) => sums(where.id?.in ? leaves : stays));
  // an MTR read before put 5 tanks on Delivered; 2 are painted so far
  const AHEAD = { Cut: 8, Welding: 8, ShotBlast: 6, Painting: 2, Delivered: 5 };
  const on = (dept: string, qty: number, item = "TN") => checkOutputChain({ dept, bom: "B", mo: "MO-1", item, qty });

  it("lets the finish be recorded after the delivery, and every other stage go on", async () => {
    ledger(AHEAD);
    expect(await on("Painting", 1)).toBeNull();
    expect(await on("Painting", 4)).toBeNull();
    expect(await on("ShotBlast", 1)).toBeNull();
    expect(await on("Welding", -1)).toBeNull();
  });

  it("refuses what widens it: the finish lowered, or Delivered raised by hand", async () => {
    ledger(AHEAD);
    expect(await on("Painting", -1)).toMatch(/would have 5 delivered but only 1 finished — delivered must stay ≤ painted/);
    expect(await on("Delivered", 1)).toMatch(/would have 6 delivered but only 2 finished/);
    // a delivery taken off (a return, an admin's delete) narrows it
    expect(await on("Delivered", -1)).toBeNull();
  });

  it("judges an edit and a delete by what they change: a painting row lowered or deleted is refused, a row of another stage is not", async () => {
    // the painting row of 2 edited to 1, then deleted
    ledger({ ...AHEAD, Painting: 0 }, { Painting: 2 });
    expect(await checkOutputChain({ dept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: 1, excludeId: 7 })).toMatch(/only 1 finished/);
    expect(await checkOutputChain({ dept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: 0, excludeId: 7 })).toMatch(/only 0 finished/);
    expect(await checkOutputChain({ dept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: 3, excludeId: 7 })).toBeNull();
    // a welding row re-dated (same figure): nothing of the lead changes
    ledger({ ...AHEAD, Welding: 6 }, { Welding: 2 });
    expect(await checkOutputChain({ dept: "Welding", bom: "B", mo: "MO-1", item: "TN", qty: 2, excludeId: 8 })).toBeNull();
  });

  it("reads the core frame's finish at shot blast", async () => {
    ledger({ Cut: 8, Welding: 8, ShotBlast: 2, Delivered: 5 });
    expect(await on("ShotBlast", 1, "CF")).toBeNull();
    expect(await on("ShotBlast", -1, "CF")).toMatch(/delivered must stay ≤ shot blasted/);
  });

  it("holds for a panel order too: the painting recorded after the delivery, never lowered under it", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ planQty: 10, line: "LV", family: "", product: "LSS", mbKind: null, holdAt: null });
    const panel = (by: Record<string, number>) => Object.entries(by).map(([dept, qty]) => ({ item: "PNL", dept, _sum: { qty } }));
    h.prisma.handoverEntry.groupBy.mockResolvedValue(panel({ Punching: 8, Bending: 8, Welding: 8, Painting: 2, Delivered: 5 }));
    const lv = (dept: string, qty: number) => checkOutputChain({ dept, bom: "LV-1", mo: "P-1", item: "PNL", qty });
    expect(await lv("Painting", 3)).toBeNull();
    expect(await lv("Punching", 1)).toBeNull();
    expect(await lv("Painting", -1)).toMatch(/delivered/);
    expect(await lv("Delivered", 1)).toMatch(/delivered/);
    // the rest of the chain is judged as before
    expect(await lv("Painting", 7)).toMatch(/painted/);
  });
});

describe("orderHoldError — the writes that do not come through the chain", () => {
  it("names the held order, and is silent for a running one, an unknown one and a line with no MO", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ holdAt: new Date("2026-11-10T08:00:00Z") });
    expect(await orderHoldError(" MO-1 ")).toBe("MO-1 is on hold — release it on the Plan Tracker first.");
    expect(h.prisma.masterOrder.findUnique).toHaveBeenCalledWith({ where: { mo: "MO-1" }, select: { holdAt: true } });
    h.prisma.masterOrder.findUnique.mockResolvedValue({ holdAt: null });
    expect(await orderHoldError("MO-1")).toBeNull();
    h.prisma.masterOrder.findUnique.mockResolvedValue(null);
    expect(await orderHoldError("MO-9")).toBeNull();
    h.prisma.masterOrder.findUnique.mockClear();
    expect(await orderHoldError(null)).toBeNull();
    expect(await orderHoldError("")).toBeNull();
    expect(h.prisma.masterOrder.findUnique).not.toHaveBeenCalled();
  });
});

describe("recheckChainLocked — a row is judged again under its order's lock, inside the write", () => {
  const calls: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => { calls.push(`lock:${strings.join("?")}:${values.join(",")}`); }),
    handoverEntry: { groupBy: vi.fn(async () => { calls.push("read"); return sums({ Punching: 4, Bending: 4 }).map((r) => ({ item: "PNL", ...r })); }) },
    masterOrder: { findUnique: vi.fn(async (): Promise<Record<string, unknown>> => ({ planQty: 10, line: "LV", family: "", product: "LSS", mbKind: null })) },
  };
  beforeEach(() => { calls.length = 0; });

  it("takes the lock first, then reads through the same transaction, and refuses what the ledger no longer allows", async () => {
    // another record bent 4 meanwhile: 2 more bent would pass 4 punched
    await expect(recheckChainLocked(tx as never, { dept: "Bending", bom: "LV-1", mo: "P-1", item: "PNL", qty: 2 })).rejects.toBeInstanceOf(ChainRefused);
    expect(calls[0]).toBe("lock:SELECT pg_advisory_xact_lock(?::int, hashtext(?)::int):52613,P-1");
    expect(calls[1]).toBe("read");
    // the app's own client is never used while the transaction holds its connection
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
  });

  it("lets a panel through when the chain still holds", async () => {
    await expect(recheckChainLocked(tx as never, { dept: "Punching", bom: "LV-1", mo: "P-1", item: "PNL", qty: 2 })).resolves.toBeUndefined();
  });

  it("judges a meter box part on its own chain, the box's earlier rows counted on it", async () => {
    tx.masterOrder.findUnique.mockResolvedValueOnce({ planQty: 10, line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null });
    // the whole box was punched 4 and bent 4 before the split: the door has 0 more to bend
    await expect(recheckChainLocked(tx as never, { dept: "Bending", bom: "MB-1", mo: "P-1", item: "MB-DOOR", qty: 1 })).rejects.toThrow(/Main doors would have 5 bent but only 4 punched/);
    tx.masterOrder.findUnique.mockResolvedValueOnce({ planQty: 10, line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null });
    await expect(recheckChainLocked(tx as never, { dept: "Punching", bom: "MB-1", mo: "P-1", item: "MB-DOOR", qty: 6 })).resolves.toBeUndefined();
  });

  it("judges a USS panel's skid and case each on its own, and refuses a meter box part on it", async () => {
    const uss = { planQty: 10, line: "LV", family: "", product: "USS", mbKind: null };
    tx.masterOrder.findUnique.mockResolvedValueOnce(uss);
    // the whole panel was punched 4 and bent 4: the skid has nothing more to bend
    await expect(recheckChainLocked(tx as never, { dept: "Bending", bom: "LV-1", mo: "P-1", item: "USS-SKID", qty: 1 })).rejects.toThrow(/Skid would have 5 bent but only 4 punched/);
    tx.masterOrder.findUnique.mockResolvedValueOnce(uss);
    await expect(recheckChainLocked(tx as never, { dept: "Punching", bom: "LV-1", mo: "P-1", item: "USS-CASE", qty: 6 })).resolves.toBeUndefined();
    tx.masterOrder.findUnique.mockResolvedValueOnce(uss);
    await expect(recheckChainLocked(tx as never, { dept: "Punching", bom: "LV-1", mo: "P-1", item: "MB-BOX", qty: 1 })).rejects.toThrow(/not made of Box assy/);
  });

  it("holds the press between a pressed part's punch and its bending, and takes it on those parts only", async () => {
    const box = { planQty: 10, line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null };
    const asBox = () => tx.masterOrder.findUnique.mockResolvedValueOnce(box);
    const row = (dept: string, item: string, qty: number) => recheckChainLocked(tx as never, { dept, bom: "MB-1", mo: "P-1", item, qty });
    // the whole box was punched — and so pressed — 4, and bent 4: nothing more to press until more is punched
    asBox();
    await expect(row("Pressing", "MB-BOX", 1)).rejects.toThrow(/DM Box assy would have 5 pressed but only 4 punched/);
    asBox();
    await expect(row("Punching", "MB-BOX", 2)).resolves.toBeUndefined();
    // the box assy punched 3 more on its own: 3 can be pressed, and only what is pressed bent
    const punched3 = () => tx.handoverEntry.groupBy.mockResolvedValueOnce([...sums({ Punching: 4, Bending: 4 }).map((r) => ({ item: "PNL", ...r })), { item: "MB-BOX", dept: "Punching", _sum: { qty: 3 } }]);
    asBox(); punched3();
    await expect(row("Pressing", "MB-BOX", 3)).resolves.toBeUndefined();
    asBox(); punched3();
    await expect(row("Pressing", "MB-BOX", 4)).rejects.toThrow(/would have 8 pressed but only 7 punched/);
    asBox(); punched3();
    await expect(row("Bending", "MB-BOX", 1)).rejects.toThrow(/DM Box assy would have 5 bent but only 4 pressed/);
    // no press on another part, on the whole box, or on a panel — refused before the order is read
    await expect(row("Pressing", "MB-DOOR", 1)).rejects.toThrow(/Main doors is not pressed/);
    await expect(row("Pressing", "PNL", 1)).rejects.toThrow(/is not pressed — the press is recorded on the Box assy and the Bottom cover assy/);
  });

  it("refuses a part on an order made in one piece, and a part's delivery", async () => {
    await expect(recheckChainLocked(tx as never, { dept: "Punching", bom: "LV-1", mo: "P-1", item: "MB-BOX", qty: 1 })).rejects.toThrow(/not made of Box assy — record the whole panel\./);
    await expect(recheckChainLocked(tx as never, { dept: "Delivered", bom: "LV-1", mo: "P-1", item: "MB-BOX", qty: 1 })).rejects.toThrow(/delivered whole/);
  });

  it("holds a transformer row's order too, and judges it again through the transaction", async () => {
    tx.handoverEntry.groupBy.mockResolvedValueOnce(sums({ Cut: 6, Welding: 6 }) as never);
    tx.masterOrder.findUnique.mockResolvedValueOnce({ planQty: 10 });
    // another record welded the last cut piece meanwhile: one more welded would pass 6 cut
    await expect(recheckChainLocked(tx as never, { dept: "Welding", bom: "B", mo: "MO-1", item: "CF", qty: 1 })).rejects.toThrow(/welded must stay ≤ cut/);
    expect(calls[0]).toBe("lock:SELECT pg_advisory_xact_lock(?::int, hashtext(?)::int):52613,MO-1");
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
  });

  it("holds a transformer row with no MO by its BOM, and leaves a panel row with no MO alone", async () => {
    tx.handoverEntry.groupBy.mockResolvedValueOnce(sums({ Cut: 6 }) as never);
    await recheckChainLocked(tx as never, { dept: "Cut", bom: "B", mo: null, item: "CF", qty: 1 });
    expect(calls[0]).toBe("lock:SELECT pg_advisory_xact_lock(?::int, hashtext(?)::int):52613,bom:B");
    calls.length = 0;
    await recheckChainLocked(tx as never, { dept: "Bending", bom: "LV-1", mo: null, item: "PNL", qty: 1 });
    expect(calls).toEqual([]);
  });
});

describe("lockOrders — several orders are held in one order", () => {
  it("locks each order once, sorted, whatever order they were named in", async () => {
    const taken: string[] = [];
    const tx = { $executeRaw: vi.fn(async (_s: TemplateStringsArray, ...values: unknown[]) => { taken.push(String(values[1])); }) };
    await lockOrders(tx as never, ["MO-9", " MO-1 ", "MO-9", "", "A_1", "A1"]);
    expect(taken).toEqual(["A1", "A_1", "MO-1", "MO-9"]);
  });

  it("holds a row by its MO, or by its BOM when it has none", () => {
    expect(orderLockKey({ mo: " MO-1 ", bom: "B" })).toBe("MO-1");
    expect(orderLockKey({ mo: null, bom: "B" })).toBe("bom:B");
  });

  it("reads two sums of the same rows as the same despite rounding", () => {
    expect(sameTotal(0.1 + 0.2 + 2.7, 3)).toBe(true);
    expect(sameTotal(10, 15)).toBe(false);
  });
});

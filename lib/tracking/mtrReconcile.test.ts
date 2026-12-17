import { describe, expect, it } from "vitest";
import { doneOnlyDiffs, mtrAllocationOf, mtrBalanceOf, mtrStatusSplit, mtrStatusWord } from "./mtrReconcile";
import type { MtrDetails } from "./engine";
import type { MtrEntry } from "./mtrView";

const d: MtrDetails = {
  alloc: [
    { mo: "MO1", soi: "S1", component: "Tank", bom: "B1", need: 10, supplied: 10 },
    { mo: "MO2", soi: "S1", component: "Tank", bom: "B1", need: 5, supplied: 3 },
  ],
  // keys as the engine keeps them: lower case SOI | component | BoM ('' = the project pool)
  counted: { "s1|tank|b1": 11, "s1|tank|": 4, "s9|cable box|": 6 },
  over: { "s1|tank|b1": 2 },
  unmapped: { Bolts: 7 },
  accessory: {},
  paired: 0,
  review: [{ d: 46360, soi: "S1", msn: "B2", part: "Tank", q: 4, mtr: "M-1", flag: "other", bom: "", boms: ["b1"] }],
};
const e = (o: Partial<MtrEntry>): MtrEntry => ({ id: 1, day: "2026-12-08", dateText: "", soi: "S1", msn: "", product: "Tank", code: "", mtrNo: "M", qty: 1, status: "Ready", mo: "", gone: false, voided: null, ...o });

describe("MTR allocation and balance (brief phase 6)", () => {
  it("each project + component: counted by model and pool, orders, excess, no-order and fallback lines", () => {
    const rows = mtrAllocationOf(d);
    expect(rows[0]).toMatchObject({ soi: "s9", component: "cable box", counted: 6, noOrder: true });
    const tank = rows.find((r) => r.component.toLowerCase() === "tank")!;
    expect(tank).toMatchObject({ counted: 15, byModel: 11, pool: 4, allocated: 13, excess: 2, noOrder: false });
    expect(tank.review).toHaveLength(1);
  });
  it("disjoint parts add up: 100 = 85 + 10 + 5 style, unexplained 0 when the fill holds", () => {
    const b = mtrBalanceOf(d, [e({ qty: 21 }), e({ qty: 7, product: "Bolts" }), e({ qty: null }), e({ day: "", dateText: "x" }), e({ qty: 99, gone: true })], "2026-12-09");
    expect(b).toMatchObject({ onRows: 28, unmapped: 7, counted: 21, allocated: 13, excess: 2, noOrder: 6, unexplained: 0, textQty: 1, noDate: 1 });
  });
  it("Ready = dispatched, Done = received; Done-only differences are listed, larger drop first", () => {
    expect(mtrStatusSplit([e({ qty: 3 }), e({ qty: 2, status: "Done" }), e({ qty: 5, status: "done" })])).toMatchObject({ ready: 3, done: 7, readyRows: 1, doneRows: 2 });
    expect(mtrStatusWord("Ready")).toBe("Ready · dispatched");
    expect(doneOnlyDiffs(new Map([["A", 5], ["B", 3], ["C", 2]]), new Map([["A", 1], ["B", 3]]))).toEqual([
      { mo: "A", delivered: 5, doneOnly: 1, diff: -4 }, { mo: "C", delivered: 2, doneOnly: 0, diff: -2 },
    ]);
  });
});

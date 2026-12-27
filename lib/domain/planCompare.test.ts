import { describe, expect, it } from "vitest";
import { againstOf, compareList, diffText, readList, type PlanOrderRow } from "./planCompare";

const order = (n: string, over: Partial<PlanOrderRow> = {}): PlanOrderRow => ({ mo: `PF01/MO/${n}`, line: "TR", month: "December 2026", qty: 10, left: 4, ...over });

describe("a pasted list", () => {
  it("reads Excel's cells by their heads, whatever stands before them", () => {
    expect(readList("Plan of the month\t\t\nNo\tMO\tCustomer 5\tQty\n1\tPF01/MO/48311\tA\t12\n2\t48312-001\tB\t1,200\n\t\t\tTotal")).toEqual({ rows: [{ mo: "PF01/MO/48311", qty: 12 }, { mo: "48312-001", qty: 1200 }], unread: 1, qtyHead: "Qty" });
  });
  it("with no heads, finds the orders' column and the figures after it", () => {
    expect(readList("48311 12\n48312 7\nthanks").rows).toEqual([{ mo: "48311", qty: 12 }, { mo: "48312", qty: 7 }]);
    expect(readList("48311, 12\n48312, 7").rows.map((r) => r.qty)).toEqual([12, 7]);
    expect(readList("48311\n48312")).toMatchObject({ rows: [{ mo: "48311", qty: null }, { mo: "48312", qty: null }], unread: 0 });
  });
  it("adds up an order written twice, and finds nothing in nothing", () => {
    expect(readList("48311\t5\n48311\t6").rows).toEqual([{ mo: "48311", qty: 11 }]);
    expect(readList("").rows).toEqual([]);
    expect(readList("hello there").rows).toEqual([]);
  });
});

describe("the list beside the plan", () => {
  const ours = [order("48311"), order("48312", { qty: 20 }), order("48313", { left: 0 }), order("48314", { qty: 0, left: 0 }), order("48315", { line: "LV" }), order("48316", { month: "November 2026" }), order("48317")];
  const list = readList("48311\t10\n48312\t25\n48313\t10\n48314\t3\n48315\t10\n48316\t10\n99999\t1").rows;
  it("is held against the plan most of it stands in", () => {
    expect(againstOf(list, ours)).toEqual({ line: "TR", month: "December 2026" });
    expect(againstOf([{ mo: "1", qty: null }], ours)).toBeNull();
  });
  it("says what is only there, only here and different", () => {
    const rows = compareList(list, ours, { line: "TR", month: "December 2026" });
    expect(rows.map((r) => [r.mo.slice(-5), r.kind, r.words])).toEqual([
      ["99999", "missing", "Not in our plans"], ["48314", "cancelled", "Cancelled here"], ["48315", "line", "Here on the plan of the LV panels"], ["48312", "qty", "5 more in their list"],
      ["48317", "ours", "Not in their list"], ["48311", "same", "The same"], ["48313", "same", "Finished here"], ["48316", "same", "Here on the plan of November 2026"],
    ]);
    expect(diffText(rows).split("\n")).toHaveLength(5);
    expect(diffText(rows)).toContain("PF01/MO/48312, their list 25, the app 20, 5 more in their list");
  });
  it("against every open order, a finished one is not asked of their list", () => {
    expect(compareList([{ mo: "48311", qty: null }], ours, { line: "TR", month: "" }).filter((r) => r.kind === "ours").map((r) => r.mo.slice(-5))).toEqual(["48312", "48316", "48317"]);
  });
  it("an order cancelled in both is no difference", () => {
    expect(compareList([{ mo: "48314", qty: 0 }], ours, { line: "TR", month: "January 2027" })).toMatchObject([{ kind: "same", words: "Cancelled in both" }]);
  });
  it("does not guess between two orders that end alike", () => {
    expect(compareList([{ mo: "48311", qty: 1 }], [order("48311"), order("48311", { mo: "PF02/MO/48311" })], { line: "TR", month: "" })[0]).toMatchObject({ kind: "missing", words: "Two orders here end in this number: write it whole" });
  });
});

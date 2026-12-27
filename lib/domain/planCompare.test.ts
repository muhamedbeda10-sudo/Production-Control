import { describe, expect, it } from "vitest";
import { againstOf, compareList, diffText, planIndex, readList, type PlanOrderRow } from "./planCompare";

const order = (n: string, over: Partial<PlanOrderRow> = {}): PlanOrderRow => ({ mo: `PF01/MO/${n}`, line: "TR", month: "December 2026", qty: 10, left: 4, ...over });
const DEC = { line: "TR", month: "December 2026" } as const, OPEN = { line: "TR", month: "" } as const;
const rowsOf = (text: string, orders: PlanOrderRow[] = []) => readList(text, planIndex(orders)).rows.map((r) => [r.mo, r.qty]);
const compared = (text: string, orders: PlanOrderRow[], against: { line: "TR" | "MB"; month: string } = DEC) => { const x = planIndex(orders); return compareList(readList(text, x).rows, x, against).map((r) => [r.mo, r.kind, r.theirs, r.ours, r.words]); };

describe("a pasted list", () => {
  it("reads Excel's cells by their heads, whatever stands before them", () => {
    expect(readList("Plan of the month\t\t\t\nNo\tMO\tCustomer 5\tQty\n1\tPF01/MO/10011\tA\t12\n2\t10012-001\tB\t1,200\nNo\tMO\tCustomer 5\tQty\n\t\t\tTotal"))
      .toEqual({ rows: [{ mo: "PF01/MO/10011", qty: 12 }, { mo: "10012-001", qty: 1200 }], unread: 2, qtyAt: 3, columns: [{ at: 0, name: "No" }, { at: 3, name: "Qty" }] });
  });
  it.each([
    ["blanks", "10011 12\n10012 7\nthanks"], ["a comma", "10011, 12\n10012, 7"], ["a colon", "10011: 12\n10012: 7"], ["words after the figure", "10011\t12 pcs\n10012\t7 units"],
    ["Arabic figures", "١٠٠١١ ١٢\n١٠٠١٢ ٧"], ["Arabic heads", "رقم الأمر\tالكمية\n10011\t12\n10012\t7"],
  ])("with %s between the order and its quantity", (_, text) => expect(rowsOf(text)).toEqual([["10011", 12], ["10012", 7]]));
  it("a comma after an order's number is not a thousand's", () => {
    expect(rowsOf("MO,Qty\n10011,30\n10012-001,120")).toEqual([["10011", 30], ["10012-001", 120]]);
    expect(rowsOf("10011,120\n10012,700")).toEqual([["10011", 120], ["10012", 700]]);
    expect(rowsOf('MO,KVA,Qty\nPF01/MO/10011,300,12\nPF01/MO/10012,500,"1,200"')).toEqual([["PF01/MO/10011", 12], ["PF01/MO/10012", 1200]]);
  });
  it("a sales order's number is not the order's", () => {
    expect(rowsOf("No\tSO\tMO\tOrder Qty\n1\t52001\t10011\t30")).toEqual([["10011", 30]]);
    expect(rowsOf("52001\tPF01/MO/10011\t30")).toEqual([["PF01/MO/10011", 30]]);
    expect(rowsOf("52001\t10011\t30", [order("10011")])).toEqual([["10011", 30]]);
  });
  it("with no heads, the quantity is the column that agrees with the app; another can be picked", () => {
    const x = planIndex([order("10011", { qty: 12 })]), list = readList("10011\t300\t12\n10012\t500\t9", x);
    expect(list).toMatchObject({ qtyAt: 2, rows: [{ qty: 12 }, { qty: 9 }], columns: [{ name: "Column 2" }, { name: "Column 3" }] });
    expect(readList("10011\t300\t12", x, 1).rows).toEqual([{ mo: "10011", qty: 300 }]);
    expect(readList("10011\t300\t12", x, -1).rows).toEqual([{ mo: "10011", qty: null }]);
  });
  it("orders alone, one under the other or on one line; a big quantity is no order", () => {
    expect(rowsOf("10011\n10012")).toEqual([["10011", null], ["10012", null]]);
    expect(rowsOf("10011, 10012, 10013")).toEqual([["10011", null], ["10012", null], ["10013", null]]);
    expect(rowsOf("10011 12000", [order("10011")])).toEqual([["10011", 12000]]);
  });
  it("adds up an order written twice, and finds nothing in nothing", () => {
    expect(rowsOf("10011\t5\n10011\t6")).toEqual([["10011", 11]]);
    expect([rowsOf(""), rowsOf("hello there"), rowsOf("Order\tQty")]).toEqual([[], [], []]);
  });
});

describe("the list beside the plan", () => {
  const ours = [order("10011"), order("10012", { qty: 20 }), order("10013", { left: 0 }), order("10014", { qty: 0, left: 0 }), order("10015", { line: "LV" }), order("10016", { month: "November 2026" }), order("10017")];
  const list = "10011\t10\n10012\t25\n10013\t10\n10014\t3\n10015\t10\n10016\t10\n99999\t1";
  it("is held against the plan most of it stands in", () => {
    expect(againstOf(readList(list).rows, planIndex(ours))).toEqual(DEC);
    expect(againstOf([{ mo: "1", qty: null }], planIndex(ours))).toBeNull();
  });
  it("says what is only there, only here and different", () => {
    expect(compared(list, ours).map(([mo, kind, , , words]) => [String(mo).slice(-5), kind, words])).toEqual([
      ["99999", "missing", "Not in our plans"], ["10014", "cancelled", "Cancelled here"], ["10015", "line", "Here on the plan of the LV panels"], ["10012", "qty", "5 more in their list"],
      ["10017", "ours", "Not in their list"], ["10011", "same", "The same"], ["10013", "same", "Finished here"], ["10016", "same", "Here on the plan of November 2026"],
    ]);
    const x = planIndex(ours), text = diffText(compareList(readList(list).rows, x, DEC));
    expect(text.split("\n")).toHaveLength(5);
    expect(text).toContain("PF01/MO/10012, their list 25, the app 20, 5 more in their list");
  });
  it("against every open order, a finished one is not asked of their list", () => {
    expect(compared("10011", ours, OPEN).filter((r) => r[1] === "ours").map((r) => r[0])).toEqual(["PF01/MO/10012", "PF01/MO/10016", "PF01/MO/10017"]);
  });
  it("an order cancelled in both is no difference", () => {
    expect(compared("10014\t0", ours, { line: "TR", month: "January 2027" })).toEqual([["PF01/MO/10014", "same", 0, 0, "Cancelled in both"]]);
  });
  it("one order written short and whole is one", () => {
    expect(compared("10011\t4\nPF01/MO/10011\t6", [order("10011")])).toEqual([["PF01/MO/10011", "same", 10, 10, "The same"]]);
  });
  it("a number split into parts here is read over them", () => {
    const parts = [order("10020-001", { qty: 3 }), order("10020-002", { qty: 4 })];
    expect(compared("10020\t7", parts)).toEqual([["10020", "same", 7, 7, "Here in 2 parts: 10020-001, 10020-002"]]);
    expect(compared("10020\t9", parts)).toEqual([["10020", "qty", 9, 7, "2 more in their list; here in 2 parts: 10020-001, 10020-002"]]);
  });
  it("a plan row of two boxes answers to either's number", () => {
    const pair = [order("", { mo: "SF01/MO/21020 + SF01/MO/21022", line: "MB", qty: 2000 })], mb = { line: "MB", month: "December 2026" } as const;
    expect(compared("21020\t1000\n21022\t1000", pair, mb)).toEqual([["SF01/MO/21020 + SF01/MO/21022", "same", 2000, 2000, "The same"]]);
    expect(compared("SF01/MO/21020 + SF01/MO/21022 2000", pair, mb)[0].slice(1, 4)).toEqual(["same", 2000, 2000]);
  });
  it("does not guess between two orders that end alike", () => {
    expect(compared("10011\t1", [order("10011"), order("10011", { mo: "PF02/MO/10011" })], OPEN)[0]).toEqual(["10011", "missing", 1, null, "Two orders here end in this number: write it whole"]);
  });
});

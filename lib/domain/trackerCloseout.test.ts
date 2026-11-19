import { describe, expect, it } from "vitest";
import { withKeptClosings, exactCloseoutClosings, closeoutClosedByLedger, isCloseoutExactOrder, CLOSEOUT_EXACT_FROM_LABEL } from "./trackerCloseout";
const order = (mo = "MO-1", bom = "BOM-A", soi: string | null = "SO-1", month = "October 2026", planQty = 100) => ({ mo, bom, soi, line: "TR", source: month, months: month, planQty });
const entry = (extra = {}) => ({ id: 1, date: "2026-09-06", line: "TR", ledgerId: null as number | null, soi: "SO-1", fgCode: "FB-022-BOM-A", product: "Tank", qty: 5, status: "Done", ...extra });

describe("exact Close-out closings — the orders planned from October 2026 on", () => {
  it("sums any line's Done rows by the MO and item of the closing they were born from", () => {
    const ledgers = [{ id: 1, mo: "sf01/mo/1", item: "PNL" }, { id: 2, mo: null, item: "PNL" }];
    const closed = closeoutClosedByLedger([
      { ledgerId: 1, status: "Done", qty: 4 }, { ledgerId: 1, status: "Closed", qty: 2 }, { ledgerId: 1, status: "Pending", qty: 9 },
      { ledgerId: 2, status: "Done", qty: 5 }, // a closing with no MO is no order's
      { ledgerId: null, status: "Done", qty: 7 }, // a typed row is tied to nothing
    ], ledgers);
    expect(closed).toEqual(new Map([["SF01/MO/1", new Map([["PNL", 6]])]]));
  });

  it("starts with the October 2026 plan, by the plan that first brought the MO", () => {
    expect(CLOSEOUT_EXACT_FROM_LABEL).toBe("October 2026");
    expect(isCloseoutExactOrder(order("A", "BOM-A", "SO-1", "October 2026"))).toBe(true);
    expect(isCloseoutExactOrder(order("A", "BOM-A", "SO-1", "January 2027"))).toBe(true);
    expect(isCloseoutExactOrder(order("A", "BOM-A", "SO-1", "September 2026"))).toBe(false);
    // carried from September into October: still September's order
    expect(isCloseoutExactOrder({ source: "September 2026", months: "September 2026,October 2026" })).toBe(false);
    expect(isCloseoutExactOrder({ source: null, months: "" })).toBe(false);
  });

  it("credits each Done row to the MO it was recorded against, uncapped, and nothing else", () => {
    const orders = [order("OCT-1", "BOM-A", "SO-1", "October 2026", 4), order("OCT-2", "BOM-A", "SO-1", "October 2026", 4)];
    const ledgers = [{ id: 7, mo: "OCT-2", bom: "BOM-A", item: "TN" }, { id: 8, mo: "OCT-2", bom: "BOM-A", item: "TC" }, { id: 9, mo: "OCT-2", bom: "BOM-A", item: "TN" }];
    const entries = [
      entry({ id: 1, ledgerId: 7, qty: 3 }), entry({ id: 2, ledgerId: 8, qty: 2, product: "Top Cover" }),
      entry({ id: 3, ledgerId: 9, qty: 2 }), // over the plan: 5 of 4, shown as it is
      entry({ id: 4, ledgerId: 9, qty: 9, status: "MO to be close" }), // not closed in the ERP yet
      entry({ id: 5, qty: 50 }), // a project row with no MO: never spread onto an exact order
    ];
    const counts = exactCloseoutClosings(orders, entries, ledgers);
    expect(counts.get("OCT-2")).toEqual({ TN: 5, TC: 2 });
    expect(counts.has("OCT-1")).toBe(false);
  });

  it("goes up as soon as a row is moved to Done", () => {
    const orders = [order("OCT", "BOM-A", "SO-1", "October 2026", 10)];
    const ledgers = [{ id: 7, mo: "OCT", bom: "BOM-A", item: "TN" }];
    expect(exactCloseoutClosings(orders, [entry({ ledgerId: 7, status: "MO to be close" })], ledgers).size).toBe(0);
    expect(exactCloseoutClosings(orders, [entry({ ledgerId: 7, status: "Done" })], ledgers).get("OCT")?.TN).toBe(5);
  });

  it("leaves a component the order does not need, and never spreads a row with no closing onto an order", () => {
    const orders = [{ ...order("OCT", "BOM-A", "SO-1", "October 2026", 10), eligibleItems: ["TN" as const] }, order("NOV", "BOM-B", "SO-2", "November 2026", 10)];
    const ledgers = [{ id: 7, mo: "OCT", bom: "BOM-A", item: "CB" }];
    const counts = exactCloseoutClosings(orders, [entry({ id: 1, ledgerId: 7, product: "Cable Box" }), entry({ id: 2, soi: "SO-2", fgCode: "FB-022-BOM-B", qty: 3 })], ledgers);
    expect(counts.size).toBe(0);
  });

  it("counts only the transformers' rows: a panel's closing is the LV tracker's", () => {
    const ledgers = [{ id: 7, mo: "OCT", bom: "BOM-A", item: "TN" }];
    expect(exactCloseoutClosings([order("OCT")], [entry({ ledgerId: 7, line: "LV" })], ledgers).size).toBe(0);
  });
});

describe("withKeptClosings", () => {
  const row = (o: Partial<{ id: number; ledgerId: number | null; orderMo: string | null; orderItem: string | null }>) =>
    ({ id: 1, ledgerId: null, orderMo: null, orderItem: null, status: "Done", qty: 19, ...o });
  it("gives a kept row a stand-in closing on its order, so it is counted exactly", () => {
    const kept = withKeptClosings([row({ id: 7, orderMo: "PF01/MO/48646", orderItem: "CF" })], () => "12011E18M15");
    expect(kept.entries[0].ledgerId).toBe(-7);
    expect(kept.ledgers).toEqual([{ id: -7, mo: "PF01/MO/48646", bom: "12011E18M15", item: "CF" }]);
    expect(closeoutClosedByLedger(kept.entries, kept.ledgers).get("PF01/MO/48646")?.get("CF")).toBe(19);
  });
  it("leaves a linked row, and a row that names no order or item, as they are", () => {
    const rows = [row({ id: 1, ledgerId: 5, orderMo: "PF01/MO/1", orderItem: "TN" }), row({ id: 2 }), row({ id: 3, orderMo: "PF01/MO/1" })];
    const kept = withKeptClosings(rows);
    expect(kept.entries).toEqual(rows);
    expect(kept.ledgers).toEqual([]);
  });
});

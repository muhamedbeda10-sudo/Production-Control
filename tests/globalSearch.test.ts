import { describe, it, expect, vi, beforeEach } from "vitest";

// The orders' side of the search that opens from anywhere: the engine's plan orders of every line (#417: the old
// MasterOrder registry is not read), who gets an order's customer, and the codes counted.

const h = vi.hoisted(() => ({ orders: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ engineOrders: h.orders }));

import { searchRegistry } from "@/lib/server/globalSearch";

const row = (mo: string, extra: Partial<{ bom: string; customer: string | null; status: string; line: string }> = {}) =>
  ({ mo, bom: "14003E11M11", soi: "S01001", customer: "SEC", status: "open", line: "TR", ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  h.orders.mockResolvedValue([]);
});

describe("searchRegistry", () => {
  it("asks nothing for a text under two letters", async () => {
    expect(await searchRegistry(" 9 ", { customers: true })).toEqual({ orders: [], codes: [] });
    expect(h.orders).not.toHaveBeenCalled();
  });

  it("finds the plan orders that hold the text, each MO once", async () => {
    h.orders.mockResolvedValue([row("AB1"), row("ZAB1"), row("AB1"), row("CD2", { bom: "X" })]);
    const { orders } = await searchRegistry("ab1", { customers: true });
    expect(orders.map((o) => o.mo)).toEqual(["AB1", "ZAB1"]);
  });

  it("neither matches nor sends the customer for an account that may not read it", async () => {
    h.orders.mockResolvedValue([row("AB1", { bom: "Y" })]);
    expect((await searchRegistry("sec", { customers: false })).orders).toEqual([]);
    expect((await searchRegistry("ab1", { customers: false })).orders).toEqual([{ ...row("AB1", { bom: "Y" }), customer: null }]);
    expect((await searchRegistry("sec", { customers: true })).orders.map((o) => o.customer)).toEqual(["SEC"]);
  });

  it("counts the orders of each code by line and status, and caps the text", async () => {
    h.orders.mockResolvedValue([row("A"), row("B"), row("C", { status: "closed" }), row("D", { line: "LV" })]);
    const { codes } = await searchRegistry("14003e11", { customers: true });
    expect(codes).toEqual([
      { bom: "14003E11M11", line: "TR", status: "open", count: 2 },
      { bom: "14003E11M11", line: "TR", status: "closed", count: 1 },
      { bom: "14003E11M11", line: "LV", status: "open", count: 1 },
    ]);
    expect((await searchRegistry("x".repeat(200), { customers: true })).orders).toEqual([]);
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";

// The registry's side of the search that opens from anywhere: what it asks the
// database for, how it merges the two reads, and who gets an order's customer.

const h = vi.hoisted(() => ({ prisma: { masterOrder: { findMany: vi.fn(), groupBy: vi.fn() }, physicalStock: { findMany: vi.fn() }, moMaterialEntryLine: { groupBy: vi.fn() } } }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { searchRegistry } from "@/lib/server/globalSearch";

const row = (mo: string, customer: string | null = "SEC") => ({ mo, bom: "14003E11M11", soi: "S01001", customer, status: "open", line: "TR" });

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.masterOrder.findMany.mockResolvedValue([]);
  h.prisma.masterOrder.groupBy.mockResolvedValue([]);
  h.prisma.physicalStock.findMany.mockResolvedValue([]);
  h.prisma.moMaterialEntryLine.groupBy.mockResolvedValue([]);
});

describe("searchRegistry", () => {
  it("asks nothing for a text under two letters", async () => {
    expect(await searchRegistry(" 9 ", { customers: true })).toEqual({ orders: [], codes: [], materials: [] });
    expect(h.prisma.masterOrder.findMany).not.toHaveBeenCalled();
  });

  it("reads the orders that start with the text before the ones that hold it, each once", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValueOnce([row("AB1")]).mockResolvedValueOnce([row("ZAB1"), row("AB1")]);
    const { orders } = await searchRegistry("ab1", { customers: true });
    expect(orders.map((o) => o.mo)).toEqual(["AB1", "ZAB1"]);
    const [starts, holds] = h.prisma.masterOrder.findMany.mock.calls.map((c) => c[0].where.OR);
    expect(starts).toContainEqual({ mo: { startsWith: "ab1", mode: "insensitive" } });
    expect(holds).toContainEqual({ customer: { contains: "ab1", mode: "insensitive" } });
  });

  it("neither matches nor sends the customer for an account that may not read it", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([row("AB1", "SEC")]);
    const { orders } = await searchRegistry("sec", { customers: false });
    expect(orders).toEqual([{ ...row("AB1"), customer: null }]);
    for (const call of h.prisma.masterOrder.findMany.mock.calls) {
      expect(JSON.stringify(call[0].where)).not.toContain("customer");
    }
  });

  it("counts the orders of each code by line and status, and caps the text", async () => {
    h.prisma.masterOrder.groupBy.mockResolvedValue([{ bom: "14003E11M11", line: "TR", status: "closed", _count: { _all: 160 } }]);
    const { codes } = await searchRegistry("x".repeat(200), { customers: true });
    expect(codes).toEqual([{ bom: "14003E11M11", line: "TR", status: "closed", count: 160 }]);
    expect(h.prisma.masterOrder.groupBy.mock.calls[0][0].where.bom.contains).toHaveLength(60);
  });

  it("reads a material only from the screens the account sees", async () => {
    h.prisma.physicalStock.findMany.mockResolvedValue([{ code: "T-SSS-5MM", name: "Steel sheet 5 mm" }]);
    h.prisma.moMaterialEntryLine.groupBy.mockResolvedValue([{ code: "T-SSS-5MM", name: "Steel sheet 5 mm", _count: { _all: 12 } }]);
    expect((await searchRegistry("sheet 5", { customers: true })).materials).toEqual([]);
    expect(h.prisma.physicalStock.findMany).not.toHaveBeenCalled();
    expect(h.prisma.moMaterialEntryLine.groupBy).not.toHaveBeenCalled();

    const { materials } = await searchRegistry("sheet 5", { customers: true, material: true, physical: true });
    expect(materials).toEqual([
      { code: "T-SSS-5MM", name: "Steel sheet 5 mm", stock: true, entries: 0 },
      { code: "T-SSS-5MM", name: "Steel sheet 5 mm", stock: false, entries: 12 },
    ]);
    // the code as typed, or every word in the name; removed entries not counted
    const where = h.prisma.moMaterialEntryLine.groupBy.mock.calls[0][0].where;
    expect(where.entry).toEqual({ voidedAt: null });
    expect(where.OR[1].AND).toHaveLength(2);
  });
});

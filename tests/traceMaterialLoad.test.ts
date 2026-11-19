import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  usage: vi.fn(), orders: vi.fn(), handover: vi.fn(), group: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/line", () => ({ getActiveLine: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    materialUsage: { findMany: h.usage },
    masterOrder: { findMany: h.orders },
    handoverEntry: { findMany: h.handover, groupBy: h.group },
  },
}));
import { getTraceMaterial } from "@/lib/server/material";

const row = (over: Record<string, unknown>) => ({
  id: 1, month: "", bom: "B-1", mo: "SF01/MO/9", units: 10, partCode: "FB-022", partName: "TANK", materialCode: "T", material: "Steel",
  thicknessMm: 5, sheetSize: "1220*2440", sheetsPerUnit: 1, actualPerUnit: 1, actualPerUnitManual: false, sheetsUsed: 10, producedQty: null, parentMo: "",
  soi: "S1", mtr: "", weightKg: null, utilization: null, note: null, recordedBy: null, updatedAt: new Date("2026-10-01"), ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.handover.mockResolvedValue([]);
  // the part's line, made under the order it was nested for
  h.usage.mockResolvedValue([row({ parentMo: "PF01/MO/1" })]);
  h.orders.mockImplementation(async (a: { where: { soi?: unknown } }) =>
    a.where.soi ? [{ mo: "PF01/MO/1", soi: "S1", bom: "B-1" }] : [{ mo: "PF01/MO/1", soi: "S1", bom: "B-1", months: "October 2026", source: null, planQty: 10 }]);
});

it("reads only the registry rows that touch the order's lines, never the whole line", async () => {
  const m = await getTraceMaterial({ scope: "mo", mos: ["PF01/MO/1"], sois: ["S1"], bom: "B-1" });
  expect(m.lines.map((l) => [l.mo, l.orderMos, l.orderFrom, l.planMonths])).toEqual([["SF01/MO/9", ["PF01/MO/1"], "parent", ["October 2026"]]]);
  // the lines by the order's MO, the parts made under it, its SOI and its code
  expect(h.usage.mock.calls[0][0].where.OR).toEqual(expect.arrayContaining([
    { parentMo: { in: ["PF01/MO/1"], mode: "insensitive" } },
    { soi: { in: ["S1"], mode: "insensitive" } },
  ]));
  // the registry by the lines' keys, not every order of the line
  const registry = h.orders.mock.calls.map((c) => c[0]).find((a) => a.select.months);
  expect(registry.where.OR).toEqual(expect.arrayContaining([
    { mo: { in: ["SF01/MO/9", "PF01/MO/1"], mode: "insensitive" } },
    { soi: { in: ["S1"], mode: "insensitive" } },
    { bom: { in: ["B-1"], mode: "insensitive" } },
  ]));
  expect(registry.where).toMatchObject({ line: "TR" });
  // the transformers count no painted panels
  expect(h.group).not.toHaveBeenCalled();
});

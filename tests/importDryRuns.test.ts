import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// The importers' dry runs — what the assistant's import card shows: the same
// reading of the file and the same counts as the import itself, and nothing
// written. Against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = { physicalStock: { create: fn(), update: fn() } };
  return {
    tx,
    prisma: {
      $transaction: vi.fn(async (f: ((t: typeof tx) => Promise<unknown>) | Promise<unknown>[]) => (Array.isArray(f) ? Promise.all(f) : f(tx))),
      physicalStock: { findMany: fn(), deleteMany: fn(), createMany: fn(), update: fn() },
      planOrder: { count: fn(), deleteMany: fn(), createMany: fn() },
      planSchedule: { deleteMany: fn(), createMany: fn() },
      plan: { upsert: fn(), findMany: fn() },
      handoverEntry: { findMany: fn(), createMany: fn() },
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { importPhysicalStock } from "@/lib/server/physicalStock";

function sheet(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the stock sheet's dry run", () => {
  const file = sheet([["Product Code", "Name", "UOM", "Physical", "SF01 Stock In Close-out"], ["A1", "Sheet 2mm", "PC", 10, 12], ["B2", "Bolt", "PC", 5, 5], ["C3", "Paint", "L", 1, 1]]);

  beforeEach(() => {
    h.prisma.physicalStock.findMany.mockResolvedValue([
      { id: 1, code: "A1", name: "Sheet 2mm", uom: "PC", physical: 9, system: 12, sortOrder: 1 },
      { id: 2, code: "B2", name: "Bolt", uom: "PC", physical: 5, system: 5, sortOrder: 2 },
      { id: 4, code: "Z9", name: "Old", uom: "PC", physical: 0, system: 0, sortOrder: 4 },
    ]);
  });

  it("counts what the import would do and writes nothing", async () => {
    expect(await importPhysicalStock(file, "Sara", true, true)).toEqual({ ok: true, preview: true, added: 1, updated: 1, unchanged: 1, missing: 1, removed: 0, issues: [] });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.prisma.physicalStock.deleteMany).not.toHaveBeenCalled();
  });

  it("the import itself counts the same, and writes it", async () => {
    h.prisma.physicalStock.deleteMany.mockResolvedValue({ count: 1 });
    expect(await importPhysicalStock(file, "Sara", true)).toEqual({ ok: true, added: 1, updated: 1, unchanged: 1, missing: 1, removed: 1, issues: [] });
    // in bulk: one createMany for the new codes, the updates in one batch
    expect(h.prisma.physicalStock.createMany).toHaveBeenCalledWith({ data: [{ code: "C3", name: "Paint", uom: "L", physical: 1, system: 1, sortOrder: 3, updatedBy: "Sara" }], skipDuplicates: true });
    expect(h.prisma.physicalStock.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { name: "Sheet 2mm", uom: "PC", physical: 10, system: 12, sortOrder: 1, updatedBy: "Sara" } });
    expect(h.prisma.physicalStock.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [4] } } });
  });
});


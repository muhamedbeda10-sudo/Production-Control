import { beforeEach, describe, expect, it, vi } from "vitest";

// The Closed (Odoo) totals typed on "Edit order" (lib/server/odooClosed.ts):
// read as the Plan Tracker's Closed column reads them, and written onto the
// order's Close-out rows — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    tx: {
      handoverEntry: { findMany: fn() },
      closeoutEntry: { findMany: fn(), update: fn(), delete: fn(), create: fn() },
      closeoutNote: { create: fn() },
    },
    closedRawOf: fn(),
    splitDescendants: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/closeoutClosings", () => ({ closedRawOf: h.closedRawOf }));
vi.mock("@/lib/server/closeoutMirror", () => ({ splitDescendants: h.splitDescendants }));

import { readOdooLines, writeOdooTotals } from "@/lib/server/odooClosed";
import type { Prisma } from "@prisma/client";

const tx = h.tx as unknown as Prisma.TransactionClient;
const order = { mo: "PF01/MO/1", line: "TR", bom: "12011E16M13", planQty: 10, soi: "S-1", product: null, fgCode: null, kva: "1000", rating: null, forceItems: null, excludedItems: "AR,MB,CB", ospTN: 2 };
const panel = { ...order, mo: "LV/1", line: "LV", bom: "PNL-1", product: "MDB", fgCode: "FG-1", excludedItems: null, ospTN: 0 };
const closed = (figures: Record<string, number>) => h.closedRawOf.mockResolvedValue((mo: string, item: string) => figures[`${mo}|${item}`] ?? 0);

beforeEach(() => {
  vi.clearAllMocks();
  h.tx.handoverEntry.findMany.mockResolvedValue([]);
  h.tx.closeoutEntry.findMany.mockResolvedValue([]);
  h.splitDescendants.mockResolvedValue([]);
  closed({ "PF01/MO/1|TN": 3, "LV/1|PNL": 2 });
});

describe("readOdooLines", () => {
  it("a transformer: one figure per component it needs, against the order less what is bought outside", async () => {
    const lines = await readOdooLines(order);
    expect(lines.map((l) => l.item)).toEqual(["CF", "TC", "TN"]);
    expect(lines.find((l) => l.item === "TN")).toMatchObject({ label: "Tank", closed: 3, required: 8 });
    expect(h.closedRawOf).toHaveBeenCalledWith([order.mo], "TR");
  });

  it("a panel order: one figure, its parts' closings with its whole rows", async () => {
    closed({ "LV/1|PNL": 2, "LV/1|MB-DOOR": 1 });
    const [line, ...rest] = await readOdooLines(panel);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ item: "PNL", label: "MDB", required: 10 });
    expect(line.closed).toBeGreaterThanOrEqual(2);
    expect(h.closedRawOf).toHaveBeenCalledWith([panel.mo], "LV");
  });
});

describe("writeOdooTotals", () => {
  it("ticks the order's waiting rows Done, the oldest first, and types what no row holds — filed under the order", async () => {
    h.tx.handoverEntry.findMany.mockResolvedValue([{ id: 40 }]);
    h.tx.closeoutEntry.findMany
      .mockResolvedValueOnce([{ id: 11, qty: 2, status: "MO to be close" }]) // born of its closings
      .mockResolvedValueOnce([]); // typed on the tracker
    expect(await writeOdooTotals(tx, order, [{ item: "TN", base: 3, total: 8 }], "Sara")).toBe(1);
    expect(h.tx.closeoutEntry.update).toHaveBeenCalledWith({ where: { id: 11 }, data: expect.objectContaining({ status: "Done", recordedBy: "Sara", doneAt: expect.any(Date) }) });
    expect(h.tx.closeoutNote.create).toHaveBeenCalledWith({ data: expect.objectContaining({ entryId: 11, auto: true, text: "Marked Done from the Plan Tracker's Edit order by Sara — closed on the ERP." }) });
    const made = h.tx.closeoutEntry.create.mock.calls[0][0].data;
    expect(made).toMatchObject({ line: "TR", qty: 3, status: "Done", source: "tracker", ledgerId: null, orderMo: order.mo, orderItem: "TN", closeoutMo: "", soi: "S-1", product: "Tank", recordedBy: "Sara" });
    expect(made.doneAt).toBeInstanceOf(Date);
    expect(made.notes.create.text).toBe("Typed on the Plan Tracker's Edit order by Sara: closed 3 → 8.");
  });

  it("fewer closed: a correction below zero, the office's own rows untouched", async () => {
    expect(await writeOdooTotals(tx, order, [{ item: "TN", base: 3, total: 1 }], "Sara")).toBe(1);
    expect(h.tx.closeoutEntry.update).not.toHaveBeenCalled();
    expect(h.tx.closeoutEntry.create.mock.calls[0][0].data).toMatchObject({ qty: -2, status: "Done", source: "tracker", orderMo: order.mo, orderItem: "TN" });
  });

  it("a panel order's total is a whole number, typed under the panel", async () => {
    await expect(writeOdooTotals(tx, panel, [{ item: "PNL", base: 2, total: 2.5 }], null)).rejects.toThrow("MDB: enter a whole number.");
    expect(await writeOdooTotals(tx, panel, [{ item: "PNL", base: 2, total: 4 }], null)).toBe(1);
    expect(h.tx.closeoutEntry.create.mock.calls[0][0].data).toMatchObject({ line: "LV", qty: 2, orderItem: "PNL", product: "MDB", fgCode: "FG-1", fgGuessed: false });
  });

  it("refuses a figure that moved since the form read it, one above the order, and a component the order has not — writing nothing", async () => {
    await expect(writeOdooTotals(tx, order, [{ item: "TN", base: 2, total: 5 }], "Sara")).rejects.toThrow("Tank: the closed quantity is now 3, not the 2 on your screen — someone closed meanwhile. Reload and type it again.");
    await expect(writeOdooTotals(tx, order, [{ item: "TN", base: 3, total: 9 }], "Sara")).rejects.toThrow("Tank: 9 closed is more than the 8 required — raise the Required quantity first.");
    await expect(writeOdooTotals(tx, order, [{ item: "CB", base: 0, total: 1 }], "Sara")).rejects.toThrow("CB is not a component of PF01/MO/1 — reload and try again.");
    expect(h.tx.closeoutEntry.create).not.toHaveBeenCalled();
    expect(h.tx.closeoutEntry.update).not.toHaveBeenCalled();
  });

  it("plans against what the rows really add up to when a correction outlasted the row it corrected", async () => {
    // the office's Done row was opened again: the -2 typed against it is all that is left — shown as 0
    closed({ "PF01/MO/1|TN": -2 });
    expect((await readOdooLines(order)).find((l) => l.item === "TN")).toMatchObject({ closed: 0 });
    h.tx.closeoutEntry.findMany.mockResolvedValueOnce([{ id: 31, qty: -2, status: "Done" }]); // no closing of it left: only the typed rows are read
    expect(await writeOdooTotals(tx, order, [{ item: "TN", base: 0, total: 1 }], "Sara")).toBe(1);
    // the stale correction goes, and 1 is typed: the Done rows add up to the 1 typed
    expect(h.tx.closeoutEntry.delete).toHaveBeenCalledWith({ where: { id: 31 } });
    expect(h.tx.closeoutEntry.create.mock.calls[0][0].data).toMatchObject({ qty: 1, source: "tracker" });
  });

  it("an unchanged total writes nothing", async () => {
    expect(await writeOdooTotals(tx, order, [{ item: "TN", base: 3, total: 3 }], "Sara")).toBe(0);
    expect(h.tx.closeoutEntry.create).not.toHaveBeenCalled();
  });
});

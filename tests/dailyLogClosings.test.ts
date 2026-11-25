import { beforeEach, describe, expect, it, vi } from "vitest";

// The Daily log's "Closed (Odoo)" rows (lib/server/handover.ts —
// getRecentOdooClosings): every row closed on the ERP, of the line on screen,
// under the order and component it closes — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: { closeoutEntry: { findMany: fn(), findUnique: fn() }, handoverEntry: { findMany: fn() }, masterOrder: { findMany: fn() } },
    getActiveLine: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.getActiveLine, ledgerItemWhere: () => ({}) }));
vi.mock("@/lib/server/moMaterial", () => ({ pairMaterialStates: vi.fn() }));

import { getRecentOdooClosings } from "@/lib/server/handover";

const row = (o: Record<string, unknown>) => ({
  id: 1, ledgerId: null, splitFromId: null, orderMo: null, orderItem: null, qty: 4, status: "Done", date: new Date("2026-11-20T00:00:00.000Z"),
  doneAt: new Date("2026-11-24T10:00:00.000Z"), source: "delivered", recordedBy: "Sara", fgCode: "FB-022-12011E16M13", soi: null, product: "Tank", ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.getActiveLine.mockResolvedValue("TR");
  h.prisma.handoverEntry.findMany.mockResolvedValue([{ id: 40, mo: "PF01/MO/1", bom: "12011E16M13", item: "TN" }]);
  h.prisma.masterOrder.findMany.mockResolvedValue([{ mo: "PF01/MO/2", bom: "12011E18M15", soi: null }]);
});

describe("getRecentOdooClosings", () => {
  it("lists the line's Done rows under the order and component each closes, on the day it was closed", async () => {
    h.prisma.closeoutEntry.findMany.mockResolvedValue([
      row({ id: 7, ledgerId: 40 }),
      row({ id: 8, splitFromId: 7, qty: 1 }), // split off row 7: its root's closing
      row({ id: 9, source: "tracker", orderMo: "PF01/MO/2", orderItem: "CF", qty: -2 }), // a correction typed on Edit order
      row({ id: 10, source: "import", doneAt: null }), // an old row no order can be named for
      row({ id: 11, status: "MO to be close", ledgerId: 40 }), // not closed: the Closing page's
    ]);
    const out = await getRecentOdooClosings(50);
    expect(h.prisma.closeoutEntry.findMany.mock.calls[0][0]).toMatchObject({ where: { line: "TR" }, take: 50 });
    expect(out).toEqual([
      { id: 7, day: "2026-11-24", bom: "12011E16M13", mo: "PF01/MO/1", item: "TN", qty: 4, typed: false, by: "Sara" },
      { id: 8, day: "2026-11-24", bom: "12011E16M13", mo: "PF01/MO/1", item: "TN", qty: 1, typed: false, by: "Sara" },
      { id: 9, day: "2026-11-24", bom: "12011E18M15", mo: "PF01/MO/2", item: "CF", qty: -2, typed: true, by: "Sara" },
      { id: 10, day: "2026-11-20", bom: "12011E16M13", mo: null, item: "Tank", qty: 4, typed: false, by: "Sara" },
    ]);
  });
});

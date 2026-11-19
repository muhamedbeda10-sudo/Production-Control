import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ orders: vi.fn(), totals: vi.fn(), closeout: vi.fn(), ledgers: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { handoverEntry: { groupBy: h.totals, findMany: h.ledgers }, closeoutEntry: { findMany: h.closeout } } }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrders: h.orders }));
import { getMasterTracker, getTrackerSheet } from "@/lib/server/masterTracker";
const order = (mo: string, months: string) => ({ mo, bom: "BOM-A", soi: "SO-1", line: "TR", planQty: 3, kva: "1000", rating: "", excludedItems: "", months, status: "open", pendingPlanQty: null });
beforeEach(() => {
  vi.resetAllMocks(); h.totals.mockResolvedValue([]);
  h.ledgers.mockResolvedValue([{ id: 9, mo: "PLAN-MO", bom: "BOM-A", item: "TN" }]);
  h.closeout.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (where.ledgerId ? [{ id: 1, line: "TR", ledgerId: 9, status: "Done", qty: 7 }] : []));
});
it("counts an October 2026 order's Close-out closings exactly on the Plan Tracker screen, uncapped; an older order is not counted", async () => {
  h.orders.mockResolvedValue([order("PLAN-MO", "October 2026"), order("OLD-MO", "August 2026")]);
  const sheet = await getTrackerSheet();
  expect(sheet[0].closeoutExact).toBe(true); expect(sheet[0].items.TN.closeoutClosed).toBe(7); expect(sheet[0].items.TC.closeoutClosed).toBe(0);
  // the ERP's closings are not output: Delivered and the progress stay the floor's
  expect(sheet[0].items.TN.delivered).toBe(0); expect(sheet[0].complete).toBe(0);
  expect(sheet[1].closeoutExact).toBe(false);
  // only the counted order's closings are read — never the whole log
  expect(h.ledgers).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ mo: { in: ["PLAN-MO"] } }) }));
  expect(h.closeout).toHaveBeenCalledWith(expect.objectContaining({ where: { line: "TR", ledgerId: { in: [9] } } }));
});
it("leaves the Close-out log alone for the sheet's other readers (the assistant, the ETA, the trace)", async () => {
  h.orders.mockResolvedValue([order("PLAN-MO", "October 2026")]);
  const rows = await getMasterTracker();
  expect(rows[0].closeoutExact).toBeUndefined(); expect(rows[0].items.TN.closeoutClosed).toBeUndefined();
  expect(h.closeout).not.toHaveBeenCalled();
});

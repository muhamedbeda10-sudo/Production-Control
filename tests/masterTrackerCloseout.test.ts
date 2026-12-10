import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ orders: vi.fn(), totals: vi.fn(), closeout: vi.fn(), ledgers: vi.fn(), baseline: vi.fn(), run: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  handoverEntry: { groupBy: h.totals, findMany: h.ledgers }, closeoutEntry: { findMany: h.closeout, findUnique: vi.fn() },
  closedBaseline: { findMany: h.baseline }, closedBaselineRun: { findUnique: h.run },
} }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrders: h.orders }));
import { getMasterTracker, getTrackerSheet } from "@/lib/server/masterTracker";
const order = (mo: string, months: string) => ({ mo, bom: "BOM-A", soi: "SO-1", line: "TR", planQty: 30, kva: "1000", rating: "", excludedItems: "", months, status: "open", pendingPlanQty: null });
const SINCE = new Date("2026-11-21T12:00:00Z");
beforeEach(() => {
  vi.resetAllMocks(); h.totals.mockResolvedValue([]);
  h.run.mockResolvedValue({ takenAt: SINCE });
  h.baseline.mockResolvedValue([{ mo: "PLAN-MO", item: "TN", qty: 5 }, { mo: "OLD-MO", item: "TC", qty: 2 }]);
  h.ledgers.mockResolvedValue([{ id: 9, mo: "PLAN-MO", item: "TN" }]);
  h.closeout.mockResolvedValue([
    { id: 1, ledgerId: null, splitFromId: null, orderMo: "PLAN-MO", orderItem: "TN", status: "Done", qty: 7, doneAt: new Date("2026-11-24"), createdAt: new Date("2026-11-02") },
    // born from an old Daily log closing and naming no order: not read since 10-12 (LOG-2), it counts nowhere
    { id: 2, ledgerId: 9, splitFromId: null, orderMo: null, orderItem: null, status: "Done", qty: 3, doneAt: new Date("2026-11-24"), createdAt: new Date("2026-11-02") },
  ]);
});
it("reads Closed as each order's Delivered baseline plus the Close-out rows ticked Done since — any plan month", async () => {
  h.orders.mockResolvedValue([order("PLAN-MO", "October 2026"), order("OLD-MO", "August 2026")]);
  const sheet = await getTrackerSheet();
  expect(sheet[0].items.TN.closeoutClosed).toBe(12); expect(sheet[0].items.TC.closeoutClosed).toBe(0);
  // an order planned before October 2026 reads its baseline too
  expect(sheet[1].items.TC.closeoutClosed).toBe(2);
  // Closed is not output: Delivered and the progress stay the floor's
  expect(sheet[0].items.TN.delivered).toBe(0); expect(sheet[0].complete).toBe(0);
  // only the rows ticked Done since the baseline are read — never the whole log
  expect(h.closeout).toHaveBeenCalledWith(expect.objectContaining({ where: { line: "TR", OR: [{ doneAt: { gte: SINCE } }, { doneAt: null, createdAt: { gte: SINCE } }] } }));
  expect(h.ledgers).not.toHaveBeenCalled();
  expect(h.baseline).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { in: ["PLAN-MO", "OLD-MO"] } } }));
});
it("leaves the Closing page alone for the sheet's other readers (the assistant, the ETA, the trace)", async () => {
  h.orders.mockResolvedValue([order("PLAN-MO", "October 2026")]);
  const rows = await getMasterTracker();
  expect(rows[0].items.TN.closeoutClosed).toBeUndefined();
  expect(h.closeout).not.toHaveBeenCalled(); expect(h.baseline).not.toHaveBeenCalled();
});

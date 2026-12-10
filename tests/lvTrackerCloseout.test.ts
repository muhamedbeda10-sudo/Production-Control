import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ orders: vi.fn(), sums: vi.fn(), ledgers: vi.fn(), closeout: vi.fn(), baseline: vi.fn(), run: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  handoverEntry: { groupBy: h.sums, findMany: h.ledgers }, closeoutEntry: { findMany: h.closeout, findUnique: vi.fn() },
  closedBaseline: { findMany: h.baseline }, closedBaselineRun: { findUnique: h.run },
} }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrdersOf: h.orders }));
import { getLvTracker, getLvTrackerWithCloseout } from "@/lib/server/lvTracker";

const order = (mo: string, months: string) => ({
  mo, bom: `PNL-${mo}`, soi: null, urgent: false, customer: null, product: "USS", family: "", fgCode: null, secItem: null, ospEncloser: 0,
  remarks: null, materialsRemarks: null, planQty: 10, status: "open", priority: false, months, source: months,
  holdAt: null, holdNote: null, holdBy: null,
});
const SINCE = new Date("2026-11-21T12:00:00Z");
const row = (id: number, status: string, qty: number) => ({ id, ledgerId: 5, splitFromId: null, orderMo: "SF01/MO/1", orderItem: "PNL", status, qty, doneAt: status === "Done" ? new Date("2026-11-23") : null, createdAt: new Date("2026-11-22") });

beforeEach(() => {
  vi.resetAllMocks();
  h.sums.mockResolvedValue([]);
  h.run.mockResolvedValue({ takenAt: SINCE });
  h.baseline.mockResolvedValue([{ mo: "SF01/MO/2", item: "PNL", qty: 3 }]);
  h.ledgers.mockResolvedValue([{ id: 5, mo: "SF01/MO/1", item: "PNL" }]);
  h.closeout.mockResolvedValue([row(1, "Done", 6), row(2, "Cancelled", 4)]);
});

it("reads a panel order's Closed as its Delivered baseline plus the rows of its own painting ticked Done since", async () => {
  h.orders.mockResolvedValue([order("SF01/MO/1", "October 2026"), order("SF01/MO/2", "September 2026")]);
  const rows = await getLvTrackerWithCloseout();
  expect(rows[0].closeoutClosed).toBe(6);
  expect(rows[1].closeoutClosed).toBe(3);
  expect(h.closeout).toHaveBeenCalledWith(expect.objectContaining({ where: { line: "LV", OR: [{ doneAt: { gte: SINCE } }, { doneAt: null, createdAt: { gte: SINCE } }] } }));
});

it("leaves the ERP log alone for the screens that never show it (the Floor, the KPIs, the dashboards)", async () => {
  h.orders.mockResolvedValue([order("SF01/MO/1", "October 2026")]);
  const rows = await getLvTracker();
  expect(rows[0].closeoutClosed).toBeUndefined();
  expect(h.closeout).not.toHaveBeenCalled();
});

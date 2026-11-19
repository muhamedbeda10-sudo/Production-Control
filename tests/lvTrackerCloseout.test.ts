import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ orders: vi.fn(), sums: vi.fn(), ledgers: vi.fn(), closeout: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { handoverEntry: { groupBy: h.sums, findMany: h.ledgers }, closeoutEntry: { findMany: h.closeout } } }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrdersOf: h.orders }));
import { getLvTracker, getLvTrackerWithCloseout } from "@/lib/server/lvTracker";

const order = (mo: string, months: string) => ({
  mo, bom: `PNL-${mo}`, soi: null, urgent: false, customer: null, product: "USS", family: "", fgCode: null, secItem: null, ospEncloser: 0,
  remarks: null, materialsRemarks: null, planQty: 10, status: "open", priority: false, months, source: months,
  holdAt: null, holdNote: null, holdBy: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.sums.mockResolvedValue([]);
  h.ledgers.mockResolvedValue([{ id: 5, mo: "SF01/MO/1", bom: "PNL-SF01/MO/1", item: "PNL" }]);
  h.closeout.mockResolvedValue([{ id: 1, ledgerId: 5, status: "Done", qty: 6 }, { id: 2, ledgerId: 5, status: "Cancelled", qty: 4 }]);
});

it("counts a panel order's Close-out closings from October 2026 on, born from its own painting; older orders are not counted", async () => {
  h.orders.mockResolvedValue([order("SF01/MO/1", "October 2026"), order("SF01/MO/2", "September 2026")]);
  const rows = await getLvTrackerWithCloseout();
  expect(rows[0].closeoutClosed).toBe(6);
  expect(rows[1].closeoutClosed).toBeNull();
  expect(h.ledgers).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { in: ["SF01/MO/1"] }, OR: [{ dept: "Painting" }, { dept: "ShotBlast", item: { in: ["CF"] } }] } }));
  expect(h.closeout).toHaveBeenCalledWith(expect.objectContaining({ where: { line: "LV", ledgerId: { in: [5] } } }));
});

it("leaves the ERP log alone for the screens that never show it (the Floor, the KPIs, the dashboards)", async () => {
  h.orders.mockResolvedValue([order("SF01/MO/1", "October 2026")]);
  const rows = await getLvTracker();
  expect(rows[0].closeoutClosed).toBeUndefined();
  expect(h.closeout).not.toHaveBeenCalled();
});

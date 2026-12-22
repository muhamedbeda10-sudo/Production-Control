import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ guard: vi.fn(), line: vi.fn(), withLine: vi.fn(), tr: vi.fn(), lv: vi.fn(), order: vi.fn(), me: vi.fn(), can: vi.fn(), active: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ guardTab: h.guard, getCurrentUser: h.me, hiddenTabsOf: (u: { hiddenTabs?: string } | null) => new Set((u?.hiddenTabs ?? "").split(",").filter(Boolean)) }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line, withLine: h.withLine }));
vi.mock("@/lib/server/trace", () => ({ getTrace: h.tr }));
vi.mock("@/lib/server/lvTrace", () => ({ getLvTrace: h.lv }));
vi.mock("@/lib/server/partsMap", () => ({ bomHasPartsMap: async () => true }));
// an order's line comes from the Plan Tracker's orders (the engine's plans, audit fix 1; the old registry is not read, #417)
vi.mock("@/lib/server/tracking", () => ({ engineOrders: async () => { const r = await h.order(); return r ? [{ mo: "LV-A", line: r.line }] : []; } }));
vi.mock("@/components/LvTraceView", () => ({ LvTraceView: () => null }));
vi.mock("@/components/TraceView", () => ({ TraceView: () => null }));
vi.mock("@/lib/server/access", () => ({ userCan: h.can }));
vi.mock("@/lib/server/bomMap", () => ({ engineActiveBoms: h.active }));
vi.mock("@/components/BomMap", () => ({ ActiveBomsList: () => null }));
vi.mock("@/components/TraceSearch", () => ({ TraceSearch: () => null }));
vi.mock("@/lib/server/oneOrder", () => ({ oneOrder: async () => null }));
vi.mock("@/lib/server/pageDay", () => ({ pageDay: async () => ({ day: "2026-12-08", shift: "full", days: ["2026-12-08"], newest: "2026-12-08", today: "2026-12-09", picked: false }) }));
vi.mock("@/lib/server/delays", () => ({ delaysView: async () => ({ rows: [] }) }));
vi.mock("@/components/flow/DayBar", () => ({ DayBar: () => null }));
vi.mock("@/components/ui", () => ({ PageHeader: () => null }));
import TracePage from "@/app/trace/page";
beforeEach(() => {
  vi.resetAllMocks();
  h.line.mockResolvedValue("TR");
  h.withLine.mockImplementation((_line, run) => run());
  h.tr.mockResolvedValue({ exists: true, closeout: [], members: [{ mo: "MO-1", soi: "S1" }], bom: "B-1", scope: "bom" });
  h.lv.mockResolvedValue({ exists: true, progress: { whole: { required: 1, paint: 0, delivered: 0 } }, members: [], bom: "B-1", scope: "bom" });
  h.order.mockResolvedValue(null);
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "" });
  h.can.mockReturnValue(true);
  h.active.mockResolvedValue({ boms: [], month: "December 2026", countedTo: "2026-12-11" });
});
it("opens the cited panel record even when the screen is on the transformers", async () => {
  await TracePage({ searchParams: Promise.resolve({ mo: "LV-A", line: "LV" }) });
  expect(h.guard).toHaveBeenCalledWith("/trace");
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
  expect(h.lv).toHaveBeenCalledWith({ mo: "LV-A", bom: "" }, "LV", "2026-12-08");
  expect(h.tr).not.toHaveBeenCalled();
});
it("opens an order on its own line when the link names none", async () => {
  h.order.mockResolvedValue({ line: "LV" });
  await TracePage({ searchParams: Promise.resolve({ mo: "LV-A" }) });
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
  expect(h.line).not.toHaveBeenCalled();
});
it("trusts the order's own line over the one the link named", async () => {
  h.order.mockResolvedValue({ line: "LV" });
  await TracePage({ searchParams: Promise.resolve({ mo: "LV-A", line: "TR" }) });
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
});
it("reads a code's line off the link, without looking for an order", async () => {
  await TracePage({ searchParams: Promise.resolve({ bom: "B-1", line: "LV" }) });
  expect(h.order).not.toHaveBeenCalled();
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
});
it("uses the line on screen when neither the link nor an order names one", async () => {
  h.line.mockResolvedValue("LV");
  await TracePage({ searchParams: Promise.resolve({ mo: "LV-A", line: "invalid" }) });
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
});
it("checks access before loading either line", async () => {
  h.guard.mockRejectedValue(Error("Hidden"));
  await expect(TracePage({ searchParams: Promise.resolve({ mo: "LV-A", line: "LV" }) })).rejects.toThrow("Hidden");
  expect(h.lv).not.toHaveBeenCalled();
  expect(h.tr).not.toHaveBeenCalled();
});
it("opens on the line's active BoMs when no code is named, only for whom sees the line (ADR 0065)", async () => {
  await TracePage({ searchParams: Promise.resolve({ line: "MB" }) });
  expect(h.can).toHaveBeenCalledWith(expect.anything(), "tracker.read", "MB");
  expect(h.active).toHaveBeenCalledWith("MB");
  h.active.mockClear(); h.can.mockReturnValue(false);
  await TracePage({ searchParams: Promise.resolve({ line: "LV" }) });
  expect(h.active).not.toHaveBeenCalled();
});

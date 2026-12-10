import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ guard: vi.fn(), line: vi.fn(), withLine: vi.fn(), tr: vi.fn(), lv: vi.fn(), order: vi.fn(), me: vi.fn(), material: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ guardTab: h.guard, getCurrentUser: h.me, hiddenTabsOf: (u: { hiddenTabs?: string } | null) => new Set((u?.hiddenTabs ?? "").split(",").filter(Boolean)) }));
vi.mock("@/components/TraceMaterial", () => ({ TraceMoMaterial: () => null }));
vi.mock("@/lib/server/moMaterial", () => ({ getMoMaterial: h.material }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line, withLine: h.withLine }));
vi.mock("@/lib/server/trace", () => ({ getTrace: h.tr }));
vi.mock("@/lib/db", () => ({ prisma: { masterOrder: { findUnique: h.order } } }));
vi.mock("@/lib/server/lvTrace", () => ({ getLvTrace: h.lv }));
vi.mock("@/lib/server/partsMap", () => ({ bomHasPartsMap: async () => true }));
// an order's line comes from the Plan Tracker's orders (the engine's plans, audit fix 1) — here the same mock as the old registry
vi.mock("@/lib/server/tracking", () => ({ engineOrders: async () => { const r = await h.order(); return r ? [{ mo: "LV-A", line: r.line }] : []; } }));
vi.mock("@/components/LvTraceView", () => ({ LvTraceView: () => null }));
vi.mock("@/components/TraceView", () => ({ TraceView: () => null }));
vi.mock("@/components/TraceSearch", () => ({ TraceSearch: () => null }));
vi.mock("@/components/ui", () => ({ PageHeader: () => null }));
import TracePage from "@/app/trace/page";
beforeEach(() => {
  vi.resetAllMocks();
  h.line.mockResolvedValue("TR");
  h.withLine.mockImplementation((_line, run) => run());
  h.tr.mockResolvedValue({ exists: true, members: [{ mo: "MO-1", soi: "S1" }], bom: "B-1", scope: "bom" });
  h.lv.mockResolvedValue({ exists: true, members: [], bom: "B-1", scope: "bom" });
  h.order.mockResolvedValue(null);
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "" });
  h.material.mockResolvedValue({ bom: "", soi: null, unknown: [], items: [] });
});
it("opens the cited panel record even when the screen is on the transformers", async () => {
  await TracePage({ searchParams: Promise.resolve({ mo: "LV-A", line: "LV" }) });
  expect(h.guard).toHaveBeenCalledWith("/trace");
  expect(h.withLine).toHaveBeenCalledWith("LV", expect.any(Function));
  expect(h.lv).toHaveBeenCalledWith({ mo: "LV-A", bom: "" }, "LV");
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
/** The material the page hands TraceView: streamed in its own Suspense (#291), so it is read when it renders. */
type Section = ReactElement<{ mos: string[]; label: string }>;
const materialOf = (page: unknown) => (page as ReactElement<{ material: ReactElement<{ children: Section }> | null }>).props.material;
it("reads a transformer code's material by its orders' MOs, streamed beside the trace", async () => {
  const page = await TracePage({ searchParams: Promise.resolve({ bom: "B-1", line: "TR" }) });
  expect(h.material).not.toHaveBeenCalled(); // the trace does not wait for it
  const section = materialOf(page)!.props.children;
  await (section.type as (p: Section["props"]) => Promise<unknown>)(section.props);
  expect(h.material).toHaveBeenCalledWith(["MO-1"], expect.anything());
});
it("reads no material on a panel's trace — the panels consume as their BOM says", async () => {
  await TracePage({ searchParams: Promise.resolve({ bom: "B-1", line: "LV" }) });
  expect(h.lv).toHaveBeenCalled();
  expect(h.material).not.toHaveBeenCalled();
});
it("leaves the material out for whoever cannot open the MATERIAL tab", async () => {
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "material" });
  const page = await TracePage({ searchParams: Promise.resolve({ bom: "B-1", line: "TR" }) });
  expect(materialOf(page)).toBeNull();
  expect(h.material).not.toHaveBeenCalled();
});

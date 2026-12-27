import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ guard: vi.fn(), line: vi.fn(), page: vi.fn(), order: vi.fn(), me: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ guardTab: h.guard, getCurrentUser: h.me, hiddenTabsOf: (u: { hiddenTabs?: string } | null) => new Set((u?.hiddenTabs ?? "").split(",").filter(Boolean)) }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line }));
vi.mock("@/lib/server/orderPage", () => ({ orderPage: h.page }));
// an order's line comes from the engine's plans (audit fix 1; the old registry is not read, #417)
vi.mock("@/lib/server/tracking", () => ({ orderNamed: async () => { const r = await h.order(); return r ? { mo: "LV-A", line: r.line } : null; } }));
vi.mock("@/lib/server/access", () => ({ userCan: h.can }));
vi.mock("@/lib/server/pageDay", () => ({ pageDay: async () => ({ day: "2026-12-08", shift: "full", days: ["2026-12-08"], newest: "2026-12-08", today: "2026-12-09", picked: false }) }));
vi.mock("@/components/pages/DayShift", () => ({ DayShift: () => null }));
vi.mock("@/components/pages/NewCounts", () => ({ NewCounts: () => null }));
vi.mock("@/components/pages/OneOrderPage", () => ({ OneOrderPage: () => null }));
vi.mock("@/components/pages/kit", () => ({ Empty: () => null, Link: () => null, Loading: () => null, Page: () => null, PageHead: () => null }));
import TracePage from "@/app/(app)/trace/page";
const open = (sp: Record<string, string>) => TracePage({ searchParams: Promise.resolve(sp) });
const read = (line: string, of: { mo?: string; bom?: string }) => expect(h.page).toHaveBeenCalledWith(line, of, "2026-12-08", { closeout: true });
beforeEach(() => {
  vi.resetAllMocks();
  h.line.mockResolvedValue("TR");
  h.page.mockResolvedValue({ page: {}, later: null });
  h.order.mockResolvedValue(null);
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "" });
  h.can.mockReturnValue(true);
});
it("opens the cited panel record even when the screen is on the transformers", async () => {
  await open({ mo: "LV-A", line: "LV" });
  expect(h.guard).toHaveBeenCalledWith("/trace");
  read("LV", { mo: "LV-A" });
});
it("opens an order on its own line when the link names none", async () => {
  h.order.mockResolvedValue({ line: "LV" });
  await open({ mo: "LV-A" });
  read("LV", { mo: "LV-A" });
  expect(h.line).not.toHaveBeenCalled();
});
it("trusts the order's own line over the one the link named", async () => {
  h.order.mockResolvedValue({ line: "LV" });
  await open({ mo: "LV-A", line: "TR" });
  read("LV", { mo: "LV-A" });
});
it("reads a code's line off the link, without looking for an order", async () => {
  await open({ bom: "B-1", line: "LV" });
  expect(h.order).not.toHaveBeenCalled();
  read("LV", { bom: "B-1" });
});
it("uses the line on screen when neither the link nor an order names one", async () => {
  h.line.mockResolvedValue("LV");
  await open({ mo: "LV-A", line: "invalid" });
  read("LV", { mo: "LV-A" });
});
it("checks access before loading either line", async () => {
  h.guard.mockRejectedValue(Error("Hidden"));
  await expect(open({ mo: "LV-A", line: "LV" })).rejects.toThrow("Hidden");
  expect(h.page).not.toHaveBeenCalled();
});
it("sends an address with no order or code to the line's orders, one group a BoM", async () => {
  await expect(open({ line: "MB" })).rejects.toMatchObject({ digest: expect.stringContaining("/orders?line=MB&view=order&by=bom") });
});

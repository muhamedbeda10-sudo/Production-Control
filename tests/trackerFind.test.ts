import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ me: vi.fn(), line: vi.fn(), order: vi.fn(), count: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirect:${to}`); }) }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, hiddenTabsOf: (u: { hiddenTabs?: string } | null) => new Set((u?.hiddenTabs ?? "").split(",").filter(Boolean)) }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line }));
vi.mock("@/lib/db", () => ({ prisma: { masterOrder: { findUnique: h.order, count: h.count } } }));
vi.mock("@/components/TrackerFind", () => ({ TrackerFind: () => null }));
import TrackerFindPage from "@/app/tracker/find/page";

const open = (sp: { mo?: string; bom?: string; line?: string }) => TrackerFindPage({ searchParams: Promise.resolve(sp) });
const props = async (sp: { mo?: string; bom?: string; line?: string }) => (await open(sp)).props;

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "" });
  h.line.mockResolvedValue("TR");
  h.order.mockResolvedValue({ line: "TR", status: "open" });
  h.count.mockResolvedValue(0);
});

it("opens an order on the Plan Tracker of its own line, whatever the link named", async () => {
  h.order.mockResolvedValue({ line: "LV", status: "open" });
  expect(await props({ mo: "LV-A", line: "TR" })).toEqual({ line: "LV", text: "LV-A", closed: false });
  expect(h.line).not.toHaveBeenCalled();
});

it("asks for the closed orders when the order is closed", async () => {
  h.order.mockResolvedValue({ line: "TR", status: "closed" });
  expect(await props({ mo: "MO-1" })).toEqual({ line: "TR", text: "MO-1", closed: true });
});

it("opens a code on the link's line: its open orders, or the closed ones when none is open", async () => {
  h.count.mockResolvedValueOnce(2);
  expect(await props({ bom: "B-1", line: "LV" })).toEqual({ line: "LV", text: "B-1", closed: false });
  expect(h.count).toHaveBeenCalledTimes(1);
  expect(h.count).toHaveBeenCalledWith({ where: { bom: "B-1", line: "LV", status: { not: "closed" } } });
  expect(h.order).not.toHaveBeenCalled();
  h.count.mockResolvedValueOnce(0).mockResolvedValueOnce(3);
  expect(await props({ bom: "B-1" })).toEqual({ line: "TR", text: "B-1", closed: true });
});

it("sends what the tracker has no row of to its trace", async () => {
  h.order.mockResolvedValue(null);
  await expect(open({ mo: "LOG-ONLY", line: "LV" })).rejects.toThrow("redirect:/trace?mo=LOG-ONLY&line=LV");
  await expect(open({ bom: "NO-ORDER", line: "TR" })).rejects.toThrow("redirect:/trace?bom=NO-ORDER&line=TR");
});

it("sends an account that does not see the tracker to the trace", async () => {
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "tracker" });
  await expect(open({ mo: "MO-1" })).rejects.toThrow("redirect:/trace?mo=MO-1&line=TR");
});

it("reads nothing for a visitor who is not signed in", async () => {
  h.me.mockResolvedValue(null);
  await expect(open({ mo: "MO-1" })).rejects.toThrow("redirect:/login");
  expect(h.order).not.toHaveBeenCalled();
});

it("opens the tracker itself when the link names nothing", async () => {
  await expect(open({})).rejects.toThrow("redirect:/tracker");
});

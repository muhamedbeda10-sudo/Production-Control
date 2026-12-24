import { beforeEach, expect, it, vi } from "vitest";

// the orders are the Plan Tracker's own: the engine's plans (09-12, audit fix 1)
type O = { line: "TR" | "LV"; mo: string; bom: string; soi: string | null; status: string };
const h = vi.hoisted(() => ({ me: vi.fn(), line: vi.fn(), orders: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirect:${to}`); }) }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, hiddenTabsOf: (u: { hiddenTabs?: string } | null) => new Set((u?.hiddenTabs ?? "").split(",").filter(Boolean)) }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line }));
vi.mock("@/lib/server/tracking", () => ({ engineOrders: h.orders }));
import TrackerFindPage from "@/app/(app)/orders/find/page";

const open = (sp: { mo?: string; bom?: string; soi?: string; line?: string }) => TrackerFindPage({ searchParams: Promise.resolve(sp) });
// the tracker it lands on, searched (the search is in the tracker's address)
const props = async (sp: { mo?: string; bom?: string; soi?: string; line?: string }) => {
  const to = await open(sp).then(() => "", (e: Error) => e.message.replace("redirect:", ""));
  const u = new URL(to, "http://app");
  expect(u.pathname).toBe("/orders");
  return { line: u.searchParams.get("line"), text: u.searchParams.get("find"), closed: u.searchParams.get("closed") === "1" };
};
const o = (mo: string, line: "TR" | "LV", status = "open", bom = "B-1", soi: string | null = null): O => ({ mo, line, status, bom, soi });

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "" });
  h.line.mockResolvedValue("TR");
  h.orders.mockResolvedValue([]);
});

it("opens an order on the Plan Tracker of its own line, whatever the link named", async () => {
  h.orders.mockResolvedValue([o("LV-A", "LV")]);
  expect(await props({ mo: "lv-a", line: "TR" })).toEqual({ line: "LV", text: "lv-a", closed: false });
  expect(h.line).not.toHaveBeenCalled();
});

it("asks for the closed orders when the order is closed", async () => {
  h.orders.mockResolvedValue([o("MO-1", "TR", "closed")]);
  expect(await props({ mo: "MO-1" })).toEqual({ line: "TR", text: "MO-1", closed: true });
});

it("opens a code on the link's line: its open orders, or the closed ones when none is open", async () => {
  h.orders.mockResolvedValue([o("A", "LV"), o("B", "LV"), o("C", "TR", "closed")]);
  expect(await props({ bom: "B-1", line: "LV" })).toEqual({ line: "LV", text: "B-1", closed: false });
  expect(await props({ bom: "B-1" })).toEqual({ line: "TR", text: "B-1", closed: true });
});

it("sends what the tracker has no row of to its trace", async () => {
  await expect(open({ mo: "LOG-ONLY", line: "LV" })).rejects.toThrow("redirect:/trace?mo=LOG-ONLY&line=LV");
  await expect(open({ bom: "NO-ORDER", line: "TR" })).rejects.toThrow("redirect:/trace?bom=NO-ORDER&line=TR");
});

it("sends an account that does not see the tracker to the trace", async () => {
  h.orders.mockResolvedValue([o("MO-1", "TR")]);
  h.me.mockResolvedValue({ id: 1, hiddenTabs: "tracker" });
  await expect(open({ mo: "MO-1" })).rejects.toThrow("redirect:/trace?mo=MO-1&line=TR");
});

it("reads nothing for a visitor who is not signed in", async () => {
  h.me.mockResolvedValue(null);
  await expect(open({ mo: "MO-1" })).rejects.toThrow("redirect:/login");
  expect(h.orders).not.toHaveBeenCalled();
});

it("opens the tracker itself when the link names nothing", async () => {
  await expect(open({})).rejects.toThrow("redirect:/orders");
});

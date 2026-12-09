import { beforeEach, describe, expect, it, vi } from "vitest";

// get_orders reads the orders as the Plan Tracker shows them: the tracking engine's plans since D208, the older
// loaders only while nothing is recorded in the app yet.

const h = vi.hoisted(() => ({ engine: vi.fn(), lv: vi.fn(), tr: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ engineTracker: h.engine }));
vi.mock("@/lib/server/line", () => ({ withLine: (_l: string, f: () => unknown) => f() }));
vi.mock("@/lib/server/masterTracker", () => ({ getMasterTracker: h.tr }));
vi.mock("@/lib/server/lvTracker", () => ({ getLvTracker: h.lv }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getOrders } from "@/lib/server/ai/tools/tracker";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-12-09T08:00:00Z"), todayISO: "2026-12-09", conversationId: 1 };
const lvRow = (mo: string, done: number) => ({
  mo, bom: "FG-LV-B-DMB-000002", soi: "S1", product: "DMB", status: "Open", hold: { onHold: false }, priority: null,
  state: { required: 100, punch: done, bend: 0, paint: 0, delivered: 0 }, complete: 0, remaining: 100, months: ["Dec"],
});
const mos = async () => JSON.parse((await getOrders.run({ bom: "FG-LV-B-DMB-000002", line: "LV" }, ctx)).text).map((r: { mo: string; done: { punching: number } }) => [r.mo, r.done.punching]);

beforeEach(() => vi.clearAllMocks());

describe("get_orders", () => {
  it("takes the engine's rows, as the Plan Tracker shows them", async () => {
    h.engine.mockResolvedValue({ tr: [], lv: [lvRow("MO-E", 40)] });
    h.lv.mockResolvedValue([lvRow("MO-OLD", 5)]);
    expect(await mos()).toEqual([["MO-E", 40]]);
    expect(h.lv).not.toHaveBeenCalled();
  });

  it("falls back to the older loader while nothing is recorded in the app, or when the engine fails", async () => {
    h.lv.mockResolvedValue([lvRow("MO-OLD", 5)]);
    h.engine.mockResolvedValue(null);
    expect(await mos()).toEqual([["MO-OLD", 5]]);
    h.engine.mockRejectedValue(new Error("bad stored row"));
    expect(await mos()).toEqual([["MO-OLD", 5]]);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

// get_orders reads the orders as the Plan Tracker shows them: the tracking engine's plans since D208.

const h = vi.hoisted(() => ({ engine: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ engineTracker: h.engine }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getOrders } from "@/lib/server/ai/tools/tracker";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-12-09T08:00:00Z"), todayISO: "2026-12-09" };
const lvRow = (mo: string, done: number) => ({
  mo, bom: "FG-LV-B-DMB-000002", soi: "S1", product: "DMB", status: "Open", hold: { onHold: false }, priority: null,
  state: { required: 100, punch: done, bend: 0, paint: 0, delivered: 0 }, complete: 0, remaining: 100, months: ["Dec"],
});
const mos = async () => JSON.parse((await getOrders.run({ bom: "FG-LV-B-DMB-000002", line: "LV" }, ctx)).text).map((r: { mo: string; done: { punching: number } }) => [r.mo, r.done.punching]);

beforeEach(() => vi.clearAllMocks());

describe("get_orders", () => {
  it("takes the engine's rows, as the Plan Tracker shows them", async () => {
    h.engine.mockResolvedValue({ tr: [], lv: [lvRow("MO-E", 40)] });
    expect(await mos()).toEqual([["MO-E", 40]]);
  });

  it("finds none while nothing is recorded in the app, as the screen", async () => {
    h.engine.mockResolvedValue(null);
    expect((await getOrders.run({ bom: "FG-LV-B-DMB-000002", line: "LV" }, ctx)).text).toBe("No LV order matches (the other lines are asked with their own line).");
  });

  it("reads no line whose Plan Tracker is hidden from the person, as get_tracker_summary", async () => {
    h.engine.mockResolvedValue({ tr: [], lv: [lvRow("MO-E", 40)] });
    const lvHidden = { ...ctx, hidden: new Set(["tracker.lv"]) };
    expect(await getOrders.run({ bom: "FG-LV-B-DMB-000002", line: "LV" }, lvHidden)).toEqual({ ok: false, text: "The LV Panels Plan Tracker is not opened for this person." });
    expect(await getOrders.run({ bom: "X", line: "TR" }, { ...ctx, hidden: new Set(["tracker"]) })).toEqual({ ok: false, text: "The Transformers Plan Tracker is not opened for this person." });
    // the other line is still read
    expect((await getOrders.run({ bom: "X", line: "TR" }, lvHidden)).ok).toBe(true);
    expect(h.engine).toHaveBeenCalledTimes(1);
  });

  it("ADR 0111: with no MO and no BoM, lists the line's whole order list, narrowed to a plan month", async () => {
    h.engine.mockResolvedValue({ tr: [], lv: [lvRow("MO-E", 40), { ...lvRow("MO-F", 0), months: ["Jan"] }] });
    const list = async (month?: string) => JSON.parse((await getOrders.run(getOrders.parse!({ line: "LV", ...(month ? { month } : {}) }) as never, ctx)).text);
    expect(await list()).toMatchObject({ line: "LV", orders: 2, required: 200, rows: [{ mo: "MO-E", required: 100 }, { mo: "MO-F" }] });
    expect((await list("jan")).rows.map((r: { mo: string }) => r.mo)).toEqual(["MO-F"]);
    expect(getOrders.parse!({ mos: ["MO-E"], month: "Jan" })).toContain("month narrows the whole list");
  });
});

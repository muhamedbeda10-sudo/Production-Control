import { beforeEach, describe, expect, it, vi } from "vitest";

// get_active_boms / get_bom_map (#536, ADR 0063) read Trace's map through the same server functions the screen does,
// on the lines whose Plan Tracker the person sees only.

const h = vi.hoisted(() => ({ active: vi.fn(), map: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/bomMap", () => ({ engineActiveBoms: h.active, engineBomMap: h.map }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getActiveBomsTool, getBomMapTool } from "@/lib/server/ai/tools/bomMap";
import type { BomMap } from "@/lib/tracking/bomMap";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false, hiddenTabs: "", perms: "" } as unknown as User, hidden: new Set(), now: new Date("2026-12-12T08:00:00Z"), todayISO: "2026-12-12", conversationId: 1 };
const part = (no: number, state: "done" | "missing", done: number) => ({ id: `tank|#${no}|2`, no, name: `P${no}`, keyPart: true, perUnit: 2, state, papers: 1, line: null, stages: [{ stage: "Cutting", needed: 20, done, left: 20 - done, next: state === "missing" ? 2 : null, missing: state === "missing" }] });
const map: BomMap = {
  line: "TR", bom: "14006E17M17", mo: null, plan: 10, complete: 4, delayed: 1, missing: 1, left: 12, state: "missing", hasMap: true, countedTo: "2026-12-11", model: "14006E17M17",
  mos: [{ mo: "MO-1", soi: null, qty: 10, complete: 4, open: true, urgent: false, months: ["December 2026"], status: "Delayed", due: "2026-12-10", delayReason: "", week: [] }],
  components: [{ component: "Tank", state: "missing", stages: [{ stage: "Cutting", plan: 10, done: 4, left: 6, state: "missing", wait: { kind: "waits", on: "Cutting", parts: [{ no: 2, name: "P2", short: 2 }] } }], parts: [part(1, "done", 20), part(2, "missing", 8)], unrecorded: [], untaken: [], papers: 0 }],
  papers: [],
};

beforeEach(() => vi.clearAllMocks());

describe("get_bom_map", () => {
  it("gives the map's figures as they are, the done parts left out unless asked", async () => {
    h.map.mockResolvedValue(map);
    const r = await getBomMapTool.run({ bom: "14006E17M17" }, ctx);
    const out = JSON.parse(r.text);
    expect(out.components[0].parts.map((p: { part: string }) => p.part)).toEqual(["#2"]);
    expect(out.components[0].partsDone).toBe(1);
    expect(out.components[0].stages[0].wait).toEqual({ kind: "waits", on: "Cutting", parts: [{ no: 2, name: "P2", short: 2 }] });
    expect(r.links?.[0].href).toContain("bom=14006E17M17");
    const all = JSON.parse((await getBomMapTool.run({ bom: "14006E17M17", all: true }, ctx)).text);
    expect(all.components[0].parts).toHaveLength(2);
  });

  it("asks for a BoM or an MO", () => {
    expect(getBomMapTool.parse!({})).toBe("Give a BoM (bom) or an MO (mo).");
    expect(getBomMapTool.parse!({ mo: " MO-1 " })).toEqual({ line: undefined, bom: "", mo: "MO-1", all: false });
  });

  it("reads no line whose Plan Tracker is hidden from the person", async () => {
    h.map.mockResolvedValue(map);
    expect(await getBomMapTool.run({ bom: "X", line: "LV" }, { ...ctx, user: { ...ctx.user, hiddenTabs: "tracker.lv" } })).toEqual({ ok: false, text: "The LV Panels Plan Tracker is not opened for this person." });
    expect(await getActiveBomsTool.run({ line: "TR" }, { ...ctx, user: { ...ctx.user, hiddenTabs: "tracker" } })).toEqual({ ok: false, text: "The Transformers Plan Tracker is not opened for this person." });
    expect(h.map).not.toHaveBeenCalled();
    expect(h.active).not.toHaveBeenCalled();
  });
});

describe("get_active_boms", () => {
  it("lists the line's active BoMs, only the late or short ones when asked", async () => {
    const b = (bom: string, delayed: number, missing: number) => ({ bom, mos: 1, openMos: 1, qty: 5, complete: 1, delayed, missing, left: 3, at: "Cutting", inMonth: true, inWeek: false, hasMap: true, due: null, state: "started" });
    h.active.mockResolvedValue({ boms: [b("A", 1, 0), b("B", 0, 2), b("C", 0, 0)], month: "December 2026", countedTo: "2026-12-11" });
    expect(JSON.parse((await getActiveBomsTool.run({ line: "MB" }, ctx)).text).rows.map((r: { bom: string }) => r.bom)).toEqual(["A", "B", "C"]);
    expect(JSON.parse((await getActiveBomsTool.run({ line: "MB", delayedOnly: true }, ctx)).text).rows.map((r: { bom: string }) => r.bom)).toEqual(["A", "B"]);
    expect(h.active).toHaveBeenCalledWith("MB");
  });
});

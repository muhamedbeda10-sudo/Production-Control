import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's capacity reads (lib/server/ai/tools/capacity.ts): the
// Capacity screen's own loaders, with the screen's own input checks.

const h = vi.hoisted(() => ({ daily: vi.fn(), sim: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/capacity", () => ({ getDailyView: h.daily, runSimulation: h.sim }));

import { getCapacityDay, simulateOrderLoad } from "@/lib/server/ai/tools/capacity";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const ctx = { todayISO: "2026-12-05" } as ToolCtx;
beforeEach(() => {
  h.daily.mockReset().mockResolvedValue({ result: { bottleneck: { key: "Paint" } }, mix: [], trKva: 630, gaps: [] });
  h.sim.mockReset().mockResolvedValue({ orders: [], late: ["MO-1"] });
});

describe("capacity tools", () => {
  it("read the day on the targets, or on the mix asked about", async () => {
    expect(JSON.parse((await getCapacityDay.run({}, ctx)).text).result.bottleneck.key).toBe("Paint");
    expect(h.daily).toHaveBeenLastCalledWith(null, null);
    await getCapacityDay.run({ mix: [{ line: "TR", code: "TX", qty: 40 }, { line: "LV", code: "uss", qty: 12 }], kva: 630 }, ctx);
    // a whole transformer is its four assemblies and its set; codes as the screen names them
    expect(h.daily.mock.calls[1][0].map((m: { code: string; qty: number; kva: number | null }) => [m.code, m.qty, m.kva])).toEqual([
      ["CF", 40, 630], ["TC", 40, 630], ["TN", 40, 630], ["CB", 40, 630], ["SET", 40, 630], ["USS", 12, null],
    ]);
  });
  it("load the orders from today by default, and refuse what the screen refuses", async () => {
    const r = await simulateOrderLoad.run({ whatIf: [{ line: "TR", code: "TX", qty: 50, kva: 250 }], whatIfFirst: true }, ctx);
    expect(JSON.parse(r.text).late).toEqual(["MO-1"]);
    expect(h.sim.mock.calls[0][0]).toMatchObject({ lines: ["TR", "LV"], startISO: "2026-12-05", days: 6, whatIfFirst: true });
    expect(await simulateOrderLoad.run({ lines: [] }, ctx)).toEqual({ ok: false, text: "Pick a line, or add a what-if order." });
  });
  it("are on the Capacity screen only", () => {
    expect(getCapacityDay.tabs).toEqual(["capacity"]);
    expect(simulateOrderLoad.tabs).toEqual(["capacity"]);
  });
});

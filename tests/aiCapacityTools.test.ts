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
  h.sim.mockReset().mockResolvedValue({ orders: [], late: ["MO-1"], input: { lines: ["TR"] } });
});

describe("capacity tools", () => {
  it("read the day on the targets, or on the mix asked about", async () => {
    expect(JSON.parse((await getCapacityDay.run({}, ctx)).text).result.bottleneck.key).toBe("Paint");
    expect(h.daily).toHaveBeenLastCalledWith(null, null, null);
    await getCapacityDay.run({ mix: [{ line: "TR", code: "TX", qty: 40 }, { line: "LV", code: "uss", qty: 12 }], kva: 630 }, ctx);
    // a whole transformer is its four assemblies and its set (lib/domain/capacity.ts unitSteps)
    expect(h.daily.mock.calls[1][0].map((m: { code: string; qty: number; kva: number | null }) => [m.code, m.qty, m.kva])).toEqual([
      ["CF", 40, 630], ["TC", 40, 630], ["TN", 40, 630], ["CB", 40, 630], ["SET", 40, 630], ["USS", 12, null],
    ]);
  });
  it("read a day against its own attendance, never a day ahead (#531)", async () => {
    await getCapacityDay.run({ day: "2026-12-03" }, ctx);
    expect(h.daily).toHaveBeenLastCalledWith(null, null, "2026-12-03");
    expect((await getCapacityDay.run({ day: "2026-12-06" }, ctx)).ok).toBe(false);
    expect((await getCapacityDay.run({ day: "2026-13-01" }, ctx)).ok).toBe(false);
    expect(h.daily).toHaveBeenCalledTimes(1);
  });
  it("load the orders from today by default, and refuse what the screen refuses", async () => {
    const r = await simulateOrderLoad.run({ whatIf: [{ line: "TR", code: "TX", qty: 50, kva: 250 }], whatIfFirst: true }, ctx);
    expect(JSON.parse(r.text)).toEqual({ orders: [], late: ["MO-1"] }); // its own input is not echoed back
    expect(h.sim.mock.calls[0][0]).toMatchObject({ lines: ["TR", "LV", "MB"], startISO: "2026-12-05", days: 6, whatIfFirst: true });
    expect(await simulateOrderLoad.run({ lines: [] }, ctx)).toEqual({ ok: false, text: "Pick a line, or add a what-if order." });
  });
});

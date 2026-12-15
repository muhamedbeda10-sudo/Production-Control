import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs, type TrackOutput } from "./engine";
import { notSuppliedOf, notSuppliedMarkdown } from "./notSupplied";

// #628 phase 5: finished but not on the MTR, and the 10:00 missing-papers nudge, both read off the engine.

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const out = ENG.computeAll({ ...inp, rd: 46364, shift: "Shift: Day + Night" });

describe("#628 phase 5: finished, not on the MTR", () => {
  it("lists TR orders done in full with fewer units on the MTR, the largest gap first", () => {
    const n = notSuppliedOf(out);
    expect(n.byLine.LV).toEqual([]);
    expect(n.byLine.MB).toEqual([]);
    for (const o of n.byLine.TR) {
      expect(o.done).toBeGreaterThanOrEqual(o.planned);
      expect(o.supplied).toBeLessThan(o.planned);
      expect(o.waiting).toBe(o.planned - o.supplied);
    }
    const w = n.byLine.TR.map((o) => o.waiting);
    expect(w).toEqual([...w].sort((a, b) => b - a));
  });
  it("judges an order by the engine's done and the MTR's delivered", () => {
    const o = { ...out.result.orders.find((x) => x.tab === "TX" && x.plannedQty > 0)! };
    const one = (patch: Partial<typeof o>) => notSuppliedOf({ result: { orders: [{ ...o, ...patch }] } } as unknown as TrackOutput).byLine.TR.length;
    expect(one({ done: o.plannedQty, deliveredToDate: o.plannedQty - 1 })).toBe(1);
    expect(one({ done: o.plannedQty, deliveredToDate: o.plannedQty })).toBe(0);
    expect(one({ done: o.plannedQty - 1, deliveredToDate: 0 })).toBe(0);
    expect(notSuppliedMarkdown({ byLine: { TR: [], LV: [], MB: [] } }, ["TR"])).toContain("MTR");
  });
});

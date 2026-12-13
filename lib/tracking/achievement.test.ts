import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { mbBoxAverage, mbBoxState } from "@/lib/domain/meterBox";
import { lvStageStats } from "@/lib/domain/trackerSummary";

// D221 (Beda 10-12 03:58): an MO's Achievement = the average of its components, each = the average of its making
// stages (Cutting, Bending, Welding, Painting; TX: Cutting and Bending one step, Core Frame and Fins end at Welding),
// every stage units done / MO qty, capped at 100 %. Checked here against the plan cells the engine shows, MO by MO.
const inp = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
const out = ENG.computeAll(inp());
const na = (v: unknown) => v === "-" || v === "OSP";
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const BANDS = { TX: 6, MB: 8, LV: 2 } as const;

/** [qty, complete, engine Achievement, by stages (the rule), at the finishing stage only (D115)] per MO. */
function rows(tab: "TX" | "MB" | "LV") {
  const P = (out as { plans: Record<string, { sum: unknown[][]; grid: unknown[][] }> }).plans[tab];
  return P.sum.flatMap((s, k) => {
    if (!s || typeof s[0] !== "number" || s[0] <= 0) return [];
    const q = s[0] as number, g = P.grid[k];
    const by: number[] = [], last: number[] = [];
    for (let b = 0; b < BANDS[tab]; b++) {
      const c = g.slice(b * 5, b * 5 + 4), core = tab === "TX" && b === 0, fin = core ? 2 : 3;
      if (na(c[fin])) continue;
      const st = [0, 1, 2, 3].filter((i) => !(core && i === 3) && !na(c[i]) && !(tab === "TX" && i === 1));
      by.push(st.reduce((a, i) => a + Math.min(1, num(c[i]) / q), 0) / st.length);
      last.push(Math.min(1, num(c[fin]) / q));
    }
    if (tab === "TX" && !na(g[30])) { const f = Math.min(1, num(g[30]) / q); by.push(f); last.push(f); } // Fins: welded
    const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : Math.min(1, (s[1] as number) / q));
    return [[q, s[1] as number, s[3] as number, avg(by), avg(last)]];
  });
}

describe("Achievement counts every making stage (D221)", () => {
  for (const tab of ["TX", "LV", "MB"] as const) {
    it(`${tab}: every MO's Achievement is the average of its components' stages, never below the finishing stage alone`, () => {
      const r = rows(tab);
      expect(r.length).toBeGreaterThan(0);
      for (const [q, done, ach, by, last] of r) {
        expect(ach).toBeCloseTo(by, 9);
        expect(ach).toBeGreaterThanOrEqual(last - 1e-9); // the stages before the last only add
        expect(ach).toBeLessThanOrEqual(1);
        if (ach >= 1 - 1e-9) expect(done).toBe(q);
      }
    });
  }

  it("the lines, weighted by quantity: TX 69.3 %, LV 22.8 %, MB 29.4 % (were 67.0 / 20.1 / 12.1 at the finishing stage; TX 68.8 under ADR 0049 item 3, before ADR 0081)", () => {
    const line = (tab: "TX" | "LV" | "MB") => { const r = rows(tab); return Math.round(1000 * r.reduce((t, x) => t + x[0] * x[2], 0) / r.reduce((t, x) => t + x[0], 0)) / 10; };
    expect([line("TX"), line("LV"), line("MB")]).toEqual([69.3, 22.8, 29.4]);
  });
});

describe("a meter box made part by part, on the Plan Tracker (D221)", () => {
  // 10 boxes: the body cut 10 / bent 8 / painted 2, the door cut 4 / bent 4 / painted 0, glass (1 a box) cut 10
  const parts = [
    { part: "BOX" as const, item: "x", state: { required: 10, punch: 10, bend: 8, paint: 2, delivered: 0 } },
    { part: "DOOR" as const, item: "y", state: { required: 10, punch: 4, bend: 4, paint: 0, delivered: 0 } },
    { part: "GLS" as const, item: "z", state: { required: 20, punch: 20, bend: 20, paint: 20, delivered: 0 } },
  ];
  it("the box row stands at the average of its parts; the slowest part stays the box's state", () => {
    expect(mbBoxAverage(10, parts, 0)).toMatchObject({ punch: 8, bend: 7, paint: 4 });
    expect(mbBoxState(10, parts, 0)).toMatchObject({ punch: 4, bend: 4, paint: 0 });
  });
  it("never reads as complete while one part is still short", () => {
    const nearly = [
      { part: "BOX" as const, item: "x", state: { required: 10, punch: 10, bend: 10, paint: 10, delivered: 0 } },
      { part: "DOOR" as const, item: "y", state: { required: 10, punch: 10, bend: 10, paint: 9, delivered: 0 } },
    ];
    expect(mbBoxAverage(10, nearly, 0).paint).toBe(9); // the mean 9.5 would round to 10
    expect(mbBoxAverage(10, nearly, 0).punch).toBe(10);
  });
  it("the stage cards count the average of the parts", () => {
    const row = { mo: "M", bom: "B", soi: null, customer: null, status: "open", urgent: false, months: [], hold: { onHold: false }, complete: 0, remaining: 10, product: null, family: "MB", fgCode: null, secItem: null, state: mbBoxState(10, parts, 0), avg: mbBoxAverage(10, parts, 0) };
    expect(lvStageStats([row]).map((s) => s.done)).toEqual([8, 7, 4]);
  });
});

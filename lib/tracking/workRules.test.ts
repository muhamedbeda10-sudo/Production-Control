import { describe, expect, it } from "vitest";
import { kindRows, looseOf, planGap, type KindOrder } from "./workRules";

// Made-up orders: no figure here is the factory's.
const order = (x: Partial<KindOrder>): KindOrder => ({ kind: "100", required: 10, made: 4, left: 6, held: "Cut", late: null, ...x });

describe("planGap (R016)", () => {
  const plan = (x: object) => planGap({ line: "TR", month: "March 2030", left: 60, workDays: 6, pace: { made: 70, days: 7 }, ...x });
  it("is nothing while the pace carries the plan", () => expect(plan({})).toBeNull());
  it("is how many times the pace the plan needs", () => expect(plan({ pace: { made: 35, days: 7 } })).toEqual({ needs: 10, made: 35, gap: 2 }));
  it("has no figure to compare once no working day is left", () => expect(plan({ workDays: 0 })).toMatchObject({ needs: null, gap: Infinity }));
  it("says nothing when the pace is not known", () => expect(plan({ pace: null })).toBeNull());
});

describe("kindRows", () => {
  it("adds up a type's open orders and says where most of its units stand", () => {
    expect(kindRows([order({ left: 6, held: "Cut" }), order({ left: 9, held: "Welding", late: { daysLate: 1, reason: null } })])).toEqual([
      { kind: "100", orders: 2, planned: 20, made: 8, left: 15, late: 1, most: { held: "Welding", units: 9 } },
    ]);
  });
});

describe("looseOf", () => {
  const part = (key: string, done: number, perUnit = 1) => ({ key, done, perUnit });
  const loose = (stages: Parameters<typeof looseOf>[0]["stages"]) => looseOf({ line: "MB", mo: "B-1", part: "Case", stages });
  it("counts a piece cut and bent once, at the stage that has most of its order's", () => {
    expect(loose([
      { stage: "Cutting", done: 2, plan: 10, parts: [part("side", 8), part("back", 2), part("bracket", 10, 2)] },
      { stage: "Bending", done: 1, plan: 10, parts: [part("side", 5), part("back", 1), part("bracket", 12, 2)] },
    ])).toMatchObject({ pieces: 6 + 10, stage: "Bending", done: 1 });
  });
  it("is nothing when every piece is in a whole unit", () => expect(loose([{ stage: "Cutting", done: 3, plan: 10, parts: [part("side", 3), part("bracket", 6, 2)] }])).toBeNull());
});

import { describe, expect, it } from "vitest";
import { decideFirst, kindRows, looseOf, planGap, type DecideInput, type DecideOrder } from "./decideFirst";

// Made-up orders: no figure here is the factory's.
const order = (x: Partial<DecideOrder>): DecideOrder => ({ line: "TR", mo: "A-1", kind: "100", month: "March 2030", required: 10, made: 4, left: 6, held: "Cut", late: null, expected: null, due: null, ...x });
const input = (x: Partial<DecideInput>): DecideInput => ({
  day: "2030-03-10", lines: ["TR", "LV", "MB"], names: { TR: "Transformers", LV: "LV panels", MB: "Meter boxes" }, unit: (l, k) => (l === "TR" ? `${k} kVA` : k),
  orders: [], ready: [], plans: [], nothing: [], waiting: [], stops: [], machines: [], ...x,
});
const kinds = (x: Partial<DecideInput>) => decideFirst(input(x)).map((r) => `${r.kind}${r.line ? ` ${r.line}` : ""}`);

describe("decideFirst", () => {
  it("says nothing when nothing asks for a decision", () => expect(decideFirst(input({ orders: [order({})] }))).toEqual([]));

  it("puts the late first, then what will be late, the plans, the pieces, the machines (R020)", () => {
    expect(kinds({
      orders: [order({ mo: "A-1", late: { daysLate: 9, reason: null } }), order({ mo: "A-2", due: "2030-03-12", expected: "2030-03-20" })],
      plans: [{ line: "LV", month: "March 2030", left: 60, workDays: 6, pace: { made: 14, days: 7 } }],
      nothing: [{ line: "TR", mo: "", part: "P1", pieces: 5 }], waiting: [{ line: "MB", mo: "B-1", part: "main doors", pieces: 40, stage: "cut", done: 3, plan: 90 }],
      stops: [{ machine: "Press 9", hours: 6, why: "Oil leak" }, { machine: "Press 9", hours: 5, why: "Oil leak" }],
      machines: [{ machine: "Punch 9", on: 10, pieces: 30, sheets: 0 }],
    })).toEqual(["late TR", "soon TR", "plan LV", "nothing", "waiting", "stood", "outside"]);
  });

  it("says how many are late, of which sizes, the oldest and those with no reason", () => {
    const [r] = decideFirst(input({ orders: [order({ mo: "A-1", late: { daysLate: 9, reason: null } }), order({ mo: "A-2", left: 4, late: { daysLate: 2, reason: "No steel" } })] }));
    expect(r).toMatchObject({ what: "2 orders are late", much: "10 units left", since: "Oldest 9 days", sinceMore: "1 with no reason yet" });
  });

  it("leaves out the lines the person may not see", () => expect(kinds({ lines: ["LV"], orders: [order({ late: { daysLate: 1, reason: null } })] })).toEqual([]));

  it("names a machine once it stood 10 hours in the days (R018)", () => {
    const stood = (hours: number) => decideFirst(input({ stops: [{ machine: "Press 9", hours, why: "Oil leak; mended at 9" }] }));
    expect(stood(9.5)).toEqual([]);
    expect(stood(10)[0].holds).toBe("Press 9 10 hours for oil leak");
  });

  it("names a machine whose work off the plan is over its work on it (R019)", () => {
    expect(kinds({ machines: [{ machine: "Punch 9", on: 30, pieces: 20, sheets: 10 }] })).toEqual([]);
    expect(kinds({ machines: [{ machine: "Punch 9", on: 30, pieces: 20, sheets: 11 }] })).toEqual(["outside"]);
  });
});

describe("planGap (R016)", () => {
  const plan = (x: object) => planGap({ line: "TR", month: "March 2030", left: 60, workDays: 6, pace: { made: 70, days: 7 }, ...x });
  it("is nothing while the pace carries the plan", () => expect(plan({})).toBeNull());
  it("is how many times the pace the plan needs", () => expect(plan({ pace: { made: 35, days: 7 } })).toEqual({ needs: 10, made: 35, gap: 2 }));
  it("has no figure to compare once no working day is left", () => expect(plan({ workDays: 0 })).toMatchObject({ needs: null, gap: Infinity }));
  it("says nothing when the pace is not known", () => expect(plan({ pace: null })).toBeNull());
});

describe("kindRows", () => {
  it("adds up a type's open orders and says where most of its units stand", () => {
    expect(kindRows([order({ mo: "A-1", left: 6, held: "Cut" }), order({ mo: "A-2", left: 9, held: "Welding", late: { daysLate: 1, reason: null } })])).toEqual([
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

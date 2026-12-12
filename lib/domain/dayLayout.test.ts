import { describe, expect, it } from "vitest";
import { applyLayoutEdits, editFieldsProblem, layoutDay, layoutDays, findLine, layoutKey, type OrderLine, type Layout } from "./dayLayout";

// The person's edits of a Day layout (#504): applied in order to a copy of the
// base, the whole list refused on the first that cannot apply.

const row = (model: string, mo: string, u: Partial<Record<"CF" | "TC" | "TN" | "CB", number>>, so = "S1") => ({ model, so, mo, CF: 0, TC: 0, TN: 0, CB: 0, ...u });
const lines: OrderLine[] = [
  { model: "A100", so: "S1", mo: "M1" },
  { model: "B200", so: "S2", mo: "M2" },
  { model: "B200", so: "S3", mo: "M3" },
];
const days = ["2026-12-13", "2026-12-14", "2026-12-15"];
const base: Layout = {
  "2026-12-13": [row("A100", "M1", { TN: 10, TC: 10 }), row("B200", "M2", { CF: 5 }, "S2")],
  "2026-12-14": [row("B200", "M3", { CB: 4 }, "S3")],
};

function ok(r: ReturnType<typeof applyLayoutEdits>): Layout {
  if ("error" in r) throw new Error(r.error);
  return r.layout;
}

describe("applyLayoutEdits", () => {
  it("moves units of each assembly a line has that day, leaving the base untouched", () => {
    const l = ok(applyLayoutEdits(base, [{ op: "move", model: "a100", from: "2026-12-13", to: "2026-12-14", units: 4 }], lines, days));
    expect(layoutDay(l, "2026-12-13").rows[0]).toEqual({ model: "A100", so: "S1", mo: "M1", TC: 6, TN: 6 });
    expect(layoutDay(l, "2026-12-14").rows[1]).toEqual({ model: "A100", so: "S1", mo: "M1", TC: 4, TN: 4 });
    expect(base["2026-12-13"][0].TN).toBe(10);
  });
  it("moves all of one assembly, and a day emptied leaves the layout", () => {
    const l = ok(applyLayoutEdits(base, [{ op: "move", model: "B200", mo: "M3", from: "2026-12-14", to: "2026-12-15", assy: "CB" }], lines, days));
    expect(Object.keys(l)).toEqual(["2026-12-13", "2026-12-15"]);
    expect(layoutDay(l, "2026-12-15").units.CB).toBe(4);
  });
  it("refuses a move of more than the day holds, and nothing is applied", () => {
    const r = applyLayoutEdits(base, [
      { op: "set", model: "A100", day: "2026-12-15", CF: 3 },
      { op: "move", model: "A100", from: "2026-12-13", to: "2026-12-14", units: 11 },
    ], lines, days);
    expect(r).toEqual({ error: "Edit 2 (move): A100 SO S1 MO M1 has only 10 TC, 10 TN on 2026-12-13, not 11." });
  });
  it("asks for the SO or MO when a model has more than one line", () => {
    const r = applyLayoutEdits(base, [{ op: "first", model: "B200", day: "2026-12-13" }], lines, days);
    expect("error" in r && r.error).toMatch(/B200 has 2 order lines — name the SO or MO/);
  });
  it("sets a line's units on a day, also a line not placed yet", () => {
    const l = ok(applyLayoutEdits(base, [{ op: "set", model: "B200", so: "S2", day: "2026-12-15", CF: 2, TN: 0 }], lines, days));
    expect(layoutDay(l, "2026-12-15").rows).toEqual([{ model: "B200", so: "S2", mo: "M2", CF: 2 }]);
  });
  it("puts a line first in its day", () => {
    const l = ok(applyLayoutEdits(base, [{ op: "first", model: "B200", mo: "M2", day: "2026-12-13" }], lines, days));
    expect(l["2026-12-13"].map((r) => r.model)).toEqual(["B200", "A100"]);
  });
  it("moves a whole day onto another, merging a line already there", () => {
    const withB = ok(applyLayoutEdits(base, [{ op: "set", model: "B200", mo: "M3", day: "2026-12-13", CB: 1 }], lines, days));
    const l = ok(applyLayoutEdits(withB, [{ op: "move_day", from: "2026-12-13", to: "2026-12-14" }], lines, days));
    expect(Object.keys(l)).toEqual(["2026-12-14"]);
    expect(layoutDay(l, "2026-12-14").units).toEqual({ CF: 5, TC: 10, TN: 10, CB: 5 });
  });
  it("refuses a day outside the plan and a date that is not one", () => {
    expect(applyLayoutEdits(base, [{ op: "move_day", from: "2026-12-13", to: "2026-12-19" }], lines, days)).toEqual({ error: expect.stringMatching(/2026-12-19 is not a day of this plan/) });
    expect(applyLayoutEdits(base, [{ op: "move_day", from: "Sunday", to: "2026-12-14" }], lines, days)).toEqual({ error: "Sunday is not a date (YYYY-MM-DD)." });
    expect(applyLayoutEdits(base, [{ op: "move_day", from: "2026-02-31", to: "2026-12-14" }], lines, days)).toEqual({ error: "2026-02-31 is not a date (YYYY-MM-DD)." });
  });
});

describe("an edit's fields", () => {
  it("names what is missing or not taken, and a set with no units", () => {
    expect(editFieldsProblem({ op: "move_day", from: "2026-12-13" })).toBe("needs to.");
    expect(editFieldsProblem({ op: "set", model: "A100", day: "2026-12-13", units: 5, CF: 2 })).toBe("does not take units (it takes model, so, mo, day, CF, TC, TN, CB).");
    expect(editFieldsProblem({ op: "set", model: "A100", day: "2026-12-13" })).toBe("needs the units of at least one of CF, TC, TN, CB.");
    expect(editFieldsProblem({ op: "move", model: "A100", from: "2026-12-13", to: "2026-12-14", assy: "TN" })).toBeNull();
  });
});

describe("the Day layout's views", () => {
  it("sums each day and gives one fingerprint per layout", () => {
    expect(layoutDays(base)).toEqual([
      { date: "2026-12-13", lines: 2, CF: 5, TC: 10, TN: 10, CB: 0 },
      { date: "2026-12-14", lines: 1, CF: 0, TC: 0, TN: 0, CB: 4 },
    ]);
    expect(layoutKey(base)).toBe(layoutKey(ok(applyLayoutEdits(base, [], lines, days))));
    expect(layoutKey(base)).not.toBe(layoutKey(ok(applyLayoutEdits(base, [{ op: "first", model: "B200", mo: "M2", day: "2026-12-13" }], lines, days))));
  });
  it("finds a line by its rows when the session does not list it", () => {
    expect(findLine({ model: "B200", mo: "M3" }, [], base)).toEqual({ model: "B200", so: "S3", mo: "M3" });
  });
});

import { describe, expect, it } from "vitest";
import { nextUnitMarks } from "./nextUnit";

// A core frame of 10 units, 3 made: #1 is 2 pieces a unit, #2 4 pieces a unit, #3 not key.
const at = { units: 3, plan: 10 };
const p1 = { ...at, key: true, perUnit: 2, done: 9 };   // 4 units' worth: ahead
const p2 = { ...at, key: true, perUnit: 4, done: 13 };  // 3 units + 1 loose piece: holds unit 4 back, 3 short
const p3 = { ...at, key: false, perUnit: 1, done: 0 };

describe("nextUnitMarks", () => {
  it("counts the pieces short for the next whole unit and marks the key parts behind once another is ahead", () => {
    expect(nextUnitMarks([p1, p2, p3])).toEqual([{ next: 0, missing: false }, { next: 3, missing: true }, { next: null, missing: false }]);
  });
  it("marks none missing before any key part is ahead (not started)", () => {
    expect(nextUnitMarks([{ ...p1, done: 6 }, p2]).map((m) => m.missing)).toEqual([false, false]);
  });
  it("does not apply once the plan is made, nor with no pieces per unit", () => {
    expect(nextUnitMarks([{ ...p1, units: 10 }, { ...p2, perUnit: 0 }])).toEqual([{ next: null, missing: false }, { next: null, missing: false }]);
  });
  it("reads each part against its own units (a BoM's parts pooled over different MOs)", () => {
    expect(nextUnitMarks([{ ...p1, units: 4 }, p2]).map((m) => m.missing)).toEqual([false, false]);
    expect(nextUnitMarks([{ ...p1, units: 2 }, { ...p2, units: 2 }]).map((m) => m.missing)).toEqual([false, false]);
  });
});

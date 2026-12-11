import { describe, expect, it } from "vitest";
import { holdsNextUnitBack, shortForNextUnit } from "./nextUnit";

// A core frame of 10 units, 3 made: #1 is 2 pieces a unit, #2 4 pieces a unit, #3 not key.
const at = { units: 3, plan: 10 };
const p1 = { ...at, key: true, perUnit: 2, done: 9 };   // 4 units' worth: ahead
const p2 = { ...at, key: true, perUnit: 4, done: 13 };  // 3 units + 1 loose piece: holds unit 4 back, 3 short
const p3 = { ...at, key: false, perUnit: 1, done: 0 };

describe("shortForNextUnit", () => {
  it("counts the pieces of a key part still short for the next whole unit", () => {
    expect(shortForNextUnit(p1)).toBe(0);
    expect(shortForNextUnit(p2)).toBe(3);
  });
  it("is 0 for a part that does not make the unit, once the plan is made, and for no pieces per unit", () => {
    expect(shortForNextUnit(p3)).toBe(0);
    expect(shortForNextUnit({ ...p2, units: 10 })).toBe(0);
    expect(shortForNextUnit({ ...p2, perUnit: 0 })).toBe(0);
  });
});

describe("holdsNextUnitBack", () => {
  it("marks the key parts behind once another key part is ahead", () => {
    expect(holdsNextUnitBack([p1, p2, p3])).toEqual([false, true, false]);
  });
  it("marks none before any key part is ahead (not started) and none once the plan is made", () => {
    expect(holdsNextUnitBack([{ ...p1, done: 6 }, p2])).toEqual([false, false]);
    expect(holdsNextUnitBack([{ ...p1, units: 10 }, { ...p2, units: 10 }])).toEqual([false, false]);
  });
  it("reads each part against its own units (a BoM's parts pooled over different MOs)", () => {
    expect(holdsNextUnitBack([{ ...p1, units: 4 }, p2])).toEqual([false, false]);
    expect(holdsNextUnitBack([{ ...p1, units: 2 }, { ...p2, units: 2 }])).toEqual([false, false]); // both ahead of unit 3
  });
});

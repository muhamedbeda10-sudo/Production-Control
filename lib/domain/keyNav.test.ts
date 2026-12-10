import { describe, expect, it } from "vitest";
import { menuKeyTarget, typeAheadIndex } from "./keyNav";

const PLANS = ["All", "Plan 47", "Plan 48", "Plan 49", "Pending", "Week 50"];

describe("type-ahead in a dropdown (UI-14)", () => {
  it("finds the first choice the letters start with, case aside", () => {
    expect(typeAheadIndex(PLANS, "w", -1)).toBe(5);
    expect(typeAheadIndex(PLANS, "PLAN 49", 0)).toBe(3);
    expect(typeAheadIndex(PLANS, "pe", 1)).toBe(4);
  });

  it("walks the choices of one letter typed again, round to the top", () => {
    expect(typeAheadIndex(PLANS, "p", 0)).toBe(1);
    expect(typeAheadIndex(PLANS, "pp", 1)).toBe(2);
    expect(typeAheadIndex(PLANS, "p", 4)).toBe(1);
    // from no choice the very first one counts
    expect(typeAheadIndex(PLANS, "a", -1)).toBe(0);
  });

  it("keeps the choice it is on while more letters still fit it", () => {
    expect(typeAheadIndex(PLANS, "plan 4", 1)).toBe(1);
  });

  it("finds nothing for letters no choice starts with", () => {
    expect(typeAheadIndex(PLANS, "z", 0)).toBe(-1);
    expect(typeAheadIndex([], "a", -1)).toBe(-1);
    expect(typeAheadIndex(PLANS, "", 0)).toBe(-1);
  });
});

describe("arrow keys in a row menu (UI-21)", () => {
  it("goes round with the arrows and jumps with Home / End", () => {
    expect(menuKeyTarget("ArrowDown", 0, 3)).toBe(1);
    expect(menuKeyTarget("ArrowDown", 2, 3)).toBe(0);
    expect(menuKeyTarget("ArrowUp", 0, 3)).toBe(2);
    expect(menuKeyTarget("Home", 2, 3)).toBe(0);
    expect(menuKeyTarget("End", 0, 3)).toBe(2);
  });

  it("starts at an end when no entry has the focus, and ignores other keys", () => {
    expect(menuKeyTarget("ArrowDown", -1, 3)).toBe(0);
    expect(menuKeyTarget("ArrowUp", -1, 3)).toBe(2);
    expect(menuKeyTarget("Enter", 1, 3)).toBeNull();
    expect(menuKeyTarget("ArrowDown", -1, 0)).toBeNull();
  });
});

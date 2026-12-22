import { describe, it, expect } from "vitest";
import { NO_WEEK, planWeekMatches, planWeekNumbers, planWeekOptions } from "./planWeek";


describe("planWeekNumbers / planWeekMatches", () => {
  it("spreads a range over its weeks", () => {
    expect(planWeekNumbers("WEEK 1-3")).toEqual([1, 2, 3]);
    expect(planWeekNumbers("WEEK 4")).toEqual([4]);
    expect(planWeekNumbers("DEC")).toEqual([]);
    expect(planWeekNumbers(null)).toEqual([]);
  });
  it("a single week takes the orders of that week and of a range covering it", () => {
    expect(planWeekMatches("WEEK 2", "WEEK 2")).toBe(true);
    expect(planWeekMatches("WEEK 1-3", "WEEK 2")).toBe(true);
    expect(planWeekMatches("WEEK 4", "WEEK 2")).toBe(false);
    expect(planWeekMatches(null, "WEEK 2")).toBe(false);
  });
  it("any other label matches itself; none takes the orders with no week; empty takes all", () => {
    expect(planWeekMatches("DEC", "DEC")).toBe(true);
    expect(planWeekMatches("WEEK 3", "DEC")).toBe(false);
    expect(planWeekMatches(null, NO_WEEK)).toBe(true);
    expect(planWeekMatches("WEEK 3", NO_WEEK)).toBe(false);
    expect(planWeekMatches("WEEK 3", "")).toBe(true);
    expect(planWeekMatches(null, "")).toBe(true);
  });
});

describe("planWeekOptions — the filter's choices", () => {
  it("each single week covered, then the other labels, then No week", () => {
    expect(planWeekOptions(["WEEK 4", "WEEK 1-3", "DEC", null, "WEEK 3"]).map((o) => o.value)).toEqual(["WEEK 1", "WEEK 2", "WEEK 3", "WEEK 4", "DEC", NO_WEEK]);
  });
  it("offers nothing when no order has a week", () => {
    expect(planWeekOptions([null, undefined])).toEqual([{ value: NO_WEEK, label: "No week" }]);
    expect(planWeekOptions([])).toEqual([]);
  });
});

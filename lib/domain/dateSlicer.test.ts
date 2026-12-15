import { describe, expect, it } from "vitest";
import { addDaysISO, daysBetweenISO, monthGrid, monthTitle, periodFromAddress, presetRange, pressDay, shiftMonthISO, slicerMax, slicerMin, slicerPresets, stepPeriod, weekStartISO } from "./dateSlicer";

describe("date slicer arithmetic", () => {
  const today = "2026-09-28"; // a Monday
  it("adds days and counts them", () => {
    expect(addDaysISO("2026-09-28", 5)).toBe("2026-10-03");
    expect(daysBetweenISO("2026-09-01", "2026-09-28")).toBe(27);
  });
  it("reads the quick filters the same way everywhere", () => {
    expect(presetRange("today", today)).toEqual({ from: today, to: today });
    expect(presetRange("yesterday", today)).toEqual({ from: "2026-09-27", to: "2026-09-27" });
    expect(presetRange("last3", today)).toEqual({ from: "2026-09-26", to: today });
    expect(presetRange("last7", today)).toEqual({ from: "2026-09-22", to: today });
    expect(presetRange("thisWeek", today)).toEqual({ from: "2026-09-26", to: today }); // Saturday 26th
    expect(presetRange("thisWeek", "2026-09-26")).toEqual({ from: "2026-09-26", to: "2026-09-26" });
    expect(presetRange("thisMonth", today)).toEqual({ from: "2026-09-01", to: today });
    expect(presetRange("lastMonth", today)).toEqual({ from: "2026-08-01", to: "2026-08-31" });
    expect(presetRange("lastMonth", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("next7", today)).toEqual({ from: today, to: "2026-10-04" });
    expect(presetRange("overdue", today, "2026-08-01")).toEqual({ from: "2026-08-01", to: "2026-09-27" });
    expect(slicerPresets(["today", "last7"], today).map((p) => p.label)).toEqual(["Today", "Last 7 days"]);
  });
  it("lays a month out Saturday first, for the calendar", () => {
    const dec = monthGrid("2026-12-15");
    // 1 Dec 2026 is a Tuesday: Saturday, Sunday, Monday before it are empty
    expect(dec[0]).toEqual([null, null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(dec.flat().filter(Boolean)).toHaveLength(31);
    expect(dec.every((w) => w.length === 7)).toBe(true);
    expect(shiftMonthISO("2026-12-15", 1)).toBe("2027-01-01");
    expect(shiftMonthISO("2026-01-15", -1)).toBe("2025-12-01");
    expect(monthTitle("2026-12-15")).toBe("December 2026");
  });
  it("picks a period with two presses, either way round", () => {
    expect(pressDay(null, "2026-12-10")).toEqual({ anchor: "2026-12-10" });
    expect(pressDay("2026-12-10", "2026-12-14")).toEqual({ from: "2026-12-10", to: "2026-12-14" });
    expect(pressDay("2026-12-14", "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-14" });
    expect(pressDay("2026-12-10", "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
  });
  it("starts on Saturday", () => {
    expect(weekStartISO("2026-10-26")).toBe("2026-10-24"); // a Monday
    expect(weekStartISO("2026-10-24")).toBe("2026-10-24"); // Saturday itself
    expect(weekStartISO("2026-10-23")).toBe("2026-10-17"); // a Friday
  });
});

describe("slicerMin", () => {
  it("reaches back to every quick pick and every day given", () => {
    expect(slicerMin(["last7", "last90"], "2026-12-10")).toBe(addDaysISO("2026-12-10", -89));
    expect(slicerMin(["today"], "2026-12-10", "2026-01-05", null, undefined, "")).toBe("2026-01-05");
    expect(slicerMin([], "2026-12-10")).toBe("2026-12-10");
    expect(slicerMin(["overdue"], "2026-12-10")).toBe("2026-12-10");
  });
});

describe("periodFromAddress and slicerMax (#455)", () => {
  it("takes a real period from the address, else the screen's quick pick", () => {
    expect(periodFromAddress({ from: "2026-12-01", to: "2026-12-08" }, "last7", "2026-12-12")).toMatchObject({ from: "2026-12-01", to: "2026-12-08" });
    const dflt = periodFromAddress({ from: "2026-12-09", to: "2026-12-01" }, "last7", "2026-12-12");
    expect(dflt).toMatchObject({ from: "2026-12-06", to: "2026-12-12", fallback: { label: "Last 7 days", from: "2026-12-06", to: "2026-12-12" } });
    expect(periodFromAddress({ from: "2026-13-45", to: "2026-12-08" }, "last30", "2026-12-12")).toMatchObject({ from: "2026-11-13", to: "2026-12-12" });
  });
  it("ends the strip at the latest day given", () => {
    expect(slicerMax("2026-12-12", "2026-12-08", null, "2026-12-20")).toBe("2026-12-20");
    expect(slicerMax("2026-12-12", undefined)).toBe("2026-12-12");
  });
});

describe("stepPeriod (#842)", () => {
  it("moves a day, a week, a month", () => {
    expect(stepPeriod("2026-12-14", "2026-12-14", -1, "2026-01-01", "2026-12-31")).toEqual({ from: "2026-12-13", to: "2026-12-13" });
    expect(stepPeriod("2026-12-07", "2026-12-13", 1, "2026-01-01", "2026-12-31")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(stepPeriod("2026-11-01", "2026-11-30", 1, "2026-01-01", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(stepPeriod("2026-03-01", "2026-03-31", -1, "2026-01-01", "2026-12-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(stepPeriod("2026-12-31", "2026-12-31", 1, "2026-01-01", "2026-12-31")).toBeNull();
  });
});

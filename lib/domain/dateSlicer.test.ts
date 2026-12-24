import { describe, expect, it } from "vitest";
import { addDaysISO, daysBetweenISO, periodFromAddress, presetRange, stepPeriod, weekStartISO } from "./dateSlicer";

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
  });
  it("starts on Saturday", () => {
    expect(weekStartISO("2026-10-26")).toBe("2026-10-24"); // a Monday
    expect(weekStartISO("2026-10-24")).toBe("2026-10-24"); // Saturday itself
    expect(weekStartISO("2026-10-23")).toBe("2026-10-17"); // a Friday
  });
});

describe("periodFromAddress (#455)", () => {
  it("takes a real period from the address, else the screen's quick pick", () => {
    expect(periodFromAddress({ from: "2026-12-01", to: "2026-12-08" }, "last7", "2026-12-12")).toMatchObject({ from: "2026-12-01", to: "2026-12-08" });
    const dflt = periodFromAddress({ from: "2026-12-09", to: "2026-12-01" }, "last7", "2026-12-12");
    expect(dflt).toMatchObject({ from: "2026-12-06", to: "2026-12-12", fallback: { label: "Last 7 days", from: "2026-12-06", to: "2026-12-12" } });
    expect(periodFromAddress({ from: "2026-13-45", to: "2026-12-08" }, "last30", "2026-12-12")).toMatchObject({ from: "2026-11-13", to: "2026-12-12" });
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

import { describe, expect, it } from "vitest";
import { addDaysISO, daysBetweenISO, fitSlicerTicks, periodFromAddress, presetRange, slicerMax, slicerMin, slicerPresets, slicerTicks, stepPeriod, weekStartISO } from "./dateSlicer";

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
  it("labels the strip by month, or by week start on a short strip", () => {
    expect(slicerTicks("2026-06-15", "2026-09-28").map((t) => t.label)).toEqual(["Jul", "Aug", "Sep"]);
    const short = slicerTicks("2026-09-01", "2026-09-28");
    expect(short.map((t) => t.iso)).toEqual(["2026-09-05", "2026-09-12", "2026-09-19", "2026-09-26"]);
    expect(short[0].pos).toBeCloseTo(4 / 27, 5);
  });
  it("drops the labels a narrow strip cannot hold, keeping the year", () => {
    const year = slicerTicks("2025-10-31", "2026-10-29");
    expect(year.map((t) => t.label)).toEqual(["Nov", "Dec", "Jan 2026", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
    // a wide strip keeps every month
    expect(fitSlicerTicks(year, 1200)).toHaveLength(12);
    // a phone's strip: no two labels touch, and the year survives
    const phone = fitSlicerTicks(year, 320);
    expect(phone.length).toBeLessThan(12);
    phone.forEach((t, i) => {
      if (i === 0) return;
      const prev = phone[i - 1];
      expect(t.pos * 320 - t.label.length * 3.2).toBeGreaterThanOrEqual(prev.pos * 320 + prev.label.length * 3.2 + 8);
    });
    expect(phone.some((t) => t.label.endsWith("2026"))).toBe(true);
    // no label runs past an end of the strip
    phone.forEach((t) => {
      expect(t.pos * 320 - t.label.length * 3.2).toBeGreaterThanOrEqual(-12);
      expect(t.pos * 320 + t.label.length * 3.2).toBeLessThanOrEqual(332);
    });
    // the year's month is the last label and has no room beside December: it wins
    const turn = fitSlicerTicks(slicerTicks("2025-11-01", "2026-01-10"), 120);
    expect(turn.map((t) => t.label)).toContain("Jan 2026");
    // unmeasured: every label
    expect(fitSlicerTicks(year, 0)).toHaveLength(12);
  });
});

describe("the plant's week", () => {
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

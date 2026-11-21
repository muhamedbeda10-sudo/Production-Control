import { describe, expect, it } from "vitest";
import { isMonthKey, monthBounds, monthLong, monthShort, pastMonthOf, shiftMonth } from "./consumableMonthly";

describe("months", () => {
  it("bounds, shifts and names months", () => {
    expect(monthBounds("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthShort("2026-09")).toBe("Sep 26");
    expect(monthLong("2026-09")).toBe("September 2026");
  });

  it("takes a month asked for only when it has begun", () => {
    expect(isMonthKey("2026-13")).toBe(false);
    expect(pastMonthOf("2026-10", "2026-11-03")).toBe("2026-10");
    expect(pastMonthOf("2026-12", "2026-11-03")).toBeNull();
    expect(pastMonthOf(undefined, "2026-11-03")).toBeNull();
  });
});

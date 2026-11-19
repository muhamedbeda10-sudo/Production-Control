import { describe, it, expect } from "vitest";
import { workingDaysInclusive } from "./insights";

describe("workingDaysInclusive", () => {
  // 2026-07-13 is a Monday; Friday 2026-07-17 is the off day
  it("counts both endpoints and skips Fridays", () => {
    expect(workingDaysInclusive("2026-07-13", "2026-07-13")).toBe(1);
    expect(workingDaysInclusive("2026-07-13", "2026-07-16")).toBe(4); // Mon..Thu
    expect(workingDaysInclusive("2026-07-13", "2026-07-18")).toBe(5); // Fri skipped
  });

  it("skips listed holidays and handles inverted ranges", () => {
    expect(workingDaysInclusive("2026-07-13", "2026-07-16", new Set(["2026-07-14"]))).toBe(3);
    expect(workingDaysInclusive("2026-07-16", "2026-07-13")).toBe(0);
  });
});


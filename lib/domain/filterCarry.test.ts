import { describe, expect, it } from "vitest";
import { carryPeriod } from "./filterCarry";

describe("carryPeriod (#842)", () => {
  it("takes the day to a screen of one day", () => {
    expect(carryPeriod("/records?view=stops", "day=2026-12-14&shift=day")).toBe("/records?view=stops&shift=day&day=2026-12-14");
    expect(carryPeriod("/today", "from=2026-12-14&to=2026-12-14")).toBe("/today?day=2026-12-14");
    expect(carryPeriod("/today", "from=2026-12-14&to=2026-12-16")).toBe("/today");
    expect(carryPeriod("/reports", "day=2026-12-14")).toBe("/reports?day=2026-12-14");
    expect(carryPeriod("/handover", "day=2026-12-14")).toBe("/handover?day=2026-12-14");
  });
  it("takes the period to a screen of a period", () => {
    expect(carryPeriod("/records", "from=2026-12-01&to=2026-12-14")).toBe("/records?from=2026-12-01&to=2026-12-14");
    expect(carryPeriod("/records?line=TR", "from=2026-12-01&to=2026-12-14")).toBe("/records?line=TR&from=2026-12-01&to=2026-12-14");
  });
  it("leaves a screen that reads neither, a link that names its own, and words that are no day", () => {
    expect(carryPeriod("/admin/library", "day=2026-12-14")).toBe("/admin/library");
    expect(carryPeriod("/admin/users", "day=2026-12-14")).toBe("/admin/users");
    expect(carryPeriod("/records?day=2026-12-01", "day=2026-12-14")).toBe("/records?day=2026-12-01");
    expect(carryPeriod("/records", "day=all")).toBe("/records");
  });
});

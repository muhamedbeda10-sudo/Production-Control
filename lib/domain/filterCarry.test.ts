import { describe, expect, it } from "vitest";
import { carryPeriod } from "./filterCarry";

describe("carryPeriod (#842)", () => {
  it("takes the day to a screen of one day", () => {
    expect(carryPeriod("/shifts?view=downtime", "day=2026-12-14&shift=day")).toBe("/shifts?view=downtime&day=2026-12-14");
    expect(carryPeriod("/reports", "day=2026-12-14")).toBe("/reports?day=2026-12-14");
    expect(carryPeriod("/closeout", "day=2026-12-14")).toBe("/closeout?day=2026-12-14");
  });
  it("takes the period to a screen of a period", () => {
    expect(carryPeriod("/log/mtr", "from=2026-12-01&to=2026-12-14")).toBe("/log/mtr?from=2026-12-01&to=2026-12-14");
    expect(carryPeriod("/log/machines?line=TR", "from=2026-12-01&to=2026-12-14")).toBe("/log/machines?line=TR&from=2026-12-01&to=2026-12-14");
  });
  it("leaves a screen that reads neither, a link that names its own, and words that are no day", () => {
    expect(carryPeriod("/tracker", "day=2026-12-14")).toBe("/tracker");
    expect(carryPeriod("/log/mtr", "day=2026-12-14")).toBe("/log/mtr");
    expect(carryPeriod("/log?day=2026-12-01", "day=2026-12-14")).toBe("/log?day=2026-12-01");
    expect(carryPeriod("/log", "day=all")).toBe("/log");
  });
});

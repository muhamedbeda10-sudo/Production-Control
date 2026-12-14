import { describe, expect, it, vi } from "vitest";
import { dailyTarget, delayGroups, matchesOrder, outputWeek } from "./dashboardInsights";
import type { MgmtRow } from "./managementRows";
import { serialOf } from "@/lib/domain/dates";

const row = (v: Partial<MgmtRow>): MgmtRow => ({
  line: "TR", sub: "TX", key: "tx1", moKey: "1|2", so: "1", soi: "SO02", mo: "MO1", product: "panel", fg: "Box-3",
  status: "Delayed", planned: 5, dayShift: 0, nightShift: 0, madeOnDay: 0, done: 0, suppliedOnDay: 0, suppliedToDate: 0,
  remaining: 5, achievement: 0, shortage: 1, due: null, expected: null, expectedTyped: false, reason: "", action: "", ...v,
});

describe("Dashboard chart drill-down", () => {
  it("keeps seven calendar days across months and distinguishes no record from zero", async () => {
    const last = serialOf("2026-12-01")!;
    const read = vi.fn(async () => [{ key: "TX" as const, madeToday: 0 }]);
    const points = await outputWeek(last, [last, last - 5, last - 7], read);
    expect(points).toHaveLength(7);
    expect(points[0]).toEqual({ day: "2026-11-25", lines: null });
    expect(points.at(-1)).toEqual({ day: "2026-12-01", lines: [{ key: "TX", madeToday: 0 }] });
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("keeps over-target units and has no percentage for missing targets", () => {
    expect(dailyTarget(15, 10)).toEqual({ ratio: 1.5, gap: 5 });
    expect(dailyTarget(0, 10)).toEqual({ ratio: 0, gap: -10 });
    expect(dailyTarget(3, 0)).toBeNull();
  });
  it("reconciles reasons and follow-up gaps without including completed orders", () => {
    const rows = [row({}), row({ reason: "material" }), row({ reason: "Material", action: "Due Wed" }),
      row({ status: "Completed" }), row({ status: "In Progress" })];
    expect(delayGroups(rows)).toEqual([["Material", 2], ["No reason recorded", 1]]);
    for (const [reason, count] of delayGroups(rows)) {
      expect(rows.filter(r => matchesOrder(r, "Delayed", reason, ""))).toHaveLength(count);
    }
    expect(rows.filter(r => matchesOrder(r, "recovery", "", " box-3 "))).toHaveLength(2);
    expect(rows.filter(r => matchesOrder(r, "Completed", "", "so02"))).toHaveLength(1);
  });
});

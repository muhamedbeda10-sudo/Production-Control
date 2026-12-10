import { describe, expect, it } from "vitest";
import { engineWeeklyTracker, weeklyWeeks } from "./engineWeekly";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { weeklyPlanLines } from "./engine";

const item = (cut: number, weld: number, paint: number, shp = 0) => ({ cut, weld, paint, shp, delivered: 0, osp: 0, excluded: false, eligible: true });
const row = (mo: string, required: number, tn: ReturnType<typeof item>) =>
  ({ mo, bom: "B1", soi: "S1", urgent: false, required, items: { CF: item(0, 0, 0), TC: item(0, 0, 0), TN: tn, CB: item(0, 0, 0), AR: item(0, 0, 0), MB: item(0, 0, 0) } }) as unknown as MasterTrackerRow;

// serials: 46361 = Sat 05-12-2026, 46363 = Mon 07-12, 46365 = Wed 09-12, 46368 = Sat 12-12
const weekly = weeklyPlanLines([
  [49, "MO/1", "S1", "B1", 46361, "TN", 5, ""],
  [49, "MO/1", "S1", "B1", 46363, "TN", 5, ""],
  [49, "MO/1", "S1", "B1", "", "BAL", 4, "4 TN BALANCE FROM WEEK-48"],
  [50, "MO/1", "S1", "B1", 46368, "TN", 3, ""],
]);

describe("engineWeeklyTracker", () => {
  it("opens on the week in force: the newest whose Saturday start is on or before today", () => {
    expect(weeklyWeeks(weekly, 46365)).toEqual({ weeks: [50, 49], current: 49 });
    expect(weeklyWeeks(weekly, 46368)).toEqual({ weeks: [50, 49], current: 50 });
  });
  it("fills the week's promises with the order's last pieces: the balance first, then the days in order, capped", () => {
    // required 20, the week asks 14 (4 balance + 5 + 5): the first 6 made are earlier weeks'; 15 welded -> 9 in this week
    const t = engineWeeklyTracker(weekly, [row("MO/1", 20, item(15, 15, 12))], null, 46365);
    expect(t.planNo).toBe(49);
    expect(t.days.map((d) => d.label.startsWith("Balance") ? "bal" : d.iso)).toEqual(["bal", "2026-12-05", "2026-12-07"]);
    expect(t.days.map((d) => d.rows[0].items.TN!.weld)).toEqual([4, 5, 0]);
    expect(t.days.map((d) => d.rows[0].items.TN!.finish)).toEqual([4, 2, 0]);
    expect(t.req).toBe(14);
    expect(t.covered).toBe(6);
  });
  it("shows an MO the plan list lacks at zero", () => {
    const t = engineWeeklyTracker(weekly, [], 50, 46365);
    expect(t.days[0].rows[0].items.TN).toMatchObject({ req: 3, cut: 0, finish: 0, mos: ["MO/1"] });
  });
});

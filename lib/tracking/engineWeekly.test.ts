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
  it("reads a dateless row's balance by the engine's own rule (#628 phase 2): a remark that is no balance is no Balance row", () => {
    const w = weeklyPlanLines([[49, "MO/1", "S1", "B1", 46361, "TN", 5, ""], [49, "MO/1", "S1", "B1", "", "BAL", 25, "check comments"]]);
    const t = engineWeeklyTracker(w, [row("MO/1", 30, item(0, 0, 0))], null, 46365);
    expect(t.days.map((d) => d.label.startsWith("Balance") ? "bal" : d.iso)).toEqual(["2026-12-05"]);
  });
  it("adds what earlier weeks dated and the order has not made to the Balance, marked added (ADR 0049)", () => {
    // week 49 dated 10 and carried a 4 balance (its first sheet): 14 due before week 50; 12 painted -> 2 owed, not carried
    const t = engineWeeklyTracker(weekly, [row("MO/1", 20, item(15, 15, 12))], 50, 46368);
    expect(t.days.map((d) => d.label.startsWith("Balance") ? "bal" : d.iso)).toEqual(["bal", "2026-12-12"]);
    expect(t.days[0].rows[0].items.TN).toMatchObject({ req: 2, auto: { qty: 2, from: [49] }, mos: ["MO/1"] });
    expect(t.days[1].rows[0].items.TN!.auto).toBeUndefined();
  });
  it("adds nothing when the week's days only re-plan what is owed", () => {
    // the order needs 14: week 50's 3 are the owed ones again
    const t = engineWeeklyTracker(weekly, [row("MO/1", 14, item(12, 12, 12))], 50, 46368);
    expect(t.days.map((d) => d.iso)).toEqual(["2026-12-12"]);
  });
  it("shows an MO the plan list lacks at zero", () => {
    const t = engineWeeklyTracker(weekly, [], 50, 46365);
    expect(t.days[0].rows[0].items.TN).toMatchObject({ req: 3, cut: 0, finish: 0, mos: ["MO/1"] });
  });
});

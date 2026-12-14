import { describe, expect, it } from "vitest";
import { cutDueOf, weekPlanCheck, weekPlanDiff, weekPlanRisk } from "./weeklyPlanCheck";
import { weekReviewWords } from "./weeklyPlanWords";
import { serialOfYmd } from "@/lib/domain/rules/calendar";
import type { ImportOrderRow, ImportScheduleRow } from "@/lib/domain/importPlan";
import type { Item } from "@/lib/domain/constants";

const FRIDAY_OFF = "0000100"; // Monday first
const order = (mo: string, item: Item, targetQty: number): ImportOrderRow => ({ bom: "B", soi: null, mo, description: null, item, requiredQty: targetQty, plannerBalance: null, targetQty, remark: null });
const cell = (mo: string, item: Item, dayOffset: number, qty: number): ImportScheduleRow => ({ bom: "B", soi: null, mo, description: null, item, dayOffset, qty });

describe("weekly plan check (brief phase 8)", () => {
  it("cutting due = oven day less 4 days, a Friday moved back to Thursday", () => {
    const tue = serialOfYmd(2026, 11, 15); // Tue 15-12-2026
    expect(new Date(Date.UTC(2026, 11, 15)).getUTCDay()).toBe(2);
    expect(cutDueOf(tue, FRIDAY_OFF)).toBe(serialOfYmd(2026, 11, 10)); // Fri 11 -> Thu 10
    expect(cutDueOf(tue + 1, FRIDAY_OFF)).toBe(serialOfYmd(2026, 11, 12)); // Wed oven -> Sat
  });

  it("an unchanged plan reads the same: safe to bring in again", () => {
    const p = { orders: [order("M1", "CF", 3)], schedules: [cell("M1", "CF", 0, 2), cell("M1", "CF", 1, 1)] };
    expect(weekPlanDiff(p, p).same).toBe(true);
  });

  it("names components added, removed, retargeted and moved", () => {
    const before = { orders: [order("M1", "CF", 3), order("M2", "TC", 2), order("M3", "CB", 1)], schedules: [cell("M1", "CF", 0, 3), cell("M2", "TC", 0, 2), cell("M3", "CB", 0, 1)] };
    const after = { orders: [order("M1", "CF", 4), order("M3", "CB", 1), order("M4", "TN", 5)], schedules: [cell("M1", "CF", 0, 4), cell("M3", "CB", 2, 1), cell("M4", "TN", 1, 5)] };
    const d = weekPlanDiff(before, after);
    expect(d.added).toEqual([{ mo: "M4", item: "TN", qty: 5 }]);
    expect(d.removed).toEqual([{ mo: "M2", item: "TC", qty: 2 }]);
    expect(d.qty).toEqual([{ mo: "M1", item: "CF", was: 3, now: 4 }]);
    expect(d.moved).toEqual([{ mo: "M3", item: "CB", was: "d0:1", now: "d2:1" }]);
    expect(d.same).toBe(false);
  });

  it("daily targets add up to the week's component targets; a day off and a past cutting day are named", () => {
    const sat = serialOfYmd(2026, 11, 12); // Sat 12-12-2026, first oven day
    const p = { orders: [order("M1", "CF", 5), order("M1", "TC", 3), order("M2", "CB", 0)], schedules: [cell("M1", "CF", 0, 2), cell("M1", "CF", 1, 3), cell("M1", "TC", 6, 3)] };
    const c = weekPlanCheck(p, sat, FRIDAY_OFF, sat + 3);
    expect(c).toMatchObject({ rows: 3, mos: 2, total: 8, undated: 1 });
    expect(c.days.map((d) => d.qty)).toEqual([2, 3, 3]);
    expect(c.days[2].off).toBe(true); // Fri 18-12
    expect(c.days[0].cutLate).toBe(true);
    const words = weekReviewWords({ diff: weekPlanDiff(null, p), sheetRows: 0, check: c, risk: { delayed: { now: ["M1"], cleared: [] }, atRisk: { now: [], cleared: [] } } });
    expect(words.find((w) => w.label === "Oven days on a day off")?.bad).toBe(true);
    expect(words.find((w) => w.label === "Orders it makes Delayed")?.text).toBe("1: M1");
  });

  it("risk: the TR orders turned Delayed / at risk and the ones cleared", () => {
    const o = (mo: string, status: string, atRisk = false, tab = "TX") => ({ mo, status, atRisk, tab });
    const r = weekPlanRisk([o("A", "Delayed"), o("B", "In Progress", true), o("L", "Delayed", false, "USS")], [o("A", "In Progress"), o("B", "Delayed", true), o("L", "In Progress", false, "USS")]);
    expect(r.delayed).toEqual({ now: ["B"], cleared: ["A"] });
    expect(r.atRisk).toEqual({ now: [], cleared: [] });
  });
});

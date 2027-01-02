import { describe, expect, it } from "vitest";
import { factoryLine, factoryTitle, lateSays, planSays, type FactoryLine, type OpenPlan } from "./factoryDay";
import type { PlanRoad, RoadState } from "./planRoads";
import type { TrendPoint } from "./dashboardTrend";

const point = (day: number, made: number | null, state: TrendPoint["state"] = "made"): TrendPoint => ({ day: `2026-12-${String(day).padStart(2, "0")}`, state, made, target: state === "off" ? null : 30, diff: null });
const plan: OpenPlan = { line: "TR", month: "December 2026", planned: 100, done: 40, left: 60 };
const road = (x: Partial<PlanRoad> = {}): PlanRoad => ({ line: "TR", month: "December 2026", planned: 100, done: 40, left: 60, workDays: 6, state: "short", pace: 4, needs: 10, end: 64, ends: null, ...x });

describe("a line's card on Today (#1462, made-up figures)", () => {
  it("leaves a day off out, and says the last day with a paper, not a guessed 0", () => {
    const days = [point(1, 9), point(2, 1), point(3, 2), point(4, null, "off"), point(5, 3), point(6, 4), point(7, 5), point(8, 0), point(9, null, "unrecorded")];
    const l = factoryLine("TR", days, [], plan, road());
    expect(l.days.map((x) => Number(x.day.slice(8)))).toEqual([2, 3, 5, 6, 7, 8, 9]);
    expect(l.last).toEqual({ day: "2026-12-08", made: 0, target: 30 });
  });
  it("counts the line's own late orders", () => {
    expect(factoryLine("TR", [], [{ line: "TR", daysLate: 3 }, { line: "TR", daysLate: 50 }, { line: "MB", daysLate: 90 }], plan, road()).late).toEqual({ orders: 2, oldest: 50 });
    expect([lateSays({ orders: 2, oldest: 50 }), lateSays({ orders: 1, oldest: 1 }), lateSays({ orders: 0, oldest: 0 })]).toEqual(["2 late, oldest 50 days", "1 late, oldest 1 day", "No order is late"]);
  });
  it("says what the month's plan needs, and of a month that is over only what is left", () => {
    const now = factoryLine("TR", [], [], plan, road()).plan!, over = factoryLine("TR", [], [], { ...plan, month: "November 2026" }, road()).plan!;
    expect([planSays(now), now.now]).toEqual(["Needs 10 a day, makes 4", true]);
    expect([planSays(over), over.now, over.state]).toEqual(["60 left", false, "short"]);
    expect(factoryLine("TR", [], [], undefined, undefined).plan).toBeNull();
  });
  it("puts the lines in one sentence", () => {
    const of = (line: FactoryLine["line"], state: RoadState | null) => ({ line, plan: state && { ...factoryLine(line, [], [], plan, road()).plan!, state } });
    expect(factoryTitle([of("TR", "short"), of("LV", "short"), of("MB", "short")])).toBe("All three lines are behind their plan");
    expect(factoryTitle([of("TR", "short"), of("LV", "short"), of("MB", null)])).toBe("Both lines are behind their plan");
    expect(factoryTitle([of("TR", "short"), of("LV", "finishes"), of("MB", "unknown")])).toBe("The transformers are behind their plan");
    expect(factoryTitle([of("TR", "finishes"), of("MB", "unknown")])).toBe("Too few recorded days to say how the meter boxes stand");
    expect(factoryTitle([of("TR", "finishes"), of("LV", "finished")])).toBe("Every line keeps to its plan");
    expect(factoryTitle([])).toBe("No line has a plan yet");
  });
});

import { describe, expect, it } from "vitest";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import type { MonthPlan } from "./planHistory";
import { lateLines, lateTitle, perDay, planChanges, planRoad, queueTitle, readyKey, roadsTitle, stationQueues, weekSays, weekTitle, type LinePlan, type QueueStep } from "./planRoads";

const plan = (over: Partial<LinePlan> = {}): LinePlan => ({ line: "TR", month: "December 2026", planned: 270, left: 90, workDays: 5, pace: { made: 70, days: 7 }, ...over });

describe("will the month's plan finish (R016, R022)", () => {
  it("ends the month at the pace, and falls short when more a day is needed", () => {
    expect(planRoad(plan())).toMatchObject({ done: 180, pace: 10, needs: 18, end: 230, state: "short" });
  });
  it("never goes over the plan, and says when it finishes, is finished, is not there or is not known", () => {
    expect(planRoad(plan({ left: 20 }))).toMatchObject({ end: 270, state: "finishes" });
    expect(planRoad(plan({ left: 0 })).state).toBe("finished");
    expect(planRoad(plan({ planned: 0, left: 0 }))).toMatchObject({ state: "none", end: null });
    expect(planRoad(plan({ pace: null }))).toMatchObject({ state: "unknown", end: null });
    expect(planRoad(plan({ workDays: 0 }))).toMatchObject({ state: "short", needs: null, end: 180 });
    expect(planRoad(plan({ workDays: 0, pace: null }))).toMatchObject({ state: "short", end: 180 });
  });
  it("heads the three with what they come to", () => {
    const of = (line: LinePlan["line"], over: Partial<LinePlan> = {}) => planRoad(plan({ line, ...over }));
    expect(roadsTitle([of("TR"), of("LV"), of("MB")])).toBe("At this pace no line finishes its December plan");
    expect(roadsTitle([of("TR"), of("LV", { left: 1 }), of("MB")])).toBe("At this pace the transformers and meter boxes will not finish the December plan");
    expect(roadsTitle([of("TR", { left: 1 }), of("LV", { left: 0 })])).toBe("Every December plan finishes at this pace");
    expect(roadsTitle([of("TR", { pace: null })])).toBe("Too few recorded days to say how December ends");
    expect(roadsTitle([of("TR", { workDays: 0, pace: null }), of("LV", { workDays: 0, left: 0 })])).toBe("The transformers did not finish the December plan");
    expect(roadsTitle([of("TR", { workDays: 0 }), of("LV", { workDays: 0 })])).toBe("No line finished its December plan");
    expect(roadsTitle([of("TR", { planned: 0, left: 0 })])).toBe("No line has a plan for this month");
    expect([0.3, 1.26, 17.4].map(perDay)).toEqual(["less than 1", "1.3", "17"]);
  });
});

describe("what changed in a plan", () => {
  const move = (kind: "added" | "moved" | "changed" | "cancelled", i: number) => ({ kind, mo: String(i), units: 1, words: "", reason: "" }), day = (iso: string, ...n: [kind: Parameters<typeof move>[0], count: number][]) => ({ day: iso, file: null, moves: n.flatMap(([k, x]) => Array.from({ length: x }, (_, i) => move(k, i))) });
  const of = (days: ReturnType<typeof day>[], more: Partial<MonthPlan> = {}) => planChanges({ orders: 82, changed: 0, cancelled: 0, later: 0, ...more, days: days as unknown as MonthPlan["days"] });
  it("names the days while they are few, the moved orders with the added", () => {
    expect(of([day("2026-12-18", ["added", 4]), day("2026-12-09", ["added", 26], ["moved", 1], ["cancelled", 5])], { cancelled: 5 })).toBe("82 orders: 27 added on 9 Dec, 4 on 18 Dec, 5 cancelled");
    expect(of([day("2026-12-01", ["added", 1]), day("2026-12-02", ["added", 1]), day("2026-12-03", ["added", 1])], { changed: 2 })).toBe("82 orders: 3 added on 3 days, the last on 3 Dec, 2 corrected");
    expect(of([], { later: 31 })).toBe("82 orders: 31 came after this day");
    expect(of([], { orders: 1 })).toBe("1 order, nothing changed since it came");
  });
});

describe("the queues (R023)", () => {
  const q = (line: QueueStep["line"], component: string, stage: string, waiting: number, daysToClear: number | null): QueueStep => ({ line, component, stage, waiting, daysToClear });
  it("a station is as slow as its slowest component, and one with no pace comes last", () => {
    const rows = stationQueues([q("TR", "Tank", "Painting", 40, 4), q("TR", "Core", "Painting", 10, 9.5), q("LV", "ENCLOSURE", "Painting", 6, 20), q("MB", "BODY", "Welding", 900, null), q("TR", "Tank", "Delivery", 0, 0), q("LV", "CASE", "Welding", 3, 1)], ["TR", "LV", "MB"],
      new Map([[readyKey("TR", "Painting"), 47], [readyKey("LV", "Painting"), 6], [readyKey("MB", "Welding"), 900]]));
    expect(rows.map((r) => [r.line, r.station, r.days, r.units, r.waiting])).toEqual([["LV", "Painting", 20, 6, 6], ["TR", "Painting", 9.5, 10, 47], ["MB", "Welding", null, 900, 900]]);
    expect(rows[0].find).toBe("Case");
    expect(queueTitle(rows)).toBe("Painting is the longest queue on two lines");
    expect(queueTitle(rows.slice(0, 1))).toBe("The longest queue is painting of the LV panels: 20 working days of case");
    expect(queueTitle([])).toBe("Nothing waits between the stations");
  });
  it("a transformer's painting takes its shot blast too, and opens the station of Orders with the most work", () => {
    const steps = [q("TR", "Mono Box", "Painting", 18, 16.4), q("TR", "Arrester Bracket", "Delivery", 60, 15.8)], of = (blast: number, paint: number) => stationQueues(steps, ["TR"], new Map([[readyKey("TR", "ShotBlast"), blast], [readyKey("TR", "Painting"), paint], [readyKey("TR", "Delivered"), 60]]));
    expect(of(262, 0).map((r) => [r.label, r.station, r.waiting, r.find])).toEqual([["Transformers, blasting and painting", "ShotBlast", 262, "Mono Box"], ["Transformers, delivery", "Delivered", 60, "Arrester"]]);
    expect(of(2, 5)[0]).toMatchObject({ station: "Painting", waiting: 7 });
  });
});

it("the week: what it finished, what earlier weeks left, and the days that passed open", () => {
  const cell = (req: number, painted: number) => ({ req, cut: req, weld: req, shb: req, painted, finish: painted, delivered: 0, na: 0, over: 0, osp: 0 }), row = (painted: number) => ({ bom: "B", mos: ["1"], items: { TANK: cell(10, painted) } });
  const day = (iso: string, label: string, isPast: boolean, ...rows: ReturnType<typeof row>[]) => ({ iso, label, isPast, isToday: false, rows });
  const week = { planNo: 51, req: 50, covered: 30, days: [day("2026-12-19-balance", "Balance", true, row(0), row(10)), day("2026-12-20", "Sunday 20 Dec", true, row(5), row(10)), day("2026-12-21", "Monday 21 Dec", true, row(10)), day("2026-12-24", "Thursday 24 Dec", false, row(0))] } as unknown as WeeklyPlanTracker;
  const w = weekSays(week)!;
  expect(w).toEqual({ week: 51, asked: 50, finished: 30, carried: 1, passed: [{ day: "Sunday", open: 1 }] });
  expect(weekTitle(w)).toBe("Week 51 finished 60% of its sheet");
  expect(weekSays(null)).toBeNull();
});

it("late orders: a day with no paper is a gap, and a line that had none is left out", () => {
  const days = ["2026-12-03", "2026-12-04", "2026-12-05"], lines = lateLines([{ day: days[0], line: "TR", late: 12 }, { day: days[2], line: "TR", late: 9 }], days, new Set([days[0], days[2]]), ["TR", "LV"]);
  expect(lines).toEqual([{ line: "TR", values: [12, null, 9] }]);
  expect(lateTitle(lines, days)).toBe("3 fewer late transformer orders than on 3 Dec");
  expect(lateTitle([], days)).toBe("No order was late this month");
  expect(lateTitle([], days, false)).toBe("No day of this month is recorded yet");
});

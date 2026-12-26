import { describe, expect, it } from "vitest";
import { dailyTitle, deptRows, deptTitle, lateLines, lateTitle, machineSums, machineTitle, planRoad, queueTitle, readyKey, roadsTitle, stationQueues, zeroIsSaid, type LinePlan, type QueueStep } from "./monthDashboard";
import type { MachineRow } from "./machineDays";

const DAYS = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
/** Friday is the day off: 27 working days in December 2026. */
const works = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5;
const plan = (over: Partial<LinePlan> = {}): LinePlan => ({ line: "TR", month: "December 2026", planned: 270, left: 90, workDays: 5, pace: { made: 70, days: 7 }, ...over });

describe("the plan's road (R016, R022, R023)", () => {
  const r = planRoad(plan(), DAYS, "2026-12-26", new Map([["2026-12-03", 20], ["2026-12-05", 45], ["2026-12-26", 999]]), works), at = (d: number) => d - 1;
  it("ends the month at the pace, and falls short when more a day is needed", () => {
    expect(r).toMatchObject({ done: 180, pace: 10, needs: 18, end: 230, state: "short" });
  });
  it("keeps the last figure over a day with no paper, and reads the day itself off the page", () => {
    expect([1, 3, 4, 5, 6, 26, 27].map((d) => r.finished[at(d)])).toEqual([null, 20, 20, 45, 45, 180, null]);
  });
  it("draws what is expected from the day on, a step a working day", () => {
    expect([25, 26, 27, 31].map((d) => r.expected[at(d)])).toEqual([null, 180, 190, 230]);
  });
  it("spreads the plan evenly over the working days, none on a Friday", () => {
    expect([1, 3, 4, 5, 31].map((d) => r.needed[at(d)])).toEqual([10, 30, 30, 40, 270]);
  });
  it("never goes over the plan, and says when it finishes, is finished, is not there or is not known", () => {
    expect(planRoad(plan({ left: 20 }), DAYS, "2026-12-26", new Map(), works)).toMatchObject({ end: 270, state: "finishes" });
    expect(planRoad(plan({ left: 0 }), DAYS, "2026-12-26", new Map(), works).state).toBe("finished");
    expect(planRoad(plan({ planned: 0, left: 0 }), DAYS, "2026-12-26", new Map(), works)).toMatchObject({ state: "none", end: null });
    expect(planRoad(plan({ pace: null }), DAYS, "2026-12-26", new Map(), works)).toMatchObject({ state: "unknown", end: null });
    expect(planRoad(plan({ workDays: 0 }), DAYS, "2026-12-31", new Map(), works)).toMatchObject({ state: "short", needs: null, end: 180 });
    expect(planRoad(plan({ workDays: 0, pace: null }), DAYS, "2026-12-31", new Map(), works)).toMatchObject({ state: "short", end: 180 });
  });
  it("heads the three with what they come to", () => {
    const of = (line: LinePlan["line"], over: Partial<LinePlan> = {}) => planRoad(plan({ line, ...over }), DAYS, "2026-12-26", new Map(), works);
    expect(roadsTitle([of("TR"), of("LV"), of("MB")])).toBe("At this pace no line finishes its December plan");
    expect(roadsTitle([of("TR"), of("LV", { left: 1 }), of("MB")])).toBe("At this pace the transformers and meter boxes will not finish the December plan");
    expect(roadsTitle([of("TR", { left: 1 }), of("LV", { left: 0 })])).toBe("Every December plan finishes at this pace");
    expect(roadsTitle([of("TR", { pace: null })])).toBe("Too few recorded days to say how December ends");
    expect(roadsTitle([of("TR", { workDays: 0, pace: null }), of("LV", { workDays: 0, left: 0 })])).toBe("The transformers did not finish the December plan");
    expect(roadsTitle([of("TR", { workDays: 0 }), of("LV", { workDays: 0 })])).toBe("No line finished its December plan");
    expect(roadsTitle([of("TR", { planned: 0, left: 0 })])).toBe("No line has a plan for this month");
  });
});

it("counts the days a line reached its target over the working days", () => {
  const p = (made: number | null, target: number | null, state: "made" | "unrecorded" = "made") => ({ day: "", state, made, target, diff: null });
  expect(dailyTitle({ line: "TR", points: [p(30, 30), p(29, 30), p(0, 30), p(null, 30, "unrecorded"), p(40, null)] })).toBe("Transformers reached the target on 1 of 3 working days with papers");
});

describe("the queues (R024)", () => {
  const q = (line: QueueStep["line"], component: string, stage: string, waiting: number, daysToClear: number | null): QueueStep => ({ line, component, stage, waiting, daysToClear });
  it("a station is as slow as its slowest component, and one with no pace comes last", () => {
    const rows = stationQueues([q("TR", "Tank", "Painting", 40, 4), q("TR", "Core", "Painting", 10, 9.5), q("LV", "CASE", "Painting", 6, 20), q("MB", "BODY", "Welding", 900, null), q("TR", "Tank", "Delivery", 0, 0), q("LV", "CASE", "Welding", 3, 1)], ["TR", "LV", "MB"],
      new Map([[readyKey("TR", "Painting"), 47], [readyKey("LV", "Painting"), 6], [readyKey("MB", "Welding"), 900]]));
    expect(rows.map((r) => [r.line, r.station, r.days, r.waiting])).toEqual([["LV", "Painting", 20, 6], ["TR", "Painting", 9.5, 47], ["MB", "Welding", null, 900]]);
    expect(queueTitle(rows)).toBe("Painting is the longest queue on two lines");
    expect(queueTitle(rows.slice(0, 1))).toBe("The longest queue is painting of the LV panels: 20 working days of CASE");
    expect(queueTitle([])).toBe("Nothing waits between the stations");
  });
});

describe("the departments", () => {
  const days = ["2026-12-03", "2026-12-04", "2026-12-05"], cell = (day: string, dept: string, achieved: number | null, group = "LV") => ({ day, group, dept, achieved });
  it("leaves the day off empty and names who finished nothing most", () => {
    const rows = deptRows([cell(days[0], "Painting", 0), cell(days[1], "Painting", 0), cell(days[2], "Painting", 0), cell(days[0], "Cutting", 0.456), cell(days[2], "Cutting", 1), cell(days[0], "Welding", 0.5, "TX")], days, works, ["TR", "LV"], { papers: [], none: days.map((day) => ({ day, dept: "Painting" })), mtr: new Set() });
    expect(rows.map((r) => [r.label, r.values])).toEqual([["Transformers: welding", [50, null, null]], ["LV panels: painting", [0, null, 0]], ["LV panels: cutting", [46, null, 100]]]);
    expect(deptTitle(rows)).toBe("Painting of the LV panels finished nothing on 2 of 2 working days");
    expect(deptTitle(rows.slice(2))).toBe("Cutting of the LV panels was under its target on 1 of 2 working days");
  });
});

it("a department's zero is one only when something of it came in (R025)", () => {
  const day = "2026-12-05", came = { papers: [{ day, line: "MB", stage: "Bending", machine: "B5-22" }, { day, line: "LV", stage: "Cutting", machine: "" }, { day, line: "MB", stage: "Grinding", machine: "" }], none: [{ day, dept: "painting" }], mtr: new Set(["2026-12-06"]) };
  const said = (line: LinePlan["line"], dept: string, on = day) => zeroIsSaid(line, dept, on, came);
  expect([said("MB", "Bending"), said("MB", "Pressing"), said("LV", "Bending"), said("MB", "Welding"), said("TR", "Painting"), said("TR", "Welding"), said("TR", "Delivery"), said("TR", "Delivery", "2026-12-06")]).toEqual([true, false, true, true, true, false, false, true]);
  const rows = deptRows([{ day, group: "TX", dept: "Welding", achieved: 0 }, { day: "2026-12-06", group: "TX", dept: "Welding", achieved: 0.4 }], [day, "2026-12-06"], works, ["TR"], came);
  expect(rows).toMatchObject([{ values: [null, 40], silent: 1 }]);
});

it("machines: what stood longest first, then the days worked", () => {
  const m = (machine: string, pieces: (number | null)[], stopped: number): MachineRow => ({ machine, centre: "", usual: null, days: pieces.map((p, i) => ({ day: String(i), pieces: p, far: null })), other: { pieces: 0, sheets: 0 }, stopped });
  const rows = machineSums([m("A", [1, null], 0), m("B", [null, 5], 12.04), m("C", [1, 2], 0), m("D", [null, null], 8)]);
  expect(rows.map((r) => [r.machine, r.worked, r.stood])).toEqual([["B", 1, 12], ["D", 0, 8], ["C", 2, 0], ["A", 1, 0]]);
  expect(machineTitle(rows, true)).toBe("B stood 12 of the 20 hours lost");
  expect(machineTitle(rows.slice(2), true)).toBe("No machine stood in these days");
  expect(machineTitle(rows, false)).toBe("4 machines worked");
});

it("late orders: a day with no paper is a gap, and a line that had none is left out", () => {
  const days = ["2026-12-03", "2026-12-04", "2026-12-05"], lines = lateLines([{ day: days[0], line: "TR", late: 12 }, { day: days[2], line: "TR", late: 9 }], days, new Set([days[0], days[2]]), ["TR", "LV"]);
  expect(lines).toEqual([{ line: "TR", values: [12, null, 9] }]);
  expect(lateTitle(lines, days)).toBe("3 fewer late transformer orders than on 3 Dec");
  expect(lateTitle([], days)).toBe("No order was late in these days");
});

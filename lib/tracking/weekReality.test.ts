import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, mtrLines, mtrOutOf, weeklyPlanLines, type MtrOut } from "./engine";
import { engineWeeklyTracker } from "./engineWeekly";
import { trTrackerRows } from "./oldTracker";
import type { WeeklyPlanCell, WeeklyPlanDay, WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import type { Item } from "@/lib/domain/constants";
import { DELAY_UNITS, delayOf, sheetModels, weekReality, type CellEnd, type RealityAsk } from "./weekReality";

// 46382 = Sat 26-12-2026; the plant is off on Fridays.
const SAT = 46382, isOff = (d: number) => d % 7 === 6;
const sheet = (rows: [week: number, soi: string, bom: string, day: number, component: string, qty: number][]) => weeklyPlanLines(rows.map(([w, soi, bom, day, c, q]) => [w, "MO1", soi, bom, day, c, q, ""]));
const out = (day: number, qty: number, more: Partial<MtrOut> = {}): MtrOut => ({ day, soi: "s1", bom: "b1", component: "Tank", qty, ...more });

describe("ADR 0144: the delay the plant really has", () => {
  const weekly = sheet([[51, "S1", "B1", SAT - 14, "TN", 10], [51, "S1", "B1", SAT - 10, "TN", 20]]);
  it("fills the oldest oven day first and takes the middle unit's delay", () => {
    // 10 units of the first day left 4 days late, 20 of the second 6 days late
    expect(delayOf(weekly, [out(SAT - 10, 10), out(SAT - 4, 20)], SAT)).toEqual({ days: 6, units: 30 });
    expect(delayOf(weekly, [out(SAT - 10, 10), out(SAT - 8, 10), out(SAT - 4, 10)], SAT)).toEqual({ days: 4, units: 30 });
  });
  it("knows nothing after the day asked, nor what left before the four weeks", () => {
    expect(delayOf(weekly, [out(SAT - 10, 10), out(SAT + 1, 20)], SAT)).toEqual({ days: null, units: 10 });
    const old = sheet([[40, "S1", "B1", SAT - 80, "TN", 50], [51, "S1", "B1", SAT - 10, "TN", 20]]);
    expect(delayOf(old, [out(SAT - 70, 50), out(SAT - 8, 20)], SAT)).toEqual({ days: 2, units: 20 });
  });
  it("says nothing on fewer units than an experience, and never a day before the sheet's", () => {
    expect(delayOf(weekly, [out(SAT - 9, DELAY_UNITS - 1)], SAT).days).toBeNull();
    expect(delayOf(weekly, [out(SAT - 14, 30)], SAT).days).toBe(0);
  });
  it("a line for two projects goes to the one the sheets name; another model or an unnamed project teaches nothing", () => {
    expect(delayOf(weekly, [out(SAT - 6, 30, { soi: "s0 & s1" })], SAT).units).toBe(30);
    expect(delayOf(weekly, [out(SAT - 6, 30, { bom: "b2" }), out(SAT - 6, 30, { soi: "s9" })], SAT)).toEqual({ days: null, units: 0 });
  });
});

describe("ADR 0144: what left, off the MTR", () => {
  it("a line for two projects is read against the models of both", () => {
    const lines = mtrLines([[SAT, "", "S0 & S1", "B1", "tank", "", "1", 5, "Done", ""], [SAT, "", "S1", "zzzz", "tank", "", "2", 1, "Done", ""]]);
    expect(mtrOutOf(lines, [{ item: "tank", part: "Tank" }], { s1: ["b1"], s0: ["b7", "b8"] })).toMatchObject([{ soi: "s0 & s1", bom: "b1", qty: 5 }, { soi: "s1", bom: "b1", qty: 1 }]);
  });
});

const cell = (req: number, cut = 0, weld = 0, shb = 0, finish = 0, more: Partial<WeeklyPlanCell> = {}): WeeklyPlanCell => ({ req, na: 0, osp: 0, over: 0, cut, weld, shb, finish, delivered: 0, mos: [], ...more });
const day = (iso: string, rows: [bom: string, items: Partial<Record<Item, WeeklyPlanCell>>][]): WeeklyPlanDay => ({ iso, label: iso, isToday: false, isPast: false, req: 0, covered: 0, items: [], rows: rows.map(([bom, items]) => ({ bom, soi: null, description: null, urgent: false, mos: ["MO1"], req: 0, items })) });
const plan = (...days: WeeklyPlanDay[]): WeeklyPlanTracker => ({ planNo: 52, planNos: [52], currentPlanNo: 52, days, req: 0, covered: 0 });
/** A component `done` now and through its last station after each working day at `perDay`. */
const end = (done: number, perDay: number, finish = SAT + 3, holdStage = "Painting"): CellEnd => ({ done, holdStage, finish, made: Array.from({ length: 12 }, (_, i) => done + perDay * (i + 1)) });
const ask = (more: Partial<RealityAsk> = {}): RealityAsk => ({ spent: SAT, papersTo: SAT, isOff, delay: { days: 8, units: 100 }, endOf: () => end(0, 2), held: () => "made", orderEnd: () => undefined, ...more });

describe("ADR 0148: the week beside each order's one expected finish", () => {
  it("counts the working days left to Thursday after the day that is spent", () => {
    const p = plan(day("2026-12-27", [["B1", { TN: cell(4, 4, 4, 4) }]]));
    expect(weekReality(p, ask())).toMatchObject({ until: "2026-12-31", workDays: 5, papersTo: "2026-12-26", left: 4, fits: 4, over: [] });
    expect(weekReality(p, ask({ spent: SAT + 2 })).workDays).toBe(3); // Sunday and Monday are gone, papers or not
    expect(weekReality(p, ask({ spent: SAT + 5 }))).toMatchObject({ until: "2027-01-07", workDays: 6 }); // Thursday is spent: the next week
  });
  it("what the calculation finishes by then goes to the order's oldest line first", () => {
    // six were finished before; one a day for five days: five of the ten left
    const p = plan(day("W52-balance", [["B1", { TN: cell(4, 4, 4, 4) }]]), day("2026-12-28", [["B1", { TN: cell(6, 6) }]]));
    const r = weekReality(p, ask({ endOf: () => end(6, 1, SAT + 13, "Welding") }));
    expect([r.rows["W52-balance|B1"].fits, r.rows["2026-12-28|B1"].fits]).toEqual([4, 1]);
    expect(r).toMatchObject({ left: 10, fits: 5, unknown: 0, over: [{ item: "TN", step: "Welding", units: 5 }] });
    expect(r.rows["2026-12-28|B1"].items.TN).toEqual({ left: 6, fits: 1, why: null, step: "Welding", finish: "2027-01-08" });
  });
  it("the row carries its order's own day, the same every page says, also when this week's parts fit", () => {
    const whole = { day: "2027-01-18", component: "Mono Box", at: "Cutting", unknown: [] };
    const r = weekReality(plan(day("2026-12-27", [["B1", { TN: cell(2, 2, 2, 2) }]])), ask({ orderEnd: () => whole }));
    expect(r.rows["2026-12-27|B1"]).toMatchObject({ left: 2, fits: 2, end: whole });
  });
  it("too few papers leave the row unsaid, never as fitting", () => {
    const r = weekReality(plan(day("2026-12-27", [["B1", { TN: cell(3, 3), TC: cell(2, 2, 2, 2) }]])), ask({ endOf: (_, c) => (c === "Tank" ? { ...end(0, 1), finish: null, made: null, holdStage: "Welding" } : end(0, 9)) }));
    expect(r.rows["2026-12-27|B1"]).toMatchObject({ left: 5, fits: null, end: null });
    expect(r).toMatchObject({ left: 5, fits: 2, unknown: 3, made: 0, offPlan: 0 });
    expect(r.rows["2026-12-27|B1"].why).toBe("papers");
  });
  it("an order that has it finished already, and one on no month plan, are named as that and never as too few papers", () => {
    const p = plan(day("2026-12-27", [["B1", { TN: cell(3, 3) }]])), none = { endOf: () => undefined };
    expect(weekReality(p, ask(none))).toMatchObject({ left: 3, fits: 0, unknown: 0, made: 3, offPlan: 0, rows: { "2026-12-27|B1": { fits: null, why: "made" } } });
    expect(weekReality(p, ask({ ...none, held: () => "noPlan" }))).toMatchObject({ unknown: 0, made: 0, offPlan: 3, rows: { "2026-12-27|B1": { fits: null, why: "noPlan" } } });
    expect(weekReality(p, ask({ ...none, held: (_, c) => (c === "Tank" ? "noPart" : "made") }))).toMatchObject({ made: 0, noPart: 3, rows: { "2026-12-27|B1": { why: "noPart" } } });
  });
  it("what is finished, not made or asked twice is no work", () => {
    const r = weekReality(plan(day("2026-12-27", [["B1", { CF: cell(4, 4, 4, 1), TN: cell(4, 4, 4, 4, 4), CB: cell(4, 0, 0, 0, 0, { na: 4 }) }]])), ask());
    expect(r.rows["2026-12-27|B1"]).toMatchObject({ left: 3, fits: 3 });
    expect(Object.keys(r.rows["2026-12-27|B1"].items)).toEqual(["CF"]);
  });
  it("an order of a model has its own row and day; the model's row is their sum and the last of their days", () => {
    const d = day("2026-12-27", [["B1", { TN: cell(6, 6, 6, 6) }]]), whole = (of: string) => ({ day: of, component: "Tank", at: "Painting", unknown: [] });
    d.rows[0].orders = [{ mo: "M1", urgent: false, req: 0, items: { TN: cell(4, 4, 4, 4) } }, { mo: "M2", urgent: false, req: 0, items: { TN: cell(2, 2, 2, 2) } }];
    const r = weekReality(plan(d), ask({ endOf: (mo) => (mo === "M1" ? end(0, 1) : end(0, 0.2)), orderEnd: (mo) => whole(mo === "M1" ? "2026-12-30" : "2027-01-09") }));
    expect([r.rows["2026-12-27|B1|M1"].fits, r.rows["2026-12-27|B1|M2"].fits, r.rows["2026-12-27|B1"].fits]).toEqual([4, 1, 5]);
    expect([r.rows["2026-12-27|B1|M1"].end?.day, r.rows["2026-12-27|B1"].end?.day]).toEqual(["2026-12-30", "2027-01-09"]);
    expect(r.left).toBe(6);
  });
});

// the shipped data: the two sides of the page agree
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
describe("on the shipped data", () => {
  const rd = ENG.logDays(inp)[0], run = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" }), weekly = weeklyPlanLines(inp.weekly), week = engineWeeklyTracker(weekly, trTrackerRows(run), null, rd);
  it("what is left is what the week shows as unfinished, and the MTR teaches a delay", () => {
    const delay = delayOf(weekly, mtrOutOf(mtrLines(inp.mtr), inp.settings.mtrItems, sheetModels(weekly)), rd);
    expect(delay.units).toBeGreaterThan(DELAY_UNITS);
    expect(delay.days).toBeGreaterThanOrEqual(0);
    const r = weekReality(week, ask({ spent: rd, papersTo: rd, delay }));
    expect(r.left).toBe(week.req - week.covered);
    expect(r.fits + r.over.reduce((s, o) => s + o.units, 0) + r.unknown + r.made + r.noPart + r.offPlan).toBe(r.left);
    for (const x of Object.values(r.rows)) { expect(x.fits!).toBeGreaterThanOrEqual(0); expect(x.fits!).toBeLessThanOrEqual(x.left); }
  });
});

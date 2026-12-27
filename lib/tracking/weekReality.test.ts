import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, mtrLines, mtrOutOf, weeklyPlanLines, type MtrOut } from "./engine";
import { engineWeeklyTracker } from "./engineWeekly";
import { trTrackerRows } from "./oldTracker";
import type { WeeklyPlanCell, WeeklyPlanDay, WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import type { Item } from "@/lib/domain/constants";
import { realityKey, type PaceStep } from "@/lib/domain/weekReality";
import { DELAY_UNITS, delayOf, sheetModels, weekReality, type RealityAsk } from "./weekReality";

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
const ask = (pace: Partial<Record<PaceStep, number>>, more: Partial<RealityAsk> = {}): RealityAsk => ({ day: SAT + 1, papersTo: SAT, isOff, delay: { days: 8, units: 100 }, pace: (_, s) => pace[s] ?? null, ...more });

describe("ADR 0144: what the stations reach by the week's end", () => {
  it("counts the working days left to Thursday, the day with papers spent", () => {
    const p = plan(day("2026-12-27", [["B1", { TN: cell(4, 4, 4, 4) }]]));
    expect(weekReality(p, ask({ Painting: 2 }))).toMatchObject({ until: "2026-12-31", workDays: 5, papersTo: "2026-12-26", left: 4, fits: 4, over: [] });
    // Sunday's papers are in: four days are left
    expect(weekReality(p, ask({ Painting: 2 }, { papersTo: SAT + 1 })).workDays).toBe(4);
    // Thursday's papers are in: the next week, from Saturday
    expect(weekReality(p, ask({ Painting: 2 }, { day: SAT + 5, papersTo: SAT + 5 }))).toMatchObject({ until: "2027-01-07", workDays: 6 });
    // no papers since Saturday, asked on Tuesday: Sunday and Monday are gone
    expect(weekReality(p, ask({ Painting: 2 }, { day: SAT + 3 })).workDays).toBe(3);
  });
  it("what stands ready goes before what is still on its way, then the sheet's order", () => {
    const p = plan(day("2026-12-27", [["ONWAY", { TN: cell(6, 6) }]]), day("2026-12-28", [["READY", { TN: cell(6, 6, 6, 6) }]]));
    const r = weekReality(p, ask({ Welding: 100, Painting: 2 })); // ten painted by Thursday
    expect(r.rows[realityKey("2026-12-28", "READY")]).toMatchObject({ left: 6, fits: 6 });
    expect(r.rows[realityKey("2026-12-27", "ONWAY")].items.TN).toMatchObject({ left: 6, fits: 4, step: "Painting" });
    expect(r).toMatchObject({ left: 12, fits: 10, over: [{ item: "TN", step: "Painting", units: 2 }] });
  });
  it("cutting keeps the sheet's order, what earlier weeks left first", () => {
    const p = plan(day("W52-balance", [["OLD", { TN: cell(5) }]]), day("2026-12-27", [["NEW", { TN: cell(5) }]]));
    const r = weekReality(p, ask({ Cutting: 1, Welding: 50, Painting: 50 }));
    expect([r.rows["W52-balance|OLD"].fits, r.rows["2026-12-27|NEW"].fits]).toEqual([5, 0]);
    expect(r.rows["2026-12-27|NEW"].items.TN!.step).toBe("Cutting");
  });
  it("leaves on the sheet's day and the delay, or when its stations reach it when that is later", () => {
    const p = plan(day("W52-balance", [["OLD", { TN: cell(4, 4, 4, 4) }]]), day("2026-12-27", [["B1", { TN: cell(4, 4, 4, 4) }]]), day("2026-12-28", [["LATE", { TN: cell(20, 20, 20, 20) }]]));
    const r = weekReality(p, ask({ Painting: 2 }));
    expect(r.rows["W52-balance|OLD"].leaves).toBe("2026-12-28"); // no oven day: two working days of painting
    expect(r.rows["2026-12-27|B1"].leaves).toBe("2027-01-04"); // 27-12 and 8 days
    expect(r.rows["2026-12-28|LATE"].leaves).toBe("2027-01-11"); // 28 units at 2 a day = 14 working days, Fridays off
    expect(weekReality(p, ask({ Painting: 2 }, { delay: { days: null, units: 3 } })).rows["2026-12-27|B1"].leaves).toBe("2026-12-30");
  });
  it("a station with no pace leaves the line unsaid, never as fitting", () => {
    const r = weekReality(plan(day("2026-12-27", [["B1", { TN: cell(3, 3), TC: cell(2, 2, 2, 2) }]])), ask({ Painting: 9 }));
    expect(r.rows["2026-12-27|B1"]).toMatchObject({ left: 5, fits: null, leaves: null });
    expect(r).toMatchObject({ left: 5, fits: 2, unknown: 3 });
  });
  it("the core frame ends at its shot blast; what is finished, not made or asked twice is no work", () => {
    const r = weekReality(plan(day("2026-12-27", [["B1", { CF: cell(4, 4, 4, 1), TN: cell(4, 4, 4, 4, 4), CB: cell(4, 0, 0, 0, 0, { na: 4 }) }]])), ask({ Painting: 1 }));
    expect(r.rows["2026-12-27|B1"]).toMatchObject({ left: 3, fits: 3 });
    expect(Object.keys(r.rows["2026-12-27|B1"].items)).toEqual(["CF"]);
  });
  it("an order of a model has its own row, and the model's row is their sum", () => {
    const d = day("2026-12-27", [["B1", { TN: cell(6, 6, 6, 6) }]]);
    d.rows[0].orders = [{ mo: "M1", urgent: false, req: 0, items: { TN: cell(4, 4, 4, 4) } }, { mo: "M2", urgent: false, req: 0, items: { TN: cell(2, 2, 2, 2) } }];
    const r = weekReality(plan(d), ask({ Painting: 1 }));
    expect([r.rows["2026-12-27|B1|M1"].fits, r.rows["2026-12-27|B1|M2"].fits, r.rows["2026-12-27|B1"].fits]).toEqual([4, 1, 5]);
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
    const r = weekReality(week, ask({ Cutting: 5, Welding: 5, Painting: 5 }, { day: rd, papersTo: rd, delay }));
    expect(r.left).toBe(week.req - week.covered);
    expect(r.fits + r.over.reduce((s, o) => s + o.units, 0) + r.unknown).toBe(r.left);
    for (const x of Object.values(r.rows)) { expect(x.fits!).toBeGreaterThanOrEqual(0); expect(x.fits!).toBeLessThanOrEqual(x.left); }
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { engineDayLabel, FIT_DEFAULTS, FIT_LIMITS, MANUAL_BASE_METHODS, nextWorkDayISO, PLAN_METHOD_LABEL, releasePasses, pickDay, rankCombos, whatIfDelta, whyFirst, type CompareRow } from "./plannerAdvice";

// The planner's comparison as the assistant reads it: ranked by the plant's
// rules in code (no late, most complete sets in the week, least carried over,
// fewest sheets, fewest programs), always the same order for the same results.

const day = (date: string, cs: number) => ({ day: engineDayLabel(date)!, date, complete_sets: cs });
const row = (plan_method: string, o: { late?: number; sets?: number[]; over?: number; nest?: Record<string, [number, number]> }): CompareRow => ({
  plan_method,
  kpis: { late_units: o.late ?? 0, week_end: "2026-12-09", overflow_units: { CF: o.over ?? 0 }, avg_set_day: 2, issued: 99 },
  // the last day is past the week end: its sets do not count
  per_day: [...(o.sets ?? [30, 30]).map((s, i) => day(`2026-12-0${5 + i}`, s)), day("2026-12-12", 50)],
  nest: Object.fromEntries(Object.entries(o.nest ?? { repeat_fill: [100, 5] }).map(([m, [sheets, programs]]) => [m, { sheets, programs, scrap_pct: 10 }])),
});

describe("rankCombos", () => {
  it("puts no late before everything, then the week's complete sets, then carry-over, then sheets", () => {
    const r = rankCombos([
      row("as_file", { late: 2, sets: [30, 30], nest: { repeat_fill: [50, 1] } }),
      row("by_model", { sets: [30, 20], nest: { repeat_fill: [80, 3] } }),
      row("complete_sets", { sets: [30, 30], over: 4, nest: { repeat_fill: [70, 3] } }),
      row("least_scrap", { sets: [30, 30], nest: { operator: [90, 4], hybrid: [85, 6] } }),
    ]);
    expect(r.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual([
      "least_scrap/hybrid", "least_scrap/operator", "complete_sets/repeat_fill", "by_model/repeat_fill", "as_file/repeat_fill",
    ]);
    expect(r[0]).toMatchObject({ rank: 1, week_complete_sets: 60, late_units: 0, overflow_units: 0, sheets: 85 });
    expect(whyFirst(r[0], r[1])).toBe("fewer sheets (85 vs 90)");
    expect(whyFirst(r[2], r[3])).toBe("more complete sets in the week (60 vs 50)");
  });
  it("breaks a full tie by the engine's method order, so the same results rank the same", () => {
    const tie = { sets: [30, 30], nest: { auto: [80, 2] as [number, number], operator: [80, 2] as [number, number] } };
    const a = rankCombos([row("least_scrap", tie), row("by_model", tie)]);
    const b = rankCombos([row("by_model", tie), row("least_scrap", tie)]);
    expect(a).toEqual(b);
    expect(a.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual(["by_model/operator", "by_model/auto", "least_scrap/operator", "least_scrap/auto"]);
    expect(whyFirst(a[0], a[1])).toMatch(/tie/);
  });
  it("leaves out a method that failed or is not the engine's, and never ranks a missing nesting on sheets", () => {
    const r = rankCombos([{ plan_method: "by_model", error: "boom" }, { ...row("as_file", {}), nest: null }, row("mystery", {}), row("least_scrap", { nest: { auto: [120, 9] } })]);
    expect(r.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual(["least_scrap/auto", "as_file/null"]);
    expect(r[1]).toMatchObject({ sheets: null, programs: null });
  });
  it("ranks Fit the nesting beside the four, and keeps it out of the Manual plan's starting methods (ADR 0067)", () => {
    const r = rankCombos([row("by_model", { sets: [30, 20] }), row("fit_nesting", { sets: [45, 40] })]);
    expect(r.map((c) => c.plan_method)).toEqual(["fit_nesting", "by_model"]);
    expect(whyFirst(r[0], r[1])).toBe("more complete sets in the week (85 vs 50)");
    expect(PLAN_METHOD_LABEL.fit_nesting).toBe("Fit the nesting (sheets a day)");
    expect(MANUAL_BASE_METHODS).toEqual(["as_file", "by_model", "complete_sets", "least_scrap"]);
  });
  it("names the earlier finish when only the average set day differs", () => {
    const a = { rank: 1, plan_method: "by_model", nest_method: "auto", week_complete_sets: 1, late_units: 0, overflow_units: 0, sheets: 1, scrap_pct: 1, programs: 1, avg_set_day: 2.1 } as const;
    expect(whyFirst(a, { ...a, avg_set_day: 2.4 })).toMatch(/earlier/);
  });
});

describe("days", () => {
  it("labels a date as the engine does and finds a day by date or label", () => {
    expect(engineDayLabel("2026-12-06")).toBe("06-Dec Sun");
    const days = [day("2026-12-05", 1), day("2026-12-06", 2)];
    expect(pickDay(days, "2026-12-06")?.complete_sets).toBe(2);
    expect(pickDay(days, "05-dec sat")?.complete_sets).toBe(1);
    expect(pickDay(days, "2026-12-07")).toBeNull();
  });
  it("starts on the next working day, skipping Friday", () => {
    expect(nextWorkDayISO("2026-12-03")).toBe("2026-12-05"); // Thursday → Saturday
    expect(nextWorkDayISO("2026-12-05")).toBe("2026-12-06");
  });
});

describe("whatIfDelta", () => {
  it("lists only what changed, carry-over summed", () => {
    expect(whatIfDelta({ days: 5, late_units: 0, overflow_units: { CF: 1 } }, { days: 6, late_units: 0, overflow_units: { CF: 3, TN: 2 } })).toEqual([
      { kpi: "days", base: 5, scenario: 6 }, { kpi: "overflow_units", base: 1, scenario: 5 },
    ]);
  });
});

describe("releasePasses", () => {
  it("is a release check passed in full: every item PASS and the RELEASE line OK", () => {
    expect(releasePasses({ passed: 12, total: 12, verdict: "RELEASE OK" })).toBe(true);
    expect(releasePasses({ passed: 11, total: 12, verdict: "RELEASE OK" })).toBe(false);
    expect(releasePasses({ passed: 12, total: 12, verdict: "RELEASE BLOCKED" })).toBe(false);
    expect(releasePasses({ passed: 0, total: 0, verdict: "RELEASE OK" })).toBe(false);
    expect(releasePasses({ passed: 12, total: 12, verdict: null })).toBe(false);
    expect(releasePasses(null)).toBe(false);
  });
});

describe("the settings of Fit the nesting (ADR 0067)", () => {
  it("are the rule's own defaults and ranges, for the assistant and on the planner's screen", () => {
    const rule = readFileSync("planner/97_App/engine/scheduler/fit_nesting.py", "utf8");
    const dflt = { sheets_per_day: Number(rule.match(/^SHEETS_PER_DAY = (\d+)/m)![1]), change_min: Number(rule.match(/^CHANGE_MIN = (\d+)/m)![1]) };
    const [s0, s1, c0, c1] = rule.match(/^LIMITS = dict\(sheets_per_day=\((\d+), (\d+)\), change_min=\((\d+), (\d+)\)\)/m)!.slice(1).map(Number);
    expect(FIT_DEFAULTS).toEqual(dflt);
    expect(FIT_LIMITS).toEqual({ sheets_per_day: [s0, s1], change_min: [c0, c1] });
    const screen = readFileSync("planner/97_App/web/components/planner/Methods.tsx", "utf8");
    expect(screen).toContain(`FIT_DEFAULT: FitSettings = { sheets_per_day: ${dflt.sheets_per_day}, change_min: ${dflt.change_min} }`);
    expect(screen).toContain(`FIT_LIMITS = { sheets_per_day: [${s0}, ${s1}], change_min: [${c0}, ${c1}] }`);
  });
});

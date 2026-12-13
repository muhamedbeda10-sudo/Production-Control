import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { engineDayLabel, FIT_DEFAULTS, FIT_LIMITS, FIT_MAX_LINES, fitBody, MANUAL_BASE_METHODS, nextWorkDayISO, PLAN_METHOD_LABEL, PLAN_METHODS, releasePasses, pickDay, rankCombos, whatIfDelta, whyFirst, type CompareRow } from "./plannerAdvice";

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
      row("fit_nesting", { late: 2, sets: [30, 30], nest: { repeat_fill: [50, 1] } }),
      row("by_model", { sets: [30, 30], nest: { operator: [90, 4], hybrid: [85, 6] } }),
    ]);
    expect(r.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual(["by_model/hybrid", "by_model/operator", "fit_nesting/repeat_fill"]);
    expect(r[0]).toMatchObject({ rank: 1, week_complete_sets: 60, late_units: 0, overflow_units: 0, sheets: 85 });
    expect(whyFirst(r[0], r[1])).toBe("fewer sheets (85 vs 90)");
    expect(whyFirst(r[1], r[2])).toBe("fewer late units (0 vs 2)");
    const sets = rankCombos([row("by_model", { sets: [30, 20], nest: { repeat_fill: [80, 3] } }), row("fit_nesting", { sets: [30, 30], over: 4, nest: { repeat_fill: [70, 3] } })]);
    expect(whyFirst(sets[0], sets[1])).toBe("more complete sets in the week (60 vs 50)");
    const over = rankCombos([row("by_model", { over: 4, nest: { repeat_fill: [70, 3] } }), row("fit_nesting", { nest: { repeat_fill: [80, 3] } })]);
    expect(whyFirst(over[0], over[1])).toBe("fewer units carried past the week (0 vs 4)");
  });
  it("breaks a full tie by the engine's method order, so the same results rank the same", () => {
    const tie = { sets: [30, 30], nest: { auto: [80, 2] as [number, number], operator: [80, 2] as [number, number] } };
    const a = rankCombos([row("fit_nesting", tie), row("by_model", tie)]);
    const b = rankCombos([row("by_model", tie), row("fit_nesting", tie)]);
    expect(a).toEqual(b);
    expect(a.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual(["by_model/operator", "by_model/auto", "fit_nesting/operator", "fit_nesting/auto"]);
    expect(whyFirst(a[0], a[1])).toMatch(/tie/);
  });
  it("leaves out a method that failed or is not the engine's (ADR 0073: the removed ones too), and never ranks a missing nesting on sheets", () => {
    const r = rankCombos([{ plan_method: "by_model", error: "boom" }, { ...row("fit_nesting", {}), nest: null }, row("mystery", {}),
      row("as_file", {}), row("complete_sets", {}), row("least_scrap", { nest: { auto: [1, 1] } })]);
    expect(r.map((c) => `${c.plan_method}/${c.nest_method}`)).toEqual(["fit_nesting/null"]);
    expect(r[0]).toMatchObject({ sheets: null, programs: null });
  });
  it("ranks Fit the nesting beside Batch by model, and keeps it out of the Manual plan's starting methods (ADR 0067)", () => {
    const r = rankCombos([row("by_model", { sets: [30, 20] }), row("fit_nesting", { sets: [45, 40] })]);
    expect(r.map((c) => c.plan_method)).toEqual(["fit_nesting", "by_model"]);
    expect(whyFirst(r[0], r[1])).toBe("more complete sets in the week (85 vs 50)");
    expect(PLAN_METHOD_LABEL.fit_nesting).toBe("Fit the nesting (sheets a day)");
    expect(MANUAL_BASE_METHODS).toEqual(["by_model"]);
  });
  it("names the planner's own plan methods (ADR 0073)", () => {
    const runner = readFileSync("planner/97_App/core/runner.py", "utf8");
    const auto = [...runner.match(/^AUTO_PLAN_METHODS = \(([^)]*)\)/m)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
    const fit = runner.match(/^FIT_METHOD = '(\w+)'/m)![1];
    expect([...MANUAL_BASE_METHODS]).toEqual(auto);
    expect([...PLAN_METHODS]).toEqual([...auto, fit]);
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
    expect(FIT_MAX_LINES).toBe(Number(rule.match(/^MAX_LINES = (\d+)/m)![1]));
  });
});

describe("the plan's own inputs on its order lines (ADR 0069)", () => {
  const lines = [
    { model: "44004E13M12", so: "SO-1", mo: "PF01/MO/45409" }, { model: "44004E13M12", so: "SO-2", mo: "47604-002" },
    { model: "14002E13M13", so: "SO-3", mo: "44773", units: 21 }, { model: "14002E13M13", so: "SO-3", mo: "44773", assy: "TC" },   // a backlog row per assembly: one line
    { model: "A", so: "SO-9", mo: "50000" }, { model: "B", so: "SO-9", mo: "50000" },
  ];
  it("each order the person names becomes the planner's own line, in the order named", () => {
    expect(fitBody("fit_nesting", { sheets_per_day: 80, orders_first: [{ mo: "44773" }, { mo: " 45409 " }], oven_days: [{ mo: "47604-002", day: "2026-12-16" }] }, lines)).toEqual({ fit: {
      sheets_per_day: 80, change_min: 15,
      orders_first: [{ model: "14002E13M13", so: "SO-3", mo: "44773" }, { model: "44004E13M12", so: "SO-1", mo: "PF01/MO/45409" }],   // the short MO names the plan's own
      oven_days: [{ model: "44004E13M12", so: "SO-2", mo: "47604-002", day: "2026-12-16" }],
    } });
    expect(fitBody("fit_nesting", { orders_first: [], oven_days: [] }, lines)).toEqual({ fit: { sheets_per_day: 90, change_min: 15 } });   // nothing named = nothing sent
    expect(fitBody("by_model", { orders_first: [{ mo: "45409" }] }, lines)).toEqual({});
  });
  it("a name that is no line, more than one line, or listed twice is refused in words", () => {
    expect(fitBody("fit_nesting", { orders_first: [{ mo: "99999" }] }, lines)).toMatch(/MO 99999 is not an order line/);
    expect(fitBody("fit_nesting", { orders_first: [{ mo: "50000" }] }, lines)).toMatch(/on 2 order lines \(A \/ SO-9 \/ 50000; B \/ SO-9 \/ 50000\): name its model or SO/);
    expect(fitBody("fit_nesting", { orders_first: [{ mo: "50000", model: " b" }] }, lines)).toEqual({ fit: { sheets_per_day: 90, change_min: 15, orders_first: [{ model: "B", so: "SO-9", mo: "50000" }] } });
    expect(fitBody("fit_nesting", { oven_days: [{ mo: "45409", day: "2026-12-16" }, { mo: "pf01/mo/45409", so: "SO-1", day: "2026-12-17" }] }, lines)).toMatch(/listed twice in the oven days/);
  });
});

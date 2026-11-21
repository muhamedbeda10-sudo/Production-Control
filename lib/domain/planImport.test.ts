import { describe, expect, it } from "vitest";
import {
  PLAN_IMPORT_MAX_TURNS, checkPlanParams, checkPlanTurns, planImportPrompt, planKindLine, planKindPerm, planParamsWords, planReadOutput,
  resolvePlanRead, workbookDigest, type PlanRead,
} from "./planImport";

const TODAY = "2026-11-21";
const SHEETS = ["week-29", "Summary"];
const read = (o: Partial<PlanRead> = {}): PlanRead => ({ kind: "weekly_tr", sheet: "week-29", month: "", planNo: 29, startDate: "2026-11-28", understood: "خطة أسبوعية", questions: [], ...o });

describe("planKindLine / planKindPerm", () => {
  it("files each kind under its line and plan, and imports it under its own key", () => {
    expect(planKindLine("monthly_lv_mb")).toEqual({ line: "LV", family: "MB" });
    expect(planKindLine("monthly_lv_panels")).toEqual({ line: "LV", family: "" });
    expect(planKindLine("weekly_tr")).toEqual({ line: "TR", family: "" });
    expect(planKindPerm("weekly_tr")).toBe("plans.import");
    expect(planKindPerm("monthly_tr")).toBe("plans.import");
    expect(planKindPerm("monthly_lv_mb")).toBe("lv.import");
  });
});

describe("workbookDigest", () => {
  it("addresses each non-empty cell, says what the parsers read, and caps the rows", () => {
    const grid: unknown[][] = [["Weekly plan 29", null], [], [null, "MO", new Date("2026-11-28T00:00:00Z")]];
    for (let i = 0; i < 40; i++) grid.push([`B${i}`]);
    const d = workbookDigest("Plan 29.xlsx", [{ name: "week-29", grid, signals: { monthlyTrRows: 0, monthlyLvRows: 0, weeklyRows: 12 } }]);
    expect(d).toContain("File name: Plan 29.xlsx");
    expect(d).toContain('=== Sheet "week-29" — 43 rows');
    expect(d).toContain("weekly schedule 12");
    expect(d).toContain("1\tA:Weekly plan 29");
    expect(d).toContain("3\tB:MO | C:2026-11-28");
    expect(d).not.toMatch(/^2\t/m); // an empty row is left out
    expect(d).toContain("… 13 more rows");
  });
  it("names the sheets it leaves out", () => {
    const sheets = Array.from({ length: 14 }, (_, i) => ({ name: `S${i}`, grid: [["x"]], signals: { monthlyTrRows: 0, monthlyLvRows: 0, weeklyRows: 0 } }));
    expect(workbookDigest("f.xlsx", sheets)).toContain("… 2 more sheets, not shown");
  });
});

describe("planImportPrompt", () => {
  it("tells the model the day, the plans already in, and never to guess", () => {
    const p = planImportPrompt({ todayISO: TODAY, weeklyPlans: [{ planNo: 28, startISO: "2026-11-21" }], months: { TR: ["November 2026"], LV: [] } });
    expect(p).toContain("2026-11-21");
    expect(p).toContain("plan 28 from 2026-11-21");
    expect(p).toContain("Never guess");
  });
});

describe("planReadOutput", () => {
  const reply = (text: string, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "text", text }] });
  it("reads the JSON, capping the questions", () => {
    const r = planReadOutput(reply(JSON.stringify({ ...read(), questions: ["a", "", "b", "c", "d"] })));
    expect(r).toMatchObject({ kind: "weekly_tr", planNo: 29, questions: ["a", "b", "c"] });
  });
  it("trusts nothing refused, cut off or not JSON", () => {
    expect(planReadOutput(reply("{}", "refusal"))).toBeNull();
    expect(planReadOutput(reply('{"kind":', "max_tokens"))).toBeNull();
    expect(planReadOutput(reply("not json"))).toBeNull();
  });
});

describe("checkPlanParams", () => {
  it("takes a weekly plan with its number, a real first day and a sheet of the workbook", () => {
    expect(checkPlanParams(read({ sheet: "WEEK-29 " }), SHEETS, TODAY)).toEqual({ params: { kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" } });
  });
  it("asks for what is missing or wrong", () => {
    const r = checkPlanParams(read({ sheet: "", planNo: 0, startDate: "2026-02-30" }), SHEETS, TODAY);
    expect("problems" in r && r.problems).toHaveLength(3);
    const far = checkPlanParams(read({ startDate: "2027-06-01" }), SHEETS, TODAY);
    expect("problems" in far && far.problems[0]).toContain("بعيد");
    expect(checkPlanParams(read({ kind: "something" }), SHEETS, TODAY)).toHaveProperty("problems");
  });
  it("takes a monthly plan with its month; the only sheet when none is named", () => {
    expect(checkPlanParams({ kind: "monthly_lv_mb", sheet: "", month: "2026-12" }, ["MB"], TODAY)).toEqual({ params: { kind: "monthly_lv_mb", sheet: "MB", month: "2026-12" } });
    expect(checkPlanParams({ kind: "monthly_tr", sheet: "MB", month: "December" }, ["MB"], TODAY)).toHaveProperty("problems");
  });
});

describe("resolvePlanRead", () => {
  it("is ready only when the model asks nothing and the checks hold", () => {
    expect(resolvePlanRead(read(), SHEETS, TODAY)).toEqual({ params: { kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }, questions: [] });
    expect(resolvePlanRead(read({ questions: ["هي خطة 29؟"] }), SHEETS, TODAY)).toEqual({ params: null, questions: ["هي خطة 29؟"] });
    expect(resolvePlanRead(read({ planNo: 0 }), SHEETS, TODAY)).toEqual({ params: null, questions: ["رقم الخطة الأسبوعية كام؟"] });
  });
});

describe("checkPlanTurns", () => {
  it("takes the model's read then the person's answer, alternating, ending on an answer", () => {
    expect(checkPlanTurns([])).toEqual([]);
    expect(checkPlanTurns([{ role: "assistant", text: "{}" }, { role: "user", text: " خطة 29 " }])).toEqual([{ role: "assistant", text: "{}" }, { role: "user", text: "خطة 29" }]);
  });
  it("refuses a conversation the page could not have sent", () => {
    expect(checkPlanTurns([{ role: "user", text: "x" }])).toBeNull();
    expect(checkPlanTurns([{ role: "assistant", text: "{}" }])).toBeNull();
    expect(checkPlanTurns([{ role: "assistant", text: "{}" }, { role: "user", text: "x".repeat(2000) }])).toBeNull();
    expect(checkPlanTurns(Array.from({ length: PLAN_IMPORT_MAX_TURNS + 2 }, (_, i) => ({ role: i % 2 ? "user" : "assistant", text: "x" })))).toBeNull();
    expect(checkPlanTurns("nope")).toBeNull();
  });
});

describe("planParamsWords", () => {
  it("says the import in a line", () => {
    expect(planParamsWords({ kind: "monthly_tr", sheet: "Plan", month: "2026-12" })).toBe("Monthly plan — Transformers · December 2026 · sheet “Plan”");
    expect(planParamsWords({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" })).toContain("plan 29 · from 2026-11-28");
  });
});

import { describe, expect, it } from "vitest";
import { checkPlanParams, planParamsWords } from "./planImport";

const TODAY = "2026-11-21";
const SHEETS = ["week-29", "Summary"];
const read = (o: Record<string, unknown> = {}) => ({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28", ...o });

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
  it("takes the only sheet when none is named, and refuses a monthly plan", () => {
    expect(checkPlanParams(read({ sheet: "" }), ["week-29"], TODAY)).toEqual({ params: { kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" } });
    const monthly = checkPlanParams({ kind: "monthly_tr", sheet: "Plan", planNo: 0, startDate: "" }, ["Plan"], TODAY);
    expect("problems" in monthly && monthly.problems[0]).toContain("Plan Tracker");
  });
});

describe("planParamsWords", () => {
  it("says the import in a line", () => {
    expect(planParamsWords({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" })).toContain("plan 29 · from 2026-11-28");
  });
});

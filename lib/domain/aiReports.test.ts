import { describe, expect, it } from "vitest";
import {
  REPORT_LIMITS, REPORT_PERIOD_LABEL, cleanReportHead, formProblem, mergeReportSpec, reportSpecProblem, periodOf, readReportSpec, reportKindOf, resolveReportPeriod, sameReportName, sheetForPeriod, type ReportSpec,
} from "./aiReports";

// Saved reports: the period read against the day a report runs, the dated
// inputs it fills on each sheet, and a spec checked and cleaned.

describe("a report's period", () => {
  // 2026-11-03 is a Tuesday; the plant's week starts on Saturday 2026-10-31
  const today = "2026-11-03";

  it("reads each period against the day it runs", () => {
    expect(resolveReportPeriod("today", today)).toMatchObject({ from: today, to: today, month: "2026-11", monthLabel: "November 2026" });
    expect(resolveReportPeriod("yesterday", today)).toMatchObject({ from: "2026-11-02", to: "2026-11-02" });
    expect(resolveReportPeriod("thisWeek", today)).toMatchObject({ from: "2026-10-31", to: today });
    expect(resolveReportPeriod("lastWeek", today)).toMatchObject({ from: "2026-10-24", to: "2026-10-30" });
    expect(resolveReportPeriod("last7", today)).toMatchObject({ from: "2026-10-28", to: today });
    expect(resolveReportPeriod("last30", today)).toMatchObject({ from: "2026-10-05", to: today });
    expect(resolveReportPeriod("thisMonth", today)).toMatchObject({ from: "2026-11-01", to: today, month: "2026-11" });
    expect(resolveReportPeriod("lastMonth", today)).toMatchObject({ from: "2026-10-01", to: "2026-10-31", month: "2026-10", monthLabel: "October 2026" });
    // the first of a month: last month is whole, this month its one day
    expect(resolveReportPeriod("lastMonth", "2026-12-01")).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolveReportPeriod("thisMonth", "2026-12-01")).toMatchObject({ from: "2026-12-01", to: "2026-12-01" });
  });

  it("fills a sheet's dated inputs by what it takes, never over what it fixes", () => {
    const p = resolveReportPeriod("lastMonth", today);
    expect(sheetForPeriod({ sheet: "daily_log", line: "TR" }, ["line", "from", "to", "q"], p)).toEqual({ sheet: "daily_log", line: "TR", from: "2026-10-01", to: "2026-10-31" });
    expect(sheetForPeriod({ sheet: "daily_log", from: "2026-09-01", to: "2026-09-10" }, ["from", "to"], p)).toEqual({ sheet: "daily_log", from: "2026-09-01", to: "2026-09-10" });
    expect(sheetForPeriod({ sheet: "material_dashboard", allTime: true }, ["from", "to", "allTime"], p)).toEqual({ sheet: "material_dashboard", allTime: true });
    expect(sheetForPeriod({ sheet: "material_dashboard", allTime: false }, ["from", "to", "allTime"], p)).toEqual({ sheet: "material_dashboard", allTime: false, from: "2026-10-01", to: "2026-10-31" });
    // the Consumables dashboard takes from/to beside its address, like the other dated sheets
    expect(sheetForPeriod({ sheet: "consumables_dashboard", address: "dept=WeldingTX" }, ["address", "from", "to"], p)).toEqual({ sheet: "consumables_dashboard", address: "dept=WeldingTX", from: "2026-10-01", to: "2026-10-31" });
    expect(sheetForPeriod({ sheet: "powder_scrap" }, ["month"], p)).toEqual({ sheet: "powder_scrap", month: "2026-10" });
    expect(sheetForPeriod({ sheet: "shift_attendance" }, ["day", "section"], p)).toEqual({ sheet: "shift_attendance", day: "2026-10-31" });
    expect(sheetForPeriod({ sheet: "material" }, ["line", "planMonth"], p)).toEqual({ sheet: "material", planMonth: "October 2026" });
    expect(sheetForPeriod({ sheet: "consumables_limits", tab: "Limits" }, [], p)).toEqual({ sheet: "consumables_limits", tab: "Limits" });
    expect(sheetForPeriod({ sheet: "closeout_log", tab: "Close-out" }, ["from", "to"], p)).toEqual({ sheet: "closeout_log", tab: "Close-out", from: "2026-10-01", to: "2026-10-31" });
  });

  it("reads exact days as a period, and labels every period as the slicers do", () => {
    expect(periodOf("2026-09-01", "2026-10-15")).toEqual({ from: "2026-09-01", to: "2026-10-15", month: "2026-10", monthLabel: "October 2026" });
    expect(REPORT_PERIOD_LABEL.lastWeek).toBe("Last week");
    expect(REPORT_PERIOD_LABEL.last7).toBe("Last 7 days");
  });
});

describe("a report's head and spec", () => {
  it("cleans the name, description and instruction, within their limits", () => {
    expect(cleanReportHead({ name: "  Monthly   material ", about: " nesting vs used ", instruction: "  Summary in Arabic.\n\nA chart per department. ", fileName: "material-pack.xlsx", layout: " ## Output\n| Dept | TN | TC |\n " }))
      .toEqual({ name: "Monthly material", about: "nesting vs used", instruction: "Summary in Arabic.\n\nA chart per department.", fileName: "material-pack", layout: "## Output\n| Dept | TN | TC |" });
    expect(cleanReportHead({ name: "x", layout: "y".repeat(REPORT_LIMITS.layout + 1) })).toEqual({ error: expect.stringContaining(String(REPORT_LIMITS.layout)) });
    expect(cleanReportHead({ name: " " })).toEqual({ error: expect.stringContaining("name") });
    expect(cleanReportHead({ name: "x".repeat(REPORT_LIMITS.name + 1) })).toEqual({ error: expect.stringContaining(String(REPORT_LIMITS.name)) });
    expect(cleanReportHead({ name: "x", instruction: "y".repeat(REPORT_LIMITS.instruction + 1) })).toEqual({ error: expect.stringContaining(String(REPORT_LIMITS.instruction)) });
    expect(cleanReportHead({ name: "x" })).toEqual({ name: "x", about: "", instruction: "", fileName: "", layout: "" });
    expect(cleanReportHead({ name: "a\u0000b\tc" })).toMatchObject({ name: "a b c" });
  });

  it("knows the same name whatever its case and spacing", () => {
    expect(sameReportName("Monthly  Material", "monthly material")).toBe(true);
    expect(sameReportName("Monthly material", "Monthly material 2")).toBe(false);
  });

  it("reads a kept spec back, and refuses what is not one", () => {
    expect(readReportSpec({ sheets: [{ sheet: "daily_log", tab: "Log" }], period: "lastMonth", style: { title: "T" }, fileName: "f", instruction: "i" }))
      .toEqual({ sheets: [{ sheet: "daily_log", tab: "Log" }], period: "lastMonth", style: { title: "T" }, fileName: "f", instruction: "i" });
    expect(readReportSpec({ sheets: [{ sheet: "daily_log" }], period: "nope", style: "x" })).toEqual({ sheets: [{ sheet: "daily_log" }] });
    expect(readReportSpec({ sheets: [] })).toBeNull();
    // a format: no sheets, no layout — a model file's look alone
    const format = { sheets: [], style: { look: { from: "m.xlsx", headerRow: 1, columns: [{ name: "SOI", header: {}, body: {} }] } } };
    expect(readReportSpec(format)).toEqual(format);
    expect(reportKindOf(readReportSpec(format)!)).toBe("format");
    expect(readReportSpec({ sheets: [], style: { look: { columns: [] } } })).toBeNull();
    // a form: its workbook's name alone makes it one, its layout the filling map
    const kept = { sheets: [], form: { name: "Daily_Report.xlsx" }, layout: "B2: the day", period: "yesterday" };
    expect(readReportSpec(kept)).toEqual(kept);
    expect(reportKindOf(readReportSpec(kept)!)).toBe("form");
    expect(readReportSpec({ sheets: [], form: { name: "Daily_Report.xlsx" } })).toEqual({ sheets: [], form: { name: "Daily_Report.xlsx" } });
    expect(readReportSpec({ sheets: [], form: { name: " " } })).toBeNull();
    expect(readReportSpec({ sheets: [], form: "Daily_Report.xlsx" })).toBeNull();
    expect(readReportSpec({})).toBeNull();
    expect(readReportSpec({ sheets: [{ tab: "no kind" }] })).toBeNull();
    expect(readReportSpec({ layout: "   " })).toBeNull();
    expect(readReportSpec({ sheets: Array.from({ length: REPORT_LIMITS.sheets + 1 }, () => ({ sheet: "query" })) })).toBeNull();
    expect(readReportSpec("sheets")).toBeNull();
    expect(readReportSpec(null)).toBeNull();
  });

  it("keeps a written report by its layout alone, or beside its sheets", () => {
    const layout = "# Daily production\n## 1) Transformers\n| Department | TN | TC | Total pcs |\nrows: Cut, Welding, ShotBlast, Painting, Delivered\ndata: daily_log for the period";
    expect(readReportSpec({ layout, period: "yesterday" })).toEqual({ sheets: [], period: "yesterday", layout });
    expect(readReportSpec({ sheets: [{ sheet: "daily_log" }], layout })).toEqual({ sheets: [{ sheet: "daily_log" }], layout });
    expect(reportKindOf({ sheets: [], layout })).toBe("written");
    expect(reportKindOf({ sheets: [{ sheet: "daily_log" }], layout })).toBe("both");
    expect(reportKindOf({ sheets: [{ sheet: "daily_log" }] })).toBe("file");
  });

});

describe("what a report must be", () => {
  it("makes something: sheets, a layout, a look or a form — and a form comes with no sheets", () => {
    expect(reportSpecProblem({ sheets: [{ sheet: "daily_log" }] })).toBeNull();
    expect(reportSpecProblem({ sheets: [], layout: "# Title" })).toBeNull();
    expect(reportSpecProblem({ sheets: [], form: { name: "Daily.xlsx" } })).toBeNull();
    expect(reportSpecProblem({ sheets: [], layout: "  " })).toContain("needs its sheets");
    expect(reportSpecProblem({ sheets: [] })).toContain("a form to fill in");
    expect(reportSpecProblem({ sheets: [{ sheet: "daily_log" }], form: { name: "Daily.xlsx" } })).toContain("takes no sheets");
    // read back the same way: a form with sheets beside it is not a report
    expect(readReportSpec({ sheets: [{ sheet: "daily_log" }], form: { name: "Daily.xlsx" } })).toBeNull();
  });

  it("keeps as a form only an .xlsx within a form's size", () => {
    expect(formProblem({ name: "Daily Report.XLSX", size: 40_000 })).toBeNull();
    expect(formProblem({ name: "Daily.xlsm", size: 40_000 })).toContain("only an .xlsx is");
    expect(formProblem({ name: "Daily.csv", size: 40 })).toContain("only an .xlsx is");
    expect(formProblem({ name: "Daily.xlsx", size: 3 * 1024 * 1024 })).toContain("at most");
  });
});

describe("a saved report changed in part", () => {
  const look = { from: "m.xlsx", headerRow: 1, columns: [{ name: "SOI", header: {}, body: {} }] };
  const saved = {
    sheets: [{ sheet: "daily_log", tab: "Log" }, { sheet: "consumables_limits" }], period: "lastMonth", fileName: "pack",
    instruction: "In Arabic.", layout: "# Title\n## Output", style: { title: "Material", look },
  } as unknown as ReportSpec;

  it("replaces only the parts given and keeps the rest as saved", () => {
    expect(mergeReportSpec(saved, { sheets: [] })).toEqual(saved);
    expect(mergeReportSpec(saved, { sheets: [], period: "lastWeek" })).toEqual({ ...saved, period: "lastWeek" });
    expect(mergeReportSpec(saved, { sheets: [{ sheet: "closeout_log" }], layout: "# New" })).toEqual({ ...saved, sheets: [{ sheet: "closeout_log" }], layout: "# New" });
    // a blank text is nothing given
    expect(mergeReportSpec(saved, { sheets: [], instruction: "  ", layout: "" })).toEqual(saved);
  });

  it("keeps the model's look through a new style, and takes a new look when one is given", () => {
    expect(mergeReportSpec(saved, { sheets: [], style: { title: "Welding" } }).style).toEqual({ title: "Welding", look });
    const other = { ...look, from: "other.xlsx" };
    // a new model alone: its look over the saved title and colours
    expect(mergeReportSpec(saved, { sheets: [], style: { look: other } as unknown as ReportSpec["style"] }).style).toEqual({ title: "Material", look: other });
    expect(mergeReportSpec(saved, { sheets: [], style: {} }).style).toEqual({ title: "Material", look });
  });

  it("keeps the form a report fills in, whatever else changes, and takes a new one when given", () => {
    const form = { sheets: [], form: { name: "Daily.xlsx" }, layout: "B2: the day", period: "yesterday" } as ReportSpec;
    expect(mergeReportSpec(form, { sheets: [], period: "today" })).toEqual({ ...form, period: "today" });
    expect(mergeReportSpec(form, { sheets: [] }, ["layout", "period"])).toEqual({ sheets: [], form: { name: "Daily.xlsx" } });
    expect(mergeReportSpec(form, { sheets: [], form: { name: "Daily v2.xlsx" } }).form).toEqual({ name: "Daily v2.xlsx" });
    expect(reportKindOf(mergeReportSpec(form, { sheets: [], layout: "B3: the shift" }))).toBe("form");
  });

  it("drops a part named to go, and never one the change gives", () => {
    const cut = mergeReportSpec(saved, { sheets: [] }, ["sheets", "period", "fileName", "instruction"]);
    expect(cut).toEqual({ sheets: [], layout: "# Title\n## Output", style: { title: "Material", look } });
    expect(reportKindOf(cut)).toBe("written");
    expect(mergeReportSpec(saved, { sheets: [] }, ["style"]).style).toEqual({ look });
    expect(mergeReportSpec(saved, { sheets: [] }, ["look"]).style).toEqual({ title: "Material" });
    expect(mergeReportSpec(saved, { sheets: [] }, ["style", "look"]).style).toBeUndefined();
    expect(mergeReportSpec(saved, { sheets: [], layout: "# Kept" }, ["layout"]).layout).toBe("# Kept");
  });
});

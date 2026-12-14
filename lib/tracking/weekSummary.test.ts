import { describe, expect, it } from "vitest";
import type { MgmtLine, MgmtReport, MgmtRow, MgmtSummary } from "./managementReport";
import { sheetOfWeek, summaryWeek, trendWeeks, weekAheadMarkdown, weekDays, weekSummaryMarkdown, weekSummaryOf } from "./weekSummary";
import type { ProductLine } from "@/lib/domain/lines";

const summary = (line: ProductLine, done: number, o: Partial<MgmtSummary> = {}): MgmtSummary => ({
  line, name: line, none: false, mos: 3, completed: 1, inProgress: 1, delayed: 1, planned: 100, done, remaining: 100 - done, achievement: done / 100,
  madeOnDay: 0, madeDay: 0, madeNight: 0, suppliedOnDay: null, ...o,
});
const row = (mo: string, status: MgmtRow["status"], reason = ""): MgmtRow => ({
  line: "TR", sub: "TX", key: mo, moKey: mo, so: "", soi: "", mo, product: "1000 kVA", fg: "", status, planned: 10, dayShift: 0, nightShift: 0, madeOnDay: 0,
  done: 4, suppliedOnDay: null, suppliedToDate: null, remaining: 6, achievement: 0.4, shortage: 0.6, due: "2026-12-10", expected: null, expectedTyped: false, reason, action: "",
});
const report = (lines: [ProductLine, number, MgmtRow[]?][]): MgmtReport => ({ lines: lines.map(([l, done, rows]): MgmtLine => ({ summary: summary(l, done), rows: rows ?? [] })) });

describe("the week's summary (#530)", () => {
  it("the factory week runs Saturday to Friday, cut at today while it runs", () => {
    expect(summaryWeek("2026-12-11", "2026-12-12")).toEqual({ from: "2026-12-05", to: "2026-12-11" }); // Friday: the week that ends
    expect(summaryWeek("2026-12-14", "2026-12-14")).toEqual({ from: "2026-12-12", to: "2026-12-14" }); // Monday: to today
  });

  it("the figures stand on the week's last recorded day, counted from the last one before it; the sheet is the week's when its days are in it", () => {
    const days = ["2026-12-14", "2026-12-10", "2026-12-08", "2026-12-03"];
    expect(weekDays(days, "2026-12-05", "2026-12-11")).toEqual({ end: "2026-12-10", before: "2026-12-03" });
    expect(weekDays(days, "2026-11-21", "2026-11-27")).toEqual({ end: null, before: null });
    const w = { planNo: 50, req: 10, covered: 4, days: [{ iso: "2026-12-12" }, { iso: "2026-12-13" }] };
    expect(sheetOfWeek(w, "2026-12-12", "2026-12-18")).toEqual({ planNo: 50, req: 10, covered: 4 });
    expect(sheetOfWeek(w, "2026-12-05", "2026-12-11")).toBeNull();
    expect(sheetOfWeek({ ...w, planNo: null }, "2026-12-12", "2026-12-18")).toBeNull();
  });

  it("units made in the week = done at its last recorded day minus done the day before it; Delayed MOs' reasons ranked", () => {
    const end = report([["TR", 60, [row("M1", "Delayed", "Material"), row("M2", "Delayed", "Material"), row("M3", "Delayed"), row("M4", "In Progress")]], ["LV", 30], ["MB", 5]]);
    const before = report([["TR", 45], ["LV", 30], ["MB", 1]]);
    const s = weekSummaryOf({ from: "2026-12-05", to: "2026-12-11", asOf: "2026-12-10", countedFrom: "2026-12-04", end, before, sheet: { planNo: 50, req: 400, covered: 300 }, stops: null });
    expect(s.lines.map((l) => [l.line, l.madeInWeek, l.delayed.length])).toEqual([["TR", 15, 3], ["LV", 0, 0], ["MB", 4, 0]]);
    expect(s.lines[0].reasons).toEqual([{ reason: "Material", mos: 2 }, { reason: "No note", mos: 1 }]);
    expect(s.lines[0].sheet).toEqual({ planNo: 50, req: 400, covered: 300 });
    expect(s.lines[1].sheet).toBeNull(); // the weekly sheet is TR's only
  });

  it("no day before the week recorded: the week's units are not known, not the whole to-date figure", () => {
    const s = weekSummaryOf({ from: "2026-12-05", to: "2026-12-11", asOf: "2026-12-10", countedFrom: null, end: report([["TR", 60]]), before: null, sheet: null, stops: null });
    expect(s.lines[0].madeInWeek).toBeNull();
  });

  it("a done to date that fell in the week is said, not shown as nothing made; no paper up to the week: no figures", () => {
    const s = weekSummaryOf({ from: "2026-12-05", to: "2026-12-11", asOf: "2026-12-10", countedFrom: "2026-12-04", end: report([["MB", 35]]), before: report([["MB", 40]]), sheet: null, stops: null });
    expect(s.lines[0].madeInWeek).toBe(-5);
    expect(weekSummaryMarkdown(s)).toContain("the done to date fell by 5 units");
    const none = weekSummaryOf({ from: "2026-11-07", to: "2026-11-13", asOf: null, countedFrom: null, end: { lines: [] }, before: null, sheet: null, stops: null });
    expect(weekSummaryMarkdown(none)).toContain("No paper is recorded in the app up to this week.");
  });

  it("says it in words for the lines a person sees, stops only when read", () => {
    const end = report([["TR", 60, [row("M1", "Delayed", "Material")]], ["LV", 30], ["MB", 0]]);
    const stops = { hours: 12.5, causes: [{ code: "BRK", label: "Breakdown", hours: 8, stops: 2 }, { code: "MAT", label: "No material", hours: 4.5, stops: 1 }], machines: [{ machine: "BOD1", dept: "Cut", hours: 8, stops: 2, share: 0.64 }] };
    const s = weekSummaryOf({ from: "2026-12-05", to: "2026-12-11", asOf: "2026-12-10", countedFrom: "2026-12-04", end, before: report([["TR", 50], ["LV", 30], ["MB", 0]]), sheet: { planNo: 50, req: 400, covered: 300 }, stops });
    const md = weekSummaryMarkdown(s, ["TR"]);
    expect(md).toContain("Weekly sheet W50: 300 of 400 pieces done to date (75%)");
    expect(md).toContain("Made this week: 10 units");
    expect(md).toContain("Delayed MOs: 1 · Material 1");
    expect(md).toContain("Breakdown 8 h");
    expect(md).toContain("Most stopped: BOD1 8 h");
    expect(md).not.toContain("**LV");
    expect(weekSummaryMarkdown({ ...s, stops: null })).not.toContain("Machine stops");
    // against the weeks before (#532)
    const bod1 = { machine: "BOD1", dept: "Cut", hours: 8, before: [1, 2, 2, 3], usual: 2, usualWeeks: 4 };
    const trend = { top: bod1, growing: [bod1], cut: false };
    const md2 = weekSummaryMarkdown({ ...s, stops: { ...stops, trend } }, ["TR"]);
    expect(md2).toContain("Most stopped: BOD1 8 h (usual 2 h a week over 4 of the 4 weeks before)");
    expect(weekSummaryMarkdown({ ...s, stops: { ...stops, trend: { top: { ...bod1, before: [0, 0, 0, 0], usual: 0, usualWeeks: 0 }, growing: [], cut: true } } }, ["TR"])).toContain("BOD1 8 h (so far this week; usual none in the 4 weeks before)");
    expect(md2).toContain("BOD1's stops grow week on week: 2 h → 3 h → 8 h");
  });
});

describe("trendWeeks (#532)", () => {
  it("the week, then the 4 whole factory weeks before it; running while its Friday is not over", () => {
    const t = trendWeeks("2026-12-05", "2026-12-09", "2026-12-09");
    expect(t.windows).toEqual([
      { from: "2026-12-05", to: "2026-12-09" }, { from: "2026-11-28", to: "2026-12-04" }, { from: "2026-11-21", to: "2026-11-27" },
      { from: "2026-11-14", to: "2026-11-20" }, { from: "2026-11-07", to: "2026-11-13" },
    ]);
    expect(t.cut).toBe(true);
    expect(trendWeeks("2026-12-05", "2026-12-11", "2026-12-11").cut).toBe(true); // Friday itself still runs
    expect(trendWeeks("2026-12-05", "2026-12-11", "2026-12-12").cut).toBe(false);
  });
});

describe("the Thursday report's lasers and plate (#628 phase 5)", () => {
  const use = { days: 4, workMin: 2000, stopMin: 200, busyMin: 1350, availability: 0.9, utilisation: 0.75 };
  const plate = {
    rows: [
      { material: "MS HR", thkMm: 3, size: "1220 x 2440", sheets: 10, net: 8, kg: 700, days: [] },
      { material: "GI", thkMm: 1.5, size: "1220 x 2440", sheets: 40, net: 35, kg: 1400, days: [] },
    ],
    sheets: 50, kg: 2100, unweighed: 0, unread: 0,
  };
  it("names each laser's use and the heaviest plate first", () => {
    const md = weekAheadMarkdown([{ code: "BOD1", name: "Bodor 6 kW", use }, { code: "BOD2", name: "Bodor 3 kW", use: null }], plate);
    expect(md).toContain("Bodor 6 kW (BOD1): availability 90%, utilisation 75% over 4 usable days.");
    expect(md).toContain("Bodor 3 kW (BOD2): no usable day");
    expect(md).toContain("50 sheets, 2,100 kg.");
    expect(md.indexOf("GI 1.5 mm")).toBeLessThan(md.indexOf("MS HR 3 mm"));
  });
  it("leaves out what the person may not see, and says why a plate need is missing", () => {
    expect(weekAheadMarkdown(null, null)).toBe("");
    expect(weekAheadMarkdown(null, "No cutting plan on the machines has days from today on (Machine plan).")).toContain("- No cutting plan");
  });
});

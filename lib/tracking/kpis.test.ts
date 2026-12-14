import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { managementReport, managementSheets } from "./managementReport";
import { areaManHours, kpiDeliveryOf, kpiPeriodOf, kpiRows, kpiSheet, lineTarget, periodStartISO, workingDays } from "./kpis";
import { serialOf } from "@/lib/domain/dates";
import { LINE_LABEL } from "@/lib/domain/lines";
import { workbookBytes } from "@/lib/excel/workbook";

// ADR 0089 (#628 phase 3): one KPI module for the Management report's screen and its Excel file, read off the engine's
// runs; it adds no figure of its own.

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const report = (rd: number) => managementReport(ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" }));
const END = 46364, BEFORE = 46359; // Tue 08-12; Thu 03-12, before the week of Sat 05-12
const end = report(END), before = report(BEFORE);
const targets = [{ line: "TX", target: 40 }, { line: "USS", target: 6 }, { line: "PSS", target: 4 }, { line: "MB", target: "" }];

describe("ADR 0089: the KPIs of a period", () => {
  it("a period starts on the factory week's Saturday or the month's 1st; its working days skip the off days", () => {
    expect(periodStartISO("week", "2026-12-08")).toBe("2026-12-05");
    expect(periodStartISO("month", "2026-12-08")).toBe("2026-12-01");
    expect(workingDays("2026-12-05", "2026-12-08", "0000100", serialOf)).toBe(4); // Sat..Tue, no Friday
    expect(workingDays("2026-12-01", "2026-12-08", "0000100", serialOf)).toBe(7); // Fri 04-12 off
  });
  it("a line's target a day is its plan lines' management targets: TR = TX, LV = USS + PSS, none set = null", () => {
    expect(lineTarget("TR", targets)).toBe(40);
    expect(lineTarget("LV", targets)).toBe(10);
    expect(lineTarget("MB", targets)).toBeNull();
  });
  it("units made = done to date at the end less before the period; output vs target = made ÷ target × working days", () => {
    const p = kpiPeriodOf({
      kind: "week", from: "2026-12-05", to: "2026-12-08", workingDays: 4, asOf: "2026-12-08", countedFrom: "2026-12-03",
      end, before, atRisk: { TR: 3 }, targets, manHours: { TR: 1000, LV: 400 }, stops: { hours: 5, topCause: "Other", topMachine: "Bodor 1" },
    });
    const tr = p.lines.find((l) => l.line === "TR")!, s = end.lines[0].summary, b = before.lines[0].summary;
    expect(tr).toMatchObject({ made: s.done - b.done, target: 160, planned: s.planned, done: s.done, attainment: s.achievement, delayed: s.delayed, atRisk: 3 });
    expect(tr.outputVsTarget).toBeCloseTo((s.done - b.done) / 160);
    expect(p.lines.find((l) => l.line === "MB")!).toMatchObject({ target: null, outputVsTarget: null, atRisk: 0 });
    expect(p.shops[0].unitsPer100Mh).toBeCloseTo(((s.done - b.done) / 1000) * 100);
    const rows = kpiRows(p);
    expect(rows.map((r) => r.kpi)).toContain("Quality (scrap / rework)");
    expect(rows.find((r) => r.kpi === "Man-hours")!.values).toEqual({ TR: 1000, LV: 400, MB: "with LV" });
    // no day before the period recorded: nothing to count units from
    expect(kpiPeriodOf({ ...p, end, before: null, targets, manHours: { TR: 0, LV: 0 }, atRisk: {} }).lines[0].made).toBeNull();
  });
  it("man-hours are the attendance rows of the period by the department's area", () => {
    const depts = [{ dept: "Welding", area: "TR" }, { dept: "Cut", area: "TR" }, { dept: "Punching", area: "LV" }];
    const att = [[46360, "Day", "Welding", 10, 0, 0, 0, 2], [46360, "Day", "Punching", 4, 0, 0, 0, 0], [46350, "Day", "Cut", 9, 0, 0, 0, 0]];
    expect(areaManHours(att, depts, { short: 8, overtime: 3 }, 46359, 46364)).toEqual({ TR: 86, LV: 32 });
  });
  it("the Excel file's KPIs sheet: a row per period and line, then the machine stops", async () => {
    const p = kpiPeriodOf({ kind: "month", from: "2026-12-01", to: "2026-12-08", workingDays: 7, asOf: "2026-12-08", countedFrom: null, end, before: null, atRisk: {}, targets, manHours: { TR: 0, LV: 0 }, stops: { hours: 0, topCause: null, topMachine: null } });
    const sheet = kpiSheet([p], "x");
    expect(sheet.rows).toHaveLength(4);
    const made = await workbookBytes([...managementSheets(end, "2026-12-08", "now"), sheet]);
    expect(made.ok).toBe(true);
  });
  it("brief phase 5: delivery now beside each period, on-time not available where there is no receipt source", () => {
    const delivery = { TR: { onTime: 0.9, known: true, overdue: 12, kits: 0.5 }, LV: { onTime: null, known: false, overdue: 3, kits: null } };
    const p = kpiPeriodOf({ kind: "week", from: "2026-12-05", to: "2026-12-08", workingDays: 3, asOf: "2026-12-08", countedFrom: null, end, before: null, atRisk: {}, delivery, targets, manHours: { TR: 0, LV: 0 }, stops: { hours: 0, topCause: null, topMachine: null } });
    const row = (k: string) => kpiRows(p).find((r) => r.kpi === k)!.values;
    expect(row("On-time delivery").TR).toBe(0.9);
    expect(row("Overdue units").TR).toBe(12);
    expect(row("Kits ready (due in 3 days)").TR).toBe(0.5);
    const tr = kpiSheet([p], "x").rows.find((r) => r.Line === LINE_LABEL.TR)!;
    expect([tr["On-time delivery"], tr["Overdue units"], tr["Kits ready"]]).toEqual([0.9, 12, 0.5]);
    const lv = p.lines.find((l) => l.line === "LV")!;
    if (!lv.none) expect(row("On-time delivery").LV).toBe("not available");
    expect(kpiDeliveryOf({ line: "MB", onTime: null, overdue: { qty: 2, mos: 1, oldestDue: null }, atRisk: { qty: 0, mos: 0, unassessed: 0, unassessedMos: 0 }, kits: { need: 0, ready: 0, pct: null, orders: 0 } })).toEqual({ onTime: null, known: false, overdue: 2, kits: null });
  });
});

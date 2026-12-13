import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { dashboardPieceRows, ENG, LOG_COLS, type TrackInputs } from "./engine";
import { DAY_STEPS, dashMonths, dashView, delayedCount } from "./dashboard";

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const out = ENG.computeAll({ ...inp, rd: 46364, shift: "Shift: Day + Night" }); // Tue 08-12, the audit's report day
const sort = ENG.monthsSort as (l: string[]) => string[];

describe("Dashboard figures (the sheet Dashboard's numbers)", () => {
  it("all MOs: the plan status tiles the sheet shows", () => {
    const v = dashView(out, null);
    // TX delayed / in progress: ADR 0049 (the sheet showed 29 / 43); done / remaining as the sheet: ADR 0081
    expect(v.lines[0]).toMatchObject({ key: "TX", planned: 1359, done: 796, remaining: 563, delayed: 34, mos: 136, open: 72, finished: 64, inProgress: 38, target: 23 });
    expect(v.delayed).toHaveLength(34);
    expect(v.delayed[0]).toMatchObject({ mo: "PF01/MO/35975", line: "TX", daysLate: 91 }); // its 5 CB of week 36, never carried (ADR 0049)
    expect(v.day).toMatchObject({ machines: 16, present: 170 });
  });
  it("a plan month: only its MOs (December = 614 / 107 / 507 / 34% (D221) / 21 delayed, ADR 0049 + 0081)", () => {
    expect(dashMonths(out, sort)).toEqual(["Dec-2026", "Nov-2026"]);
    const tx = dashView(out, "Dec-2026").lines[0];
    expect(tx).toMatchObject({ planned: 614, done: 107, remaining: 507, delayed: 21 });
    expect(Math.round(tx.achievement! * 100)).toBe(34); // D221: every stage counted (30 % at the finishing stage only)
  });
  it("the Delayed heading counts every delayed MO, not the listed ones (#274)", () => {
    const { day, months } = out.result.dashboard;
    expect(delayedCount(dashView(out, null))).toBe(day.delayed.count);
    for (const m of dashMonths(out, sort)) expect(delayedCount(dashView(out, m))).toBe(months[m].delayed.count);
  });
});

describe("Dashboard links to the production log", () => {
  it("keeps the breakdown when a second route reads the first route's cached run", async () => {
    vi.resetModules();
    const other = await import("./engine");
    expect(other.dashboardPieceRows(out).length).toBeGreaterThan(0);
    expect(other.traceFiguresOf(out).length).toBeGreaterThan(0);
    expect(other.orderPartsOf(out).length).toBeGreaterThan(0);
    expect(other.dashboardPieceRows({ ...out })).toEqual([]);
  });
  it.each(["Day", "Night", "Day + Night"])("reconciles each %s tile with its source rows", (shift) => {
    const report = shift === "Day + Night" ? out : ENG.computeAll({ ...inp, rd: 46364, shift: "Shift: " + shift });
    const sources = dashboardPieceRows(report);
    const full = dashView(out, null).day;
    for (const [stage] of DAY_STEPS) {
      const rows = sources.filter((s) => s.stage === stage);
      const pieces = rows.reduce((total, r) => total + r.pieces, 0);
      expect(pieces).toBe(dashView(report, "Dec-2026").day.pcs[stage]);
      expect(pieces).toBe(shift === "Night" ? full.pcsNight[stage] : shift === "Day" ? full.pcsDay[stage] : full.pcsDay[stage] + full.pcsNight[stage]);
      expect(new Set(rows.map((r) => r.index)).size).toBe(rows.length);
      for (const { index } of rows) {
        expect(report.result.logChecks[index].check.startsWith("✓")).toBe(true);
        expect(inp.log[index][LOG_COLS.date]).toBe(46364);
        if (shift !== "Day + Night") expect(inp.log[index][LOG_COLS.shift]).toBe(shift);
      }
    }
    if (report === out) {
      expect(full.pcs.Cutting).toBe(7699);
      expect(sources.some((s) => s.stage === "Bending" && inp.log[s.index][LOG_COLS.stage] === "Cutting")).toBe(true);
    }
  });
});

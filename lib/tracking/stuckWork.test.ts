import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, LOG_COLS, moKey, type Cell, type LogCheck } from "./engine";
import { readInputsFile } from "./numberLock";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { STUCK_PAPER_DAYS, papersByMo, stuckWorkMarkdown, stuckWorkOf, wipAgingOf, wipSummary } from "./stuckWork";
import { countOn } from "./watchList";
import { isoOf } from "@/lib/domain/dates";

const base = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const days = ENG.logDays(base, undefined, 1e9);
const out = ENG.computeAll({ ...structuredClone(base), rd: days[0], shift: "Shift: Day + Night" });
const run = { tr: trTrackerRows(out), lv: lvTrackerRows(out), log: base.log, checks: out.result.logChecks };

describe("ADR 0063: an order has stopped when its line recorded papers and none were on it (#523)", () => {
  const today = days[0];
  const s = stuckWorkOf(run, today);
  const { last, days: lineDays } = papersByMo(run.log, run.checks, today);
  const since = lineDays.TR[STUCK_PAPER_DAYS - 1];
  it("lists only open, started orders with something left and no paper on the last recorded days", () => {
    expect(countOn(s.byLine)).toBeGreaterThan(0); // the fixture's 08-12 has TR orders started before the app and not moved since
    for (const o of [...s.byLine.TR, ...s.byLine.LV, ...s.byLine.MB]) {
      expect(o.remaining).toBeGreaterThan(0);
      for (const mo of o.mo.split(/\s*\+\s*/)) expect(last.get(moKey(mo)) ?? -1).toBeLessThan(lineDays[o.line][STUCK_PAPER_DAYS - 1]);
      expect(o.waitsAt).not.toBe("");
    }
  });
  it("leaves out an order a paper moved on the last recorded days", () => {
    const moved = run.tr.find((r) => r.status !== "closed" && r.remaining > 0 && (last.get(moKey(r.mo)) ?? -1) >= since);
    expect(moved).toBeDefined();
    expect(s.byLine.TR.some((o) => o.mo === moved!.mo)).toBe(false);
  });
  it("puts a TR order at its first making stage not done, by component", () => {
    for (const o of s.byLine.TR.filter((x) => !x.onHold)) expect(o.waitsAt).toMatch(/ · (Fabrication|Welding|Shot Blast|Painting)$/);
  });
  it("judges nothing before a line has enough recorded days, and a paper dated after today is no recorded day", () => {
    expect(countOn(stuckWorkOf(run, Math.min(...days) - 1).byLine)).toBe(0);
  });
  it("judges each line on its own recorded days", () => {
    for (const l of ["TR", "LV", "MB"] as const) expect(s.paperDays[l]).toEqual(lineDays[l].slice(0, STUCK_PAPER_DAYS).map(isoOf));
  });
  it("reads the last paper off where the engine placed it, valid rows only", () => {
    const row = (day: number): Cell[] => { const c: Cell[] = Array(20).fill(""); c[LOG_COLS.date] = day; return c; };
    const ck = (check: string, mos: string[]): LogCheck => ({ check, line: "TX", placed: "", placements: [{ mo: mos.join(" + "), mos, units: 1 }], byUnits: false });
    const got = papersByMo([row(46360), row(46362), row(46399)], [ck("✓", ["A"]), ck("not placed", ["A"]), ck("✓", ["A"])], 46365);
    expect(got.last.get("a")).toBe(46360);
    expect(got.first.get("a")).toBe(46360);
    expect(got.days).toEqual({ TR: [46360], LV: [], MB: [] });
  });
  it("words the alert per line, only the lines asked, each MO a link", () => {
    const md = stuckWorkMarkdown(s, ["TR"]);
    expect(md).toContain("**TR**");
    for (const o of s.byLine.TR) expect(md).toContain(`[${o.mo}](${o.href})`);
    expect(stuckWorkMarkdown(s, ["LV"])).not.toContain("**TR**");
  });
});

describe("#628 phase 5: WIP aging", () => {
  const today = days[0];
  const w = wipAgingOf(run, today);
  const { first } = papersByMo(run.log, run.checks, today);
  it("lists open orders a paper started, oldest first, aged from their first paper", () => {
    expect(countOn(w.byLine)).toBeGreaterThan(0);
    for (const l of ["TR", "LV", "MB"] as const) {
      const ages = w.byLine[l].map((o) => o.ageDays);
      expect(ages).toEqual([...ages].sort((a, b) => b - a));
      for (const o of w.byLine[l]) { expect(o.remaining).toBeGreaterThan(0); expect(o.ageDays).toBe(today - Math.min(...o.mo.split(/\s*\+\s*/).map((m) => first.get(moKey(m)) ?? Infinity))); }
    }
    expect(wipSummary(w, "TR")).toEqual({ open: w.byLine.TR.length, oldestDays: w.byLine.TR[0]?.ageDays ?? null });
  });
});

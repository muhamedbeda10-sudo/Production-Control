import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, LOG_COLS, type Cell, type LogCheck } from "./engine";
import { readInputsFile } from "./numberLock";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { STUCK_PAPER_DAYS, lastPaperByMo, stuckCount, stuckWorkMarkdown, stuckWorkOf } from "./stuckWork";
import { cellKey } from "./cells";

const base = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const days = ENG.logDays(base, undefined, 1e9);
const out = ENG.computeAll({ ...structuredClone(base), rd: days[0], shift: "Shift: Day + Night" });
const run = { tr: trTrackerRows(out), lv: lvTrackerRows(out), log: base.log, checks: out.result.logChecks };

describe("the work that stopped (#523)", () => {
  const s = stuckWorkOf(run, days);
  const last = lastPaperByMo(run.log, run.checks);
  const since = days[STUCK_PAPER_DAYS - 1];
  it("lists only open, started orders with something left and no paper on the last recorded days", () => {
    expect(stuckCount(s)).toBeGreaterThan(0); // the fixture's 08-12 has TR orders started before the app and not moved since
    for (const o of [...s.byLine.TR, ...s.byLine.LV, ...s.byLine.MB]) {
      expect(o.remaining).toBeGreaterThan(0);
      for (const mo of o.mo.split("+")) expect(last.get(cellKey(mo)) ?? -1).toBeLessThan(since);
      expect(o.waitsAt).not.toBe("");
    }
  });
  it("leaves out an order a paper moved on the last recorded days", () => {
    const moved = run.tr.find((r) => r.status !== "closed" && r.remaining > 0 && (last.get(cellKey(r.mo)) ?? -1) >= since);
    expect(moved).toBeDefined();
    expect(s.byLine.TR.some((o) => o.mo === moved!.mo)).toBe(false);
  });
  it("puts a TR order at its first making stage not done, by component", () => {
    for (const o of s.byLine.TR.filter((x) => !x.onHold)) expect(o.waitsAt).toMatch(/ · (Cutting|Welding|Shot blasting|Painting)$/);
  });
  it("judges nothing before there are enough recorded days", () => {
    expect(stuckCount(stuckWorkOf(run, days.slice(0, STUCK_PAPER_DAYS - 1)))).toBe(0);
  });
  it("reads the last paper off where the engine placed it, valid rows only", () => {
    const row = (day: number): Cell[] => { const c: Cell[] = Array(20).fill(""); c[LOG_COLS.date] = day; return c; };
    const ck = (check: string, mos: string[]): LogCheck => ({ check, line: "TX", placed: "", placements: [{ mo: mos.join(" + "), mos, units: 1 }], byUnits: false });
    const got = lastPaperByMo([row(46360), row(46362)], [ck("✓", ["A"]), ck("not placed", ["A"])]);
    expect(got.get("a")).toBe(46360);
  });
  it("words the alert per line, only the lines asked, each MO a link", () => {
    const md = stuckWorkMarkdown(s, ["TR"]);
    expect(md).toContain("**TR**");
    for (const o of s.byLine.TR) expect(md).toContain(`[${o.mo}](${o.href})`);
    expect(stuckWorkMarkdown(s, ["LV"])).not.toContain("**TR**");
  });
});

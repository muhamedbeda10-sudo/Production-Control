import { describe, expect, it } from "vitest";
import { serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { LOG_COLS, ZERO_COLS, type Cell, type LogCheck, type TrackSettings } from "./engine";
import { recordedLines, trendDays, trendOf } from "./dashboardTrend";

// The Dashboard's last 7 days (#782, Beda 14-12 card): a working day with no paper of a line is a diff, never a 0; a
// recorded 0 is a 0; an off day is Off; the diff to the target only where both are known.

const S = (iso: string) => serialOf(iso)!;
const logRow = (iso: string, fg: string): Cell[] => { const r: Cell[] = []; r[LOG_COLS.date] = S(iso); r[LOG_COLS.fg] = fg; return r; };
const check = (line: string) => ({ line, check: "✓", placed: "", placements: [], byUnits: false }) as LogCheck;
const zeroRow = (iso: string, dept: string, line = ""): Cell[] => { const r: Cell[] = []; r[ZERO_COLS.date] = S(iso); r[ZERO_COLS.dept] = dept; r[ZERO_COLS.line] = line; return r; };
const depts: TrackSettings["depts"] = [{ dept: "Welding", area: "TR" }, { dept: "LV Bending", area: "LV" }];
const targets: TrackSettings["targets"] = [{ line: "TX", target: 20 }, { line: "USS", target: 5 }, { line: "PSS", target: 3 }] as TrackSettings["targets"];

describe("the 7 days' window", () => {
  it("is the 7 calendar days ending on the picked day, oldest first, across a month change", () => {
    expect(trendDays("2026-12-03")).toEqual(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
  });
});

describe("which lines recorded on a day", () => {
  it("a production row of the line (the Log's line rule) or a No production tick of its departments", () => {
    const rec = recordedLines(
      [logRow("2026-12-12", "FG-14006"), logRow("2026-12-13", "FG-MB01")],
      [check("TX"), check("")],
      [zeroRow("2026-12-13", "LV Bending"), zeroRow("2026-12-14", "Welding"), zeroRow("2026-12-14", "LV Bending", "MB")],
      depts,
    );
    expect([...rec.get(S("2026-12-12"))!]).toEqual(["TR"]);
    expect([...rec.get(S("2026-12-13"))!].sort()).toEqual(["LV", "MB"]); // the box shop's tick covers LV and MB
    expect([...rec.get(S("2026-12-14"))!].sort()).toEqual(["MB", "TR"]); // a tick naming its line covers that line only
  });
});

describe("a line's 7 days", () => {
  const days = trendDays("2026-12-14"); // Tue 08-12 … Mon 14-12; Friday 11-12 off
  const recorded = new Map<number, Set<ProductLine>>([
    [S("2026-12-08"), new Set<ProductLine>(["TR", "LV"])], [S("2026-12-09"), new Set<ProductLine>(["TR"])],
    [S("2026-12-11"), new Set<ProductLine>(["TR"])], [S("2026-12-12"), new Set<ProductLine>(["TR", "MB"])], [S("2026-12-14"), new Set<ProductLine>(["TR"])],
  ]);
  const made = new Map<string, Partial<Record<ProductLine, number>>>([
    ["2026-12-08", { TR: 18, LV: 0, MB: 4 }], ["2026-12-09", { TR: 22 }], ["2026-12-11", { TR: 6 }], ["2026-12-12", { TR: 0, MB: 40 }],
  ]);
  const t = trendOf({ days, recorded, made, targets, offDays: "0000100" }); // Friday off (Mon-first mask)
  const tr = t.find((l) => l.line === "TR")!, lv = t.find((l) => l.line === "LV")!, mb = t.find((l) => l.line === "MB")!;

  it("a recorded day carries its units and difference; a recorded 0 is a 0", () => {
    expect(tr.points[0]).toEqual({ day: "2026-12-08", state: "made", made: 18, target: 20, diff: -2 });
    expect(tr.points[4]).toMatchObject({ day: "2026-12-12", state: "made", made: 0, diff: -20 });
    expect(lv.points[0]).toMatchObject({ state: "made", made: 0, target: 8, diff: -8 }); // LV = USS + PSS
  });
  it("a working day with no paper is a diff, never a 0; a recorded day with no run is a diff too", () => {
    expect(tr.points[2]).toEqual({ day: "2026-12-10", state: "unrecorded", made: null, target: 20, diff: null });
    expect(tr.points[6]).toMatchObject({ day: "2026-12-14", state: "unrecorded", made: null }); // recorded, its run not read
  });
  it("an off day is Off with no target; papers on it count with no target", () => {
    expect(tr.points[3]).toEqual({ day: "2026-12-11", state: "made", made: 6, target: null, diff: null });
    expect(lv.points[3]).toEqual({ day: "2026-12-11", state: "off", made: null, target: null, diff: null });
  });
  it("no target set: no diff and no total target", () => {
    expect(mb.points[4]).toEqual({ day: "2026-12-12", state: "made", made: 40, target: null, diff: null });
    expect(mb).toMatchObject({ made: 40, vsTarget: null, recorded: 1 });
  });
  it("totals over the recorded days only, the diff over the targeted ones", () => {
    expect(tr).toMatchObject({ made: 46, vsTarget: { made: 40, target: 60, diff: -20 }, recorded: 4, unrecorded: 3 }); // the worked Friday has no target // 10, 13 (no paper) and 14 (its run not read)
  });
});

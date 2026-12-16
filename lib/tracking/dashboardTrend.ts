// The Dashboard's last 7 days (#782; the report source `unitsByDay`, ADR 0107): per line, the units made on each day of the 7 calendar days ending on the picked
// day, the line's management target a day (ADR 0088) and the difference in units. A day is one of three states: Off (the
// plant's day off, nothing recorded), an Unrecorded day (a working day with no paper of the line: empty, never a 0) or a
// recorded day (its units made, 0 when nothing finished). It adds no figure of its own: the units made are the engine's
// (each recorded day's whole-day run, `dashView` made on the day), the target is `lineTarget`. Pure: the server reads the
// runs (lib/server/dashboardTrend.ts), a report draws (lib/server/reports/sources.ts).
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { serialOf } from "@/lib/domain/dates";
import { LINE_LABEL, PRODUCT_LINES, isShopLine, linesOfShop, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { isOff, LOG_COLS, ZERO_COLS, type Cell, type LogCheck, type TrackSettings } from "./engine";
import { cellKey, cellText } from "./cells";
import { lineTarget } from "./kpis";
import { lineOfDept, lineOfLog } from "./recordingLog";

export const TREND_DAYS = 7;

/** The window's days (ISO), oldest first, ending on `day`. */
export const trendDays = (day: string, n = TREND_DAYS): string[] => Array.from({ length: n }, (_, i) => addDaysISO(day, i - n + 1));

export type TrendState = "made" | "unrecorded" | "off";
export interface TrendPoint {
  day: string;
  state: TrendState;
  /** Whole units made that day (the engine's); null on an unrecorded day or an off day with nothing recorded. */
  made: number | null;
  /** The line's target that day; null on a day off or when no target is set. */
  target: number | null;
  /** The difference made − target, only when both are known. */
  diff: number | null;
}
export interface TrendLine {
  line: ProductLine;
  name: string;
  points: TrendPoint[];
  /** Units made over the recorded days. */
  made: number;
  /** Over the recorded days that have a target (a worked day off has none): units made, the target, the difference;
   *  null when none has a target. */
  vsTarget: { made: number; target: number; diff: number } | null;
  recorded: number;
  /** Working days with no paper of the line. */
  unrecorded: number;
}

/** The lines that recorded something on each day (serial): a production row of the line (the Log's own line rule, so
 *  the day's Log shows those rows) or a "No production" tick of one of its departments (a blank line on the tick = every
 *  line of the department's shop). `checks` = the engine's log checks, row for row with `log`. */
export function recordedLines(log: readonly (readonly Cell[])[], checks: readonly LogCheck[], zero: readonly (readonly Cell[])[], depts: TrackSettings["depts"]): Map<number, Set<ProductLine>> {
  const out = new Map<number, Set<ProductLine>>();
  const add = (d: Cell | undefined, lines: readonly ProductLine[]) => {
    if (typeof d !== "number" || !(d > 0) || !lines.length) return;
    const day = Math.floor(d), s = out.get(day) ?? new Set<ProductLine>();
    for (const l of lines) s.add(l);
    out.set(day, s);
  };
  log.forEach((r, i) => add(r[LOG_COLS.date], [lineOfLog(r, checks[i]?.line)]));
  const areaOf = new Map(depts.map((d) => [cellKey(d.dept), d.area.trim().toUpperCase()]));
  for (const z of zero) {
    const own = screenLineOf(cellText(z[ZERO_COLS.line]));
    const dept = cellText(z[ZERO_COLS.dept]), area = areaOf.get(cellKey(dept));
    add(z[ZERO_COLS.date], own ? [own] : linesOfShop(isShopLine(area) ? area : lineOfDept(dept)));
  }
  return out;
}

/** The 7 days of each line. `made` = each recorded day's units made per line (the engine's run of that day; a day with
 *  "No production" ticks and no production row at all made 0); a day is read only when its line recorded on it. */
export function trendOf(a: {
  days: readonly string[];
  recorded: ReadonlyMap<number, ReadonlySet<ProductLine>>;
  made: ReadonlyMap<string, Partial<Record<ProductLine, number>>>;
  targets: TrackSettings["targets"];
  offDays: string;
}): TrendLine[] {
  return PRODUCT_LINES.map((line): TrendLine => {
    const points = a.days.map((day): TrendPoint => {
      const s = serialOf(day), off = s !== null && isOff(s, a.offDays);
      const on = s !== null && !!a.recorded.get(s)?.has(line);
      const target = off ? null : lineTarget(line, a.targets, day); // the day's own target (ADR 0123)
      if (!on) return { day, state: off ? "off" : "unrecorded", made: null, target, diff: null };
      const made = a.made.get(day)?.[line] ?? null;
      if (made === null) return { day, state: "unrecorded", made: null, target, diff: null }; // no run of the day: never a guessed 0
      return { day, state: "made", made, target, diff: target === null ? null : made - target };
    });
    const rec = points.filter((p) => p.state === "made");
    const targeted = rec.filter((p) => p.target !== null);
    const sum = (ps: readonly TrendPoint[], f: (p: TrendPoint) => number | null) => ps.reduce((n, p) => n + (f(p) ?? 0), 0);
    const tMade = sum(targeted, (p) => p.made), tTarget = sum(targeted, (p) => p.target);
    return {
      line, name: LINE_LABEL[line], points, made: sum(rec, (p) => p.made),
      vsTarget: targeted.length ? { made: tMade, target: tTarget, diff: tMade - tTarget } : null,
      recorded: rec.length, unrecorded: points.filter((p) => p.state === "unrecorded").length,
    };
  });
}

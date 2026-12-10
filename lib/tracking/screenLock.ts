// The screen lock (H5 S3): a fingerprint of the rows every screen gets from the engine, so that moving the screens'
// adapters from positions to names (and later the engine's own shape) can prove no screen changed. For every recorded
// day (the screens' whole-day run) it hashes the Plan Tracker rows (TR and LV), the Orders rows, the Weekly view of every
// week, Shifts' attendance, the expected-papers strip, the Delayed MOs' extra lists, the stage warnings of the day's own
// papers, the moved MOs of the Log, the Dashboard of the day and of every plan month, the assistant's production
// report and Trace's paper list; once per inputs set, the Shifts days strip. Two locks of the same inputs must be equal.
import { createHash } from "node:crypto";
import { ENG, LOG_COLS, logLines, weeklyPlanLines, type Cell, type LogLine, type TrackInputs } from "./engine";
import { canonical } from "./numberLock";
import { attendanceDays, engineAttendance, logOf, lvTrackerRows, sheetOrderRows, trTrackerRows } from "./oldTracker";
import { engineWeeklyTracker } from "./engineWeekly";
import { delayedExtras, expectedPapers, stageWarnings } from "./paperChecks";
import { dashMonths, dashView, type DashRaw } from "./dashboard";
import { PARTS, reportParts } from "./aiReport";
import { movedMos } from "./recordingLog";
import { isoOf, SHIFTS } from "./views";
import type { LogDraft } from "./intake";

const WHOLE_DAY = SHIFTS[0].engine;
const sha = (v: unknown): string => createHash("sha256").update(canonical(v)).digest("hex");
const str = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c));

/** The fingerprint of the screens for one inputs set: `screens["<day serial>|<screen>"]` = sha256 (hex). */
export interface ScreenLock { days: number[]; screens: Record<string, string> }

/** A Log row as Read papers' review holds it. */
function draftOf(r: LogLine): LogDraft {
  return {
    date: typeof r.date === "number" ? isoOf(r.date) : "", shift: str(r.shift) as LogDraft["shift"], stage: str(r.stage),
    machine: str(r.machine), fg: str(r.fg), part: str(r.part), qty: typeof r.qty === "number" ? r.qty : null, partsNo: str(r.partsNo),
    mo: str(r.mo), bom: str(r.bom), note: str(r.note), sure: true, file: 0,
  };
}
/** A Log line in the Log's column order (Trace's list as it was first locked: rows of cells). */
const LOG_ORDER = (Object.keys(LOG_COLS) as (keyof typeof LOG_COLS)[]).sort((a, b) => LOG_COLS[a] - LOG_COLS[b]);
const cellsOf = (l: LogLine): Cell[] => LOG_ORDER.map((k) => l[k]);

/** Take the screen lock of an inputs set (the app's adapters and engine). */
export function takeScreenLock(inp: TrackInputs): ScreenLock {
  const days = ENG.logDays(inp, undefined, 1e9), screens: Record<string, string> = {};
  const put = (day: number | string, name: string, v: unknown) => { screens[`${day}|${name}`] = sha(v); };
  const weeks = [...new Set(weeklyPlanLines(inp.weekly).map((r) => r.week).filter((w): w is number => typeof w === "number"))].sort((a, b) => a - b);
  const log = logLines(inp.log);
  put("all", "shifts.days", [...attendanceDays(inp)].sort(([a], [b]) => a.localeCompare(b)).map(([d, s]) => [d, [...s].sort()]));
  for (const d of days) {
    const run = { ...inp, rd: d, shift: WHOLE_DAY }, out = ENG.computeAll(run);
    const tr = trTrackerRows(out), lv = lvTrackerRows(out);
    put(d, "tracker.tr", tr);
    put(d, "tracker.lv", lv);
    put(d, "orders", [sheetOrderRows({ tr, lv }, "TR"), sheetOrderRows({ tr, lv }, "LV")]);
    for (const w of [null, ...weeks]) put(d, `weekly.${w ?? "now"}`, engineWeeklyTracker(inp.weekly, tr, w, d));
    put(d, "shifts", engineAttendance(run, out, d));
    put(d, "papers", expectedPapers(out));
    put(d, "delayed.extras", delayedExtras(out));
    const raw = out.dash.raw as unknown as DashRaw;
    for (const m of [null, ...dashMonths(raw, ENG.monthsSort)]) put(d, `dashboard.${m ?? "day"}`, dashView(raw, m));
    put(d, "ai", reportParts(out, new Set(PARTS)));
    // the day's own papers as a review would add them: stage warnings and the moved MOs of the Log
    const before = ENG.computeAll({ ...run, log: inp.log.filter((_, i) => log[i].date !== d) });
    put(d, "papers.warnings", stageWarnings(before, out, log.filter((r) => r.date === d).map(draftOf), isoOf(d)));
    put(d, "log.moved", movedMos(before, out));
    // Trace's paper list of the first orders and codes of both lines
    put(d, "trace", [...tr.slice(0, 15), ...lv.slice(0, 15)].map((r) => [logOf(run, { mo: r.mo }).map(cellsOf), logOf(run, { bom: r.bom }).map(cellsOf)]));
  }
  return { days, screens };
}

/** The screens that differ between two locks of the same inputs, one line each. */
export function diffScreenLocks(before: ScreenLock, after: ScreenLock): string[] {
  const out: string[] = [];
  if (canonical(before.days) !== canonical(after.days)) out.push("days: the recorded days differ");
  for (const k of [...new Set([...Object.keys(before.screens), ...Object.keys(after.screens)])].sort())
    if (before.screens[k] !== after.screens[k]) out.push(!(k in after.screens) ? `${k}: missing` : !(k in before.screens) ? `${k}: new` : k);
  return out;
}

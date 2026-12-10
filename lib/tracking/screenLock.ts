// The screen lock (H5 S3): a fingerprint of the rows every screen gets from the engine, so that moving the screens'
// adapters from positions to names (and later the engine's own shape) can prove no screen changed. For every recorded
// day (the screens' whole-day run) it hashes the Plan Tracker rows (TR and LV), the Orders rows, the Weekly view of every
// week, Shifts' attendance, the expected-papers strip, the Delayed MOs' extra lists, the stage warnings of the day's own
// papers, the moved MOs of the Log, the Dashboard of the day and of every plan month, the assistant's production
// report and Trace's paper list; once per inputs set, the Shifts days strip. Two locks of the same inputs must be equal.
import { createHash } from "node:crypto";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { LOG_COLS } from "./engine/inputs/tables";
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
function draftOf(r: readonly Cell[]): LogDraft {
  const qty = r[LOG_COLS.qty];
  return {
    date: typeof r[LOG_COLS.date] === "number" ? isoOf(r[LOG_COLS.date] as number) : "", shift: str(r[LOG_COLS.shift]) as LogDraft["shift"],
    stage: str(r[LOG_COLS.stage]), machine: str(r[LOG_COLS.machine]), fg: str(r[LOG_COLS.fg]), part: str(r[LOG_COLS.part]),
    qty: typeof qty === "number" ? qty : null, partsNo: str(r[LOG_COLS.partsNo]), mo: str(r[LOG_COLS.mo]), bom: str(r[LOG_COLS.bom]),
    note: str(r[LOG_COLS.note]), sure: true, file: 0,
  };
}

/** Take the screen lock of an inputs set (the app's adapters and engine). */
export function takeScreenLock(inp: TrackInputs): ScreenLock {
  const days = ENG.logDays(inp, undefined, 1e9), screens: Record<string, string> = {};
  const put = (day: number | string, name: string, v: unknown) => { screens[`${day}|${name}`] = sha(v); };
  const weeks = [...new Set(inp.weekly.map((r) => r[0]).filter((w): w is number => typeof w === "number"))].sort((a, b) => a - b);
  put("all", "shifts.days", [...attendanceDays(inp)].sort(([a], [b]) => a.localeCompare(b)).map(([d, s]) => [d, [...s].sort()]));
  for (const d of days) {
    const run = { ...inp, rd: d, shift: WHOLE_DAY }, out = ENG.computeAll(run);
    const tr = trTrackerRows(run, out), lv = lvTrackerRows(run, out);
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
    const own = inp.log.filter((r) => r[LOG_COLS.date] === d), before = ENG.computeAll({ ...run, log: inp.log.filter((r) => r[LOG_COLS.date] !== d) });
    put(d, "papers.warnings", stageWarnings(before, out, own.map(draftOf), isoOf(d)));
    put(d, "log.moved", movedMos(before, out));
    // Trace's paper list of the first orders and codes of both lines
    put(d, "trace", [...tr.slice(0, 15), ...lv.slice(0, 15)].map((r) => [logOf(run, { mo: r.mo }), logOf(run, { bom: r.bom })]));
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

import { ATT_COLS, LOG_COLS, MTR_COLS, ZERO_COLS, type Grid, type TrackInputs } from "./engine";

// From which recorded day on a change of the inputs moves the figures (#1423). A day is read as it was recorded up to it
// (ADR 0143), so new papers leave the days before their own as they were; what is no dated record (a plan, a parts map,
// a setting, a floor count) may move any day.

/** The dated inputs: a day reads their rows up to itself. */
const DATED = { log: LOG_COLS.date, att: ATT_COLS.date, mtr: MTR_COLS.date, zero: ZERO_COLS.date } as const;
/** The delay notes: no figure of a day reads them. */
const NO_FIGURE = "mof";
/** The run's own day and shift: each run sets its own. */
const ASKED = ["rd", "shift"];

const EVERY_DAY = -Infinity, NO_DAY = Infinity;
type Row = Grid[number];
const same = (a: Row | undefined, b: Row | undefined) => !!a && !!b && a.length === b.length && a.every((c, i) => c === b[i]);

/** The first day (serial) whose figures the change may move: Infinity when none, -Infinity when any day may. */
export function movedFrom(was: TrackInputs, now: TrackInputs): number {
  let from = NO_DAY;
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)]) as Set<keyof TrackInputs>) {
    if (key === NO_FIGURE || ASKED.includes(key)) continue;
    if (!(key in DATED)) { if (JSON.stringify(was[key]) !== JSON.stringify(now[key])) return EVERY_DAY; continue; }
    const at = DATED[key as keyof typeof DATED], a = was[key] as Grid, b = now[key] as Grid;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (same(a[i], b[i])) continue;
      // a row voided is blank in its place: the day it stood on is the other side's; a row with no day at all moves any
      const days = [a[i], b[i]].flatMap((r) => (r && typeof r[at] === "number" ? [Math.floor(r[at] as number)] : []));
      if (!days.length) return EVERY_DAY;
      from = Math.min(from, ...days);
    }
  }
  return from;
}

/** One change of the inputs in force: from the stamp before to its own, and the first day it may move. */
export interface InputsMove { from: number; at: number; day: number }

/** The first day the changes from one stamp to another may move; any day when a change between them is not known. */
export function movedBetween(moves: readonly InputsMove[], from: number, at: number): number {
  let day = NO_DAY;
  for (let ver = from; ver !== at;) {
    const m = moves.find((x) => x.from === ver);
    if (!m || m.at <= ver) return EVERY_DAY;
    day = Math.min(day, m.day); ver = m.at;
  }
  return day;
}

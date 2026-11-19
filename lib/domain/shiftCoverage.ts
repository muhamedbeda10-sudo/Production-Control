// The shift log's last days at a glance: for each day, whether every
// department that has people recorded its attendance (complete), only some
// did (partial), none did (none), or it was not a working day and nothing was
// recorded (off — a Friday or one of the factory's holidays).

import { addDaysISO } from "./dateSlicer";
import { isFridayISO } from "./dates";
import type { RosterDept } from "./shifts";

export type ShiftDayState = "complete" | "partial" | "none" | "off";

export interface ShiftCoverageDay {
  dateISO: string;
  state: ShiftDayState;
  /** The expected departments that recorded the day. */
  recorded: RosterDept[];
  /** The expected departments that did not. */
  missing: RosterDept[];
}

/** The last `days` days up to `todayISO`, oldest first.
 *  `expected`: the departments that should record (those with people, in the
 *  line or section on screen); `recordedByDay`: the departments that recorded
 *  each day; `holidays`: the factory's days off besides Fridays. */
export function shiftCoverage(o: {
  todayISO: string;
  days: number;
  expected: readonly RosterDept[];
  recordedByDay: ReadonlyMap<string, ReadonlySet<RosterDept>>;
  holidays: ReadonlySet<string>;
}): ShiftCoverageDay[] {
  const out: ShiftCoverageDay[] = [];
  for (let i = o.days - 1; i >= 0; i--) {
    const dateISO = addDaysISO(o.todayISO, -i);
    const got = o.recordedByDay.get(dateISO);
    const recorded = o.expected.filter((d) => got?.has(d));
    const missing = o.expected.filter((d) => !got?.has(d));
    const off = isFridayISO(dateISO) || o.holidays.has(dateISO);
    const state: ShiftDayState =
      o.expected.length === 0 ? (got?.size ? "complete" : off ? "off" : "none")
      : missing.length === 0 ? "complete"
      : recorded.length > 0 ? "partial"
      // a day off with nothing recorded is not a day missing
      : off ? "off" : "none";
    out.push({ dateISO, state, recorded, missing });
  }
  return out;
}

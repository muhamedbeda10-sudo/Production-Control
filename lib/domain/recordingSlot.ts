// Which factory day a production record made NOW counts on. Pure, so the rule
// is tested without a clock or a database.
//
// A record counts on the factory day it is typed (the factory's own clock,
// whatever the server's). Its shift (day or night) is not the clock's: the
// supervisor picks it on every record (Beda 04-12, spec #130). A
// record that names its own day (a machine card's day, the assistant's dated
// row) counts on that day. Every write of the Daily log made "now" goes
// through this one rule (lib/server/recordingSlot.ts), so a figure, its
// take-back and a return typed in the same minute land on the same day.
//
// A row's shift is stored S9 (day) | S11 (night) — shiftNameOf reads it; a
// delivery and the rows recorded before it was asked carry none.

import { factoryDayISO } from "./dates";

export interface RecordingSlot {
  /** The factory day the record counts on. */
  dayISO: string;
}

/** The day a record made at `now` counts on: the factory's today. */
export function recordingSlot(now: Date): RecordingSlot {
  return { dayISO: factoryDayISO(now) };
}

/** The day of a record that names its own day — that day; one that names none, today's. */
export function datedSlot(dayISO: string | null | undefined, now: Date): RecordingSlot {
  return dayISO ? { dayISO } : recordingSlot(now);
}

/** "day" / "night" / null of a stored shift — a row with none says neither. */
export type ShiftName = "day" | "night";
export const shiftNameOf = (shift: string | null | undefined): ShiftName | null => (shift === "S11" ? "night" : shift === "S9" ? "day" : null);

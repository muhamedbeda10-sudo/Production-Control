// Which factory day a production record made NOW counts on. Pure, so the rule
// is tested without a clock or a database.
//
// A record counts on the factory day it is typed (the factory's own clock,
// whatever the server's). Its shift (day or night) is not the clock's: the
// supervisor picks it on every record (Beda 04-12, spec #130) — recordShift. A
// record that names its own day (a machine card's day, the assistant's dated
// row) counts on that day. Every write of the Daily log made "now" goes
// through this one rule (lib/server/recordingSlot.ts), so a figure, its
// take-back and a return typed in the same minute land on the same day.
//
// The Daily log's older rows keep the shift they were recorded with (day or
// night) — shiftNameOf reads it for them; an admin still changes it there.

import { DELIVERED_STAGE } from "./constants";
import { factoryDayISO } from "./dates";

export interface RecordingSlot {
  /** The factory day the record counts on. */
  dayISO: string;
  /** No shift: a record made now counts on the day alone. */
  shift: null;
}

/** The day a record made at `now` counts on: the factory's today. */
export function recordingSlot(now: Date): RecordingSlot {
  return { dayISO: factoryDayISO(now), shift: null };
}

/** The day of a record that names its own day — that day; one that names none, today's. */
export function datedSlot(dayISO: string | null | undefined, now: Date): RecordingSlot {
  return dayISO ? { dayISO, shift: null } : recordingSlot(now);
}

/** "day" / "night" / null of a stored shift — a row with none says neither. */
export type ShiftName = "day" | "night";
export const shiftNameOf = (shift: string | null | undefined): ShiftName | null => (shift === "S11" ? "night" : shift === "S9" ? "day" : null);

/** The shift a person picked for a record, as stored (S9 day | S11 night),
 *  or null when none was picked. Every production record carries one (spec #130). */
export function recordShift(raw: unknown): "S9" | "S11" | null {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "day" || v === "s9" ? "S9" : v === "night" || v === "s11" ? "S11" : null;
}

/** Whether a record at `stage` carries a shift: every production stage; a delivery is no production. */
export const recordsShift = (stage: string): boolean => stage !== DELIVERED_STAGE;

/** What a record without a shift is answered with. */
export const SHIFT_REQUIRED = "Pick the shift first — Day or Night. Nothing was saved.";

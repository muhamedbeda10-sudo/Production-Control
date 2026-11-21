// Which factory day a production record made NOW counts on. Pure, so the rule
// is tested without a clock or a database.
//
// A record counts on the factory day it is typed (the factory's own clock,
// whatever the server's), with no shift: the plant records by the day. A
// record that names its own day (a machine card's day, the assistant's dated
// row) counts on that day. Every write of the Daily log made "now" goes
// through this one rule (lib/server/recordingSlot.ts), so a figure, its
// take-back and a return typed in the same minute land on the same day.
//
// The Daily log's older rows keep the shift they were recorded with (day or
// night) — shiftNameOf reads it for them; an admin still changes it there.

import { factoryDayISO } from "./dates";
import type { ShiftCode } from "./shifts";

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
export const SHIFT_CODE_OF: Record<ShiftName, ShiftCode> = { day: "S9", night: "S11" };
export const SHIFT_NAME_LABEL: Record<ShiftName, string> = { day: "Day shift", night: "Night shift" };

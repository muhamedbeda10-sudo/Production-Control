// Which factory day and which shift a production record made NOW counts on.
// Pure, so the rule is tested without a clock or a database.
//
// The plant records the day shift as it works and the night shift the next
// morning, when the day people come in. So the moment a record is typed says
// which shift made the pieces — by the plant's own RECORDING WINDOWS
// (Admin → Settings): each is a stretch of the factory clock, the shift a
// record typed in it counts on, and whether that is the same day's or the
// working day before's. Out of the box:
//   00:00–10:00 — the NIGHT shift of the working day before: yesterday,
//     stepping back over a Friday or a holiday unless the shift log has
//     someone on that shift that day (Saturday morning records Thursday's night);
//   10:00–24:00 — today's DAY shift.
// A time no window covers counts on today's day shift.
// Every write of the Daily log made "now" goes through this one rule
// (lib/server/recordingSlot.ts), so a figure, its take-back and a return typed
// in the same minute land on the same day and shift.

import { addDaysISO } from "./dateSlicer";
import { factoryClockHHMM, factoryDayISO, isFridayISO } from "./dates";
import { DEFAULT_SHIFT, isShiftCode, type ShiftCode } from "./shifts";

/** Until when in the morning a record is the night shift's, out of the box. */
export const NIGHT_RECORD_UNTIL = "10:00";
/** The end of the factory day, as a window's end. */
export const END_OF_DAY = "24:00";
/** How many windows a day can be cut into. */
export const MAX_RECORD_WINDOWS = 8;
/** How many days back the working day before is looked for across days off. */
const BACK_DAYS = 7;

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A factory clock reading, "HH:MM". */
export const isClockTime = (s: string): boolean => CLOCK.test(s);

/** Which day a window's records count on: the day they are typed, or the working day before it. */
export const RECORD_DAYS = ["today", "before"] as const;
export type RecordDay = (typeof RECORD_DAYS)[number];
export const RECORD_DAY_LABEL: Record<RecordDay, string> = { today: "the same day", before: "the working day before" };

/** A stretch of the factory clock and what a record typed in it counts on. */
export interface RecordWindow {
  /** "HH:MM", included. */
  from: string;
  /** "HH:MM", excluded — "24:00" for the end of the day. */
  to: string;
  shift: ShiftCode;
  day: RecordDay;
}

/** What a record typed in no window counts on. */
const UNCOVERED = { shift: DEFAULT_SHIFT, day: "today" } as const;

/** The windows the plant starts with: the night shift's records until
 *  10:00, the day shift's from it on. */
export function defaultRecordWindows(): RecordWindow[] {
  return [{ from: "00:00", to: NIGHT_RECORD_UNTIL, shift: "S11", day: "before" }, { from: NIGHT_RECORD_UNTIL, to: END_OF_DAY, shift: "S9", day: "today" }];
}

/** A window off a form or the stored list: its own four fields, nothing else
 *  kept; null when one is missing or not its kind. Its times are judged with
 *  the whole set (recordWindowsError). */
export function toRecordWindow(x: unknown): RecordWindow | null {
  if (!x || typeof x !== "object") return null;
  const w = x as Record<string, unknown>;
  if (typeof w.from !== "string" || typeof w.to !== "string" || typeof w.shift !== "string" || !isShiftCode(w.shift)) return null;
  if (w.day !== "today" && w.day !== "before") return null;
  return { from: w.from.trim(), to: w.to.trim(), shift: w.shift, day: w.day };
}

/** The windows in clock order — how they are kept and listed. */
export const inClockOrder = (windows: readonly RecordWindow[]): RecordWindow[] => [...windows].sort((a, b) => a.from.localeCompare(b.from));

/** Why a set of windows cannot be saved; null when it can. */
export function recordWindowsError(windows: readonly RecordWindow[]): string | null {
  if (windows.length === 0) return "Keep at least one recording window.";
  if (windows.length > MAX_RECORD_WINDOWS) return `At most ${MAX_RECORD_WINDOWS} recording windows.`;
  for (const w of windows) {
    if (!isClockTime(w.from)) return "A window starts at a time of day, like 10:00.";
    if (w.to !== END_OF_DAY && !isClockTime(w.to)) return "A window ends at a time of day, like 10:00 — or at the end of the day.";
    if (w.from >= w.to) return `The window ${w.from}–${w.to} ends before it starts — a window stays inside one day (split one that runs past midnight in two).`;
  }
  const sorted = inClockOrder(windows);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].from < sorted[i - 1].to) return `The windows ${sorted[i - 1].from}–${sorted[i - 1].to} and ${sorted[i].from}–${sorted[i].to} overlap — a time of day counts on one shift.`;
  }
  return null;
}

/** The plant's windows as stored (Settings.recordWindows), in clock order —
 *  or its starting two where nothing valid is stored. */
export function parseRecordWindows(raw: unknown): RecordWindow[] {
  if (Array.isArray(raw)) {
    const windows = raw.map(toRecordWindow);
    if (windows.every((w): w is RecordWindow => w !== null) && recordWindowsError(windows) === null) return inClockOrder(windows);
  }
  return defaultRecordWindows();
}

/** The window a clock reading falls in; null in a gap. */
export function windowAt(windows: readonly RecordWindow[], hhmm: string): RecordWindow | null {
  return windows.find((w) => w.from <= hhmm && hhmm < w.to) ?? null;
}

/** The stretches of the day no window covers — they count on today's day shift. */
export function uncoveredStretches(windows: readonly RecordWindow[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let at = "00:00";
  for (const w of inClockOrder(windows)) {
    if (w.from > at) out.push({ from: at, to: w.from });
    if (w.to > at) at = w.to;
  }
  if (at < END_OF_DAY) out.push({ from: at, to: END_OF_DAY });
  return out;
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const clockOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** The windows with one more that fits, for the form's "Add a window": the
 *  first uncovered stretch — or, on a day fully covered, the second half of
 *  its longest window, which is cut to make room. A day cut into windows too
 *  short to halve gets none. */
export function withNewWindow(windows: readonly RecordWindow[]): RecordWindow[] {
  const free = uncoveredStretches(windows)[0];
  if (free) return [...windows, { from: free.from, to: free.to, ...UNCOVERED }];
  const span = (w: RecordWindow) => minutesOf(w.to) - minutesOf(w.from);
  const widest = windows.reduce((a, b) => (span(b) > span(a) ? b : a));
  // on a half hour, so the form's own times can show it
  const cut = clockOf(minutesOf(widest.from) + Math.floor(span(widest) / 60) * 30);
  if (cut === widest.from) return [...windows];
  return [...windows.map((w) => (w === widest ? { ...w, to: cut } : w)), { ...widest, from: cut }];
}

export interface RecordingSlot {
  /** The factory day the record counts on. */
  dayISO: string;
  shift: ShiftCode;
}

export interface SlotCalendar {
  /** The plant's recording windows — its starting ones when left out. */
  windows?: readonly RecordWindow[];
  /** The factory's days off besides Fridays. */
  holidays?: ReadonlySet<string>;
  /** The days the shift log has someone present, by shift. */
  shiftDays?: Partial<Record<ShiftCode, ReadonlySet<string>>>;
}

/** What a record made at this moment counts on: its window's shift and day, and until when. */
export function recordingRule(now: Date, windows: readonly RecordWindow[] = defaultRecordWindows()): { shift: ShiftCode; day: RecordDay; until: string } {
  const clock = factoryClockHHMM(now);
  const w = windowAt(windows, clock);
  if (w) return { shift: w.shift, day: w.day, until: w.to };
  // a gap runs to the next window, or to the end of the day
  const next = [...windows].map((x) => x.from).filter((from) => from > clock).sort()[0];
  return { ...UNCOVERED, until: next ?? END_OF_DAY };
}

/** Whether a record made at this moment counts on the working day before —
 *  when the rule has to read the calendar. */
export function looksBack(now: Date, windows?: readonly RecordWindow[]): boolean {
  return recordingRule(now, windows).day === "before";
}

/** The working day before `todayISO` for a shift: the day before, stepping
 *  back over days off nobody worked that shift on. */
export function workingDayBefore(todayISO: string, shift: ShiftCode, cal: Pick<SlotCalendar, "holidays" | "shiftDays"> = {}): string {
  for (let i = 1; i <= BACK_DAYS; i++) {
    const d = addDaysISO(todayISO, -i);
    const off = isFridayISO(d) || !!cal.holidays?.has(d);
    if (!off || cal.shiftDays?.[shift]?.has(d)) return d;
  }
  return addDaysISO(todayISO, -1);
}

/** The day and shift a record made at `now` counts on. */
export function recordingSlot(now: Date, cal: SlotCalendar = {}): RecordingSlot {
  const todayISO = factoryDayISO(now);
  const { shift, day } = recordingRule(now, cal.windows);
  return { dayISO: day === "before" ? workingDayBefore(todayISO, shift, cal) : todayISO, shift };
}

/** The day and shift of a record that names its own day (a machine card's
 *  day, the assistant's dated row). A shift said outright stands with the
 *  day as given; today — or the day now being recorded — follows the clock
 *  like any record made now; any other day is the day shift's unless said. */
export function datedSlot(dayISO: string, shift: string | null | undefined, now: Date, cal: SlotCalendar = {}): RecordingSlot {
  if (shift && isShiftCode(shift)) return { dayISO, shift };
  const slot = recordingSlot(now, cal);
  if (dayISO === factoryDayISO(now) || dayISO === slot.dayISO) return slot;
  return { dayISO, shift: DEFAULT_SHIFT };
}

/** "day" / "night" / null of a stored shift — a row with none says neither. */
export type ShiftName = "day" | "night";
export const shiftNameOf = (shift: string | null | undefined): ShiftName | null => (shift === "S11" ? "night" : shift === "S9" ? "day" : null);
export const SHIFT_CODE_OF: Record<ShiftName, ShiftCode> = { day: "S9", night: "S11" };
export const SHIFT_NAME_LABEL: Record<ShiftName, string> = { day: "Day shift", night: "Night shift" };

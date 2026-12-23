import { factoryWallClockMs, parseISODate, toISODate } from "./dates";
import { clockMinutes } from "./downtime";
import { ATTENDANCE_TIME } from "./shifts";

const DAY = 86400000;
export interface StopPeriod {
  date: Date | string;
  hours: number;
  startTime?: string | null;
  endTime?: string | null;
  endsNextDay?: boolean;
  isOpen?: boolean;
  endDate?: Date | string | null;
}
const isoOf = (date: Date | string) => typeof date === "string" ? date.slice(0, 10) : toISODate(date);
const dayMs = (date: Date | string) => parseISODate(isoOf(date))?.getTime();

/** Factory wall-clock coordinates, the same minute arithmetic as the entered clock range. */
export function stopPeriodBounds(row: StopPeriod, openEnd = Infinity): { start: number; end: number } | null {
  const day = dayMs(row.date), startMinute = row.startTime ? clockMinutes(row.startTime) : null;
  if (day === undefined || startMinute === null) return null;
  const start = day + startMinute * 60000;
  if (row.isOpen) return { start, end: openEnd };
  const endMinute = row.endTime ? clockMinutes(row.endTime) : null;
  const endDay = row.endDate ? dayMs(row.endDate) : day + (row.endsNextDay ? DAY : 0);
  if (endMinute === null || endDay === undefined) return null;
  const end = endDay + endMinute * 60000;
  return end > start ? { start, end } : null;
}

/** A stop as the repeat rule reads it: its period, and the shift of one with no clock time (none on an older one). */
export interface ShiftStop extends StopPeriod { shift?: string | null }
const shiftStart = (s: "day" | "night") => clockMinutes(ATTENDANCE_TIME[s].slice(0, 5))! * 60000;
/** The shifts a stop stood in ("2026-12-22 Day") and the days it touched. A timed stop: every shift it covers, however
 *  long (a night runs to the next morning's Day start, so 02:00 is the night of the day before); one still open: its
 *  start's shift. With no clock time: its own shift, or its whole day when it has none. */
function stoodIn(row: ShiftStop): { shifts: Set<string>; days: Set<string>; whole: boolean } {
  const day = isoOf(row.date), bounds = stopPeriodBounds(row), shifts = new Set<string>(), days = new Set([day]);
  if (!bounds) {
    for (const s of row.shift ? [row.shift] : ["Day", "Night"]) shifts.add(`${day} ${s}`);
    return { shifts, days, whole: !row.shift };
  }
  const { start } = bounds, end = row.isOpen ? start + 1 : bounds.end, dayStart = shiftStart("day"), nightStart = shiftStart("night");
  for (let d = Math.floor(start / DAY) * DAY - DAY; d < end; d += DAY) {
    const iso = toISODate(new Date(d));
    if (start < d + DAY && end > d) days.add(iso);
    if (start < d + nightStart && end > d + dayStart) shifts.add(`${iso} Day`);
    if (start < d + DAY + dayStart && end > d + nightStart) shifts.add(`${iso} Night`);
  }
  return { shifts, days, whole: false };
}
/** Whether two stops of one machine may be one stop recorded twice (ADR 0133): at least one has no clock time and they
 *  stood in the same shift, whatever their hours; one with no shift either is set against the other's days. Two timed
 *  stops never ask: their overlap is refused. */
export function stopRepeats(a: ShiftStop, b: ShiftStop): boolean {
  if (stopPeriodBounds(a) && stopPeriodBounds(b)) return false;
  const x = stoodIn(a), y = stoodIn(b), meet = (p: Set<string>, q: Set<string>) => [...p].some((v) => q.has(v));
  return meet(x.shifts, y.shifts) || ((x.whole || y.whole) && meet(x.days, y.days));
}

export function elapsedStopHours(row: StopPeriod, now: Date): number {
  if (!row.isOpen) return row.hours;
  const bounds = stopPeriodBounds(row, factoryWallClockMs(now));
  return bounds ? Math.max(0, bounds.end - bounds.start) / 3600000 : 0;
}

/** New open/dated incidents count only their elapsed overlap with the requested factory days.
 * Previously recorded rows without endDate retain their original start-day booking. */
export function downtimeHoursInRange(row: StopPeriod, fromISO: string, toISO: string, now: Date): number {
  if (!row.isOpen && !row.endDate) return isoOf(row.date) >= fromISO && isoOf(row.date) <= toISO ? row.hours : 0;
  const bounds = stopPeriodBounds(row, factoryWallClockMs(now));
  const from = parseISODate(fromISO)?.getTime(), to = parseISODate(toISO)?.getTime();
  if (!bounds || from === undefined || to === undefined || to < from) return 0;
  return Math.max(0, Math.min(bounds.end, to + DAY) - Math.max(bounds.start, from)) / 3600000;
}

/** A stop's clock span cut to the factory days `fromISO`..`toISO` (ms); null when its times are not known or it falls
 *  outside. Overlapping spans of one machine are counted once (`unionHours` in downtime.ts). */
export function stopSpanInWindow(row: StopPeriod, fromISO: string, toISO: string, now: Date): { start: number; end: number } | null {
  const bounds = stopPeriodBounds(row, factoryWallClockMs(now));
  const from = parseISODate(fromISO)?.getTime(), to = parseISODate(toISO)?.getTime();
  if (!bounds || from === undefined || to === undefined) return null;
  const start = Math.max(bounds.start, from), end = Math.min(bounds.end, to + DAY);
  return end > start ? { start, end } : null;
}

/** Includes an older incident still open or closed inside this window. */
export function downtimeWindowWhere(fromISO: string, toISO: string) {
  return { date: { lte: parseISODate(toISO)! }, OR: [{ date: { gte: parseISODate(fromISO)! } }, { isOpen: true }, { endDate: { gte: parseISODate(fromISO)! } }] };
}

/** A recorded stop as it stands at `now`: its hours so far, and those that
 *  fall on `dayISO` — what the Shifts screen and the assistant's sheet show. */
export function liveStopHours(
  r: { dateISO?: string; storedHours?: number; hours: number; startTime?: string | null; endTime?: string | null; endsNextDay?: boolean; isOpen?: boolean; endDateISO?: string | null },
  dayISO: string,
  now: Date,
): { hours: number; dayHours: number } {
  const p: StopPeriod = { date: r.dateISO ?? dayISO, hours: r.storedHours ?? r.hours, startTime: r.startTime, endTime: r.endTime, endsNextDay: r.endsNextDay, isOpen: r.isOpen, endDate: r.endDateISO };
  return { hours: elapsedStopHours(p, now), dayHours: downtimeHoursInRange(p, dayISO, dayISO, now) };
}

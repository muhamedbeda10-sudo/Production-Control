// Excel serial-date conversion + day-number helpers.
// The VBA compares dates via DOnly = Int(CDbl(date)) — i.e. the integer day.
// We mirror that with an integer "day number" (days since the Unix epoch, UTC),
// which preserves all the <=, ==, < comparisons the worklist logic relies on.

const MS_PER_DAY = 86_400_000;
/** Excel's day 0, 1899-12-30 (it counts the 1900 leap-year bug), as UTC ms: the day serials of the sheet, the
 *  engine and an imported workbook all count from it. The one place it is written (the engine has its own copy). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

/** A day serial as UTC ms (its fraction, a time of day, kept). */
export const serialToUtcMs = (serial: number): number => EXCEL_EPOCH_MS + serial * MS_PER_DAY;
/** UTC ms as the nearest day serial. */
export const utcMsToSerial = (ms: number): number => Math.round((ms - EXCEL_EPOCH_MS) / MS_PER_DAY);

/** Excel serial number (e.g. 46211) -> JS Date at UTC midnight. A cell that
 *  carries a time of day (46211.479, a pasted datetime) is that
 *  day: the day columns hold midnight, and a row at 11:30 would never meet
 *  the clerk's row for the same MO and day. */
export function excelSerialToDate(serial: number): Date {
  return new Date(serialToUtcMs(Math.floor(serial)));
}

/** Integer day number (UTC) — the canonical unit for all worklist comparisons. */
export function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / MS_PER_DAY);
}

/** Day number -> JS Date at UTC midnight. */
export function dateFromDayNumber(day: number): Date {
  return new Date(day * MS_PER_DAY);
}

/** UTC-midnight Date for a Y/M/D (month is 1-based). */
export function utcDate(year: number, month1: number, day: number): Date {
  return new Date(Date.UTC(year, month1 - 1, day));
}

/** UTC-midnight Date for a Y/M/D that exists on the calendar, or null: Date.UTC
 *  quietly rolls 2026-02-30 over to 2026-03-02 and month 25 into two years
 *  later, and a typed or imported date must never land on another day. */
export function calendarDate(year: number, month1: number, day: number): Date | null {
  const d = utcDate(year, month1, day);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month1 - 1 && d.getUTCDate() === day ? d : null;
}

/** Parse a yyyy-mm-dd string (from <input type=date>) to a UTC-midnight Date. */
export function parseISODate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  return calendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Format a Date as yyyy-mm-dd (UTC) for date inputs. */
export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// ---- plan-month labels ("July 2026") — the monthly plan import tags orders
// with this label, and the material tab files its sheets under the same one.

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-07" (an <input type="month"> value) → "July 2026"; null if malformed. */
export function monthLabelFromInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return null;
  return `${MONTH_NAMES[idx]} ${m[1]}`;
}

/** "July 2026" → "2026-07" for an <input type="month"> default; null if not a label. */
export function monthInputFromLabel(label: string): string | null {
  const m = /^([A-Za-z]+)\s+(\d{4})$/.exec(label.trim());
  if (!m) return null;
  const idx = MONTH_NAMES.findIndex((n) => n.toLowerCase() === m[1].toLowerCase());
  if (idx < 0) return null;
  return `${m[2]}-${String(idx + 1).padStart(2, "0")}`;
}

/** The last day of a monthly plan's month ("December 2026" → "2026-12-31"), or null when it is no month. */
export function monthEndISO(label: string): string | null {
  const v = monthInputFromLabel(label);
  if (!v) return null;
  const [y, m] = v.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The day a screen asks for (?day=): a real day not after today, else today. */
export function pastDayOr(asked: string | null | undefined, todayISO: string): string {
  const d = asked?.trim();
  return d && parseISODate(d) && d <= todayISO ? d : todayISO;
}

/** Today's month as a label, e.g. "September 2026". */
export function currentMonthLabel(now: Date = new Date()): string {
  return `${MONTH_NAMES[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

/** Sort key so "August 2026" comes after "July 2026" — labels that are not
 *  months sort last, in their own order. */
export function monthLabelSortKey(label: string): number {
  const v = monthInputFromLabel(label);
  return v ? Number(v.replace("-", "")) : -1;
}

// built once: a chat thread asks for the day of every message on each render
const CAIRO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });

/** The calendar day of a moment as the factory sees it (Africa/Cairo),
 *  "2026-09-07" — a close at 00:30 counts on the day it was made, not on the
 *  UTC day that was still yesterday. */
export function factoryDayISO(at: Date): string {
  return CAIRO_DAY.format(at);
}

const CAIRO_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Cairo", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** How far the factory's clock is ahead of UTC at one instant, in ms. */
function cairoOffsetMs(t: number): number {
  const p = Object.fromEntries(CAIRO_PARTS.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - (t - (t % 1000));
}

/** The first instant of a factory day ("2026-09-07") — the lower bound of a
 *  query over timestamps made that day, the inverse of factoryDayISO. Two
 *  passes, so a day that starts inside a daylight-saving jump still lands on
 *  its real first moment. Null for a malformed day. */
export function factoryDayStart(iso: string): Date | null {
  const d = parseISODate(iso);
  if (!d) return null;
  const midnight = d.getTime();
  let t = midnight - cairoOffsetMs(midnight);
  t = midnight - cairoOffsetMs(t);
  return new Date(t);
}

/** The factory clock's time of day at an instant: "07:30". */
export function factoryClockHHMM(at: Date): string {
  const p = Object.fromEntries(CAIRO_PARTS.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}

/** Whether a day ("2026-11-20") is a Friday — the plant's weekly day off. */
export function isFridayISO(iso: string): boolean {
  return new Date(`${iso}T00:00:00Z`).getUTCDay() === 5;
}

/** Today as a day-only Date (UTC midnight of the FACTORY's calendar day,
 *  Africa/Cairo) — what every "today" comparison against a stored day column
 *  must use. `new Date()` alone is the UTC day, which is still yesterday
 *  between midnight and 02:00–03:00 Cairo, when the night shift is recorded. */
export function factoryToday(now: Date = new Date()): Date {
  return parseISODate(factoryDayISO(now))!;
}

/** Whole factory days from one moment back to another: 0 on the same Cairo
 *  day, 1 for the day before it. What "Today" and "Yesterday" mean on screen —
 *  the same on the server and in a browser in any zone, so a page rendered on
 *  one and hydrated on the other agrees. */
export function factoryDaysBefore(at: Date, now: Date): number {
  return dayNumber(factoryToday(now)) - dayNumber(factoryToday(at));
}

/** The factory clock's reading at an instant, to the minute, written as if it
 *  were UTC: 08:58 Cairo on 4 Oct → Date.UTC(2026, 9, 4, 8, 58). For an axis
 *  drawn in UTC whose times are the factory's wall clock. */
export function factoryWallClockMs(at: Date): number {
  const [h, m] = factoryClockHHMM(at).split(":").map(Number);
  return factoryToday(at).getTime() + (h * 60 + m) * 60_000;
}

// The app's ONE way of writing dates and numbers on screen. Exports keep ISO
// (2026-10-04) — a spreadsheet sorts and filters those — and everything a
// person reads goes through here, so a date or a quantity looks the same on
// every page.

import { MONTH_SHORT as MONTHS, WEEKDAY_SHORT as DAYS, factoryClock, perFactoryZone } from "./dates";

interface Parts { y: number; m: number; d: number; wd: number; hh: string; mm: string }

function factoryParts(at: Date): Parts {
  const p = factoryClock(at);
  return { y: Number(p.year), m: Number(p.month) - 1, d: Number(p.day), wd: DAYS.indexOf(p.weekday), hh: p.hour, mm: p.minute };
}

/** A calendar day ("2026-10-04", or a Date at that day's UTC midnight — how
 *  the ledger stores days) as its parts, read without any zone shift. */
function dayParts(day: string | Date): Parts | null {
  const d = typeof day === "string" ? new Date(`${day.slice(0, 10)}T00:00:00Z`) : day;
  if (Number.isNaN(d.getTime())) return null;
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), hh: "00", mm: "00" };
}

const thisYear = (now: Date) => factoryParts(now).y;

/** "4 Oct" in the current year, "4 Oct 2025" otherwise. */
const dayMonth = (p: Parts, now: Date) => (p.y === thisYear(now) ? `${p.d} ${MONTHS[p.m]}` : `${p.d} ${MONTHS[p.m]} ${p.y}`);

/** A day: "Sun 4 Oct" in the current year, "Sat 4 Oct 2025" otherwise.
 *  An empty or malformed value reads "—". */
export function formatDate(day: string | Date | null | undefined, now: Date = new Date()): string {
  if (!day) return "—";
  const p = dayParts(day);
  if (!p) return typeof day === "string" ? day : "—";
  const base = `${DAYS[p.wd]} ${p.d} ${MONTHS[p.m]}`;
  return p.y === thisYear(now) ? base : `${base} ${p.y}`;
}

// The moment a question is asked, as the assistant is told it: "Sunday 4 October 2026 at 08:58" (Intl's en-GB wording).
const FACTORY_MOMENT_LONG = perFactoryZone((timeZone) => new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}));
/** A moment on the factory clock in words, for the assistant's context: "Sunday 4 October 2026 at 08:58". */
export const formatFactoryMomentLong = (at: Date): string => FACTORY_MOMENT_LONG(at).format(at);

/** A moment on the factory clock: "4 Oct 08:58" in the current year,
 *  "4 Oct 2025 08:58" otherwise. */
export function formatDateTime(at: string | Date | null | undefined, now: Date = new Date()): string {
  if (!at) return "—";
  const d = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(d.getTime())) return typeof at === "string" ? at : "—";
  const p = factoryParts(d);
  return `${dayMonth(p, now)} ${p.hh}:${p.mm}`;
}

/** A moment as the factory clock reads it, "2026-10-04T08:58" with no zone: for a part that prints the moment it is given
 *  on the browser's own clock (Hadi's History). */
export function factoryStamp(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const p = factoryParts(d), two = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${two(p.m + 1)}-${two(p.d)}T${p.hh}:${p.mm}`;
}

/** A day with no weekday, for tight chart axes: "4 Oct" (year added when it
 *  is not the current one). */
export function formatDayShort(day: string | Date | null | undefined, now: Date = new Date()): string {
  if (!day) return "—";
  const p = dayParts(day);
  if (!p) return typeof day === "string" ? day : "—";
  return dayMonth(p, now);
}

// ---- numbers ----

/** A figure as the dashboards write it: whole numbers as they are, others
 *  to at most `digits` decimals — "1,284", "12.5". */
export const formatFigure = (n: number, digits = 3) => (Number.isInteger(n) ? n.toLocaleString("en") : n.toLocaleString("en", { maximumFractionDigits: digits }));
/** A share 0..1 as a percentage: "58%". */
export const formatShare = (f: number, digits = 0) => `${(f * 100).toFixed(digits)}%`;
/** A share 0..1 as a whole percentage, rounded half up: "58%", over 100 as it is ("130%"); an empty one reads `empty`
 *  ("—"). The screens' percent (docs/formatting.md); formatShare's toFixed rounds a negative half the other way. */
export const formatPercent = (f: number | null | undefined, empty = "—") => (f === null || f === undefined ? empty : `${Math.round(f * 100)}%`);

/** How many decimals each kind of figure is written with — fixed per field,
 *  so a column's figures line up on the decimal point. */
export const FIELD_DP = {
  count: 0, // pieces, units, rows
  weight: 2, // kg
  factor: 4, // per-unit factors (sheets per unit, actual per unit) — the nesting sheet writes 0.2207
  sheets: 3, // sheets for a job — fractions of a sheet: 1.287
  percent: 0,
  qty: 3, // quantities that may be fractional (units, pieces, sheets)
} as const;

/** A number at a fixed number of decimals with thousands separators:
 *  formatNumber(1234.5, 2) → "1,234.50". Null / NaN read "—". */
export function formatNumber(v: number | null | undefined, dp = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

/** A quantity: as many decimals as it needs, up to three —
 *  12 stays "12", 0.5 stays "0.5". */
export function formatQty(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { maximumFractionDigits: FIELD_DP.qty });
}

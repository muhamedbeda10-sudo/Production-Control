// The date slicer's arithmetic — pure, shared by every page that filters by
// date, so "Last 7 days" means the same seven days everywhere.
import { parseISODate } from "./dates";
import { formatDate } from "./format";

const DAY_MS = 86_400_000;
// fixed names (MONTH_SHORT), not the locale's — the server and the browser must print the same text
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function addDaysISO(iso: string, n: number): string {
  return new Date(ms(iso) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Days from `a` to `b` (b − a); 0 for the same day. */
export function daysBetweenISO(a: string, b: string): number {
  return Math.round((ms(b) - ms(a)) / DAY_MS);
}

/** The Saturday a day's work week started on — the plant's week. */
export function weekStartISO(iso: string): string {
  const dow = new Date(ms(iso)).getUTCDay(); // 6 = Saturday
  return addDaysISO(iso, -((dow + 1) % 7));
}

/** The quick filters a page may offer. The plant's work week starts on Saturday. */
export type PresetKey =
  | "today" | "yesterday" | "last3" | "last7" | "thisWeek" | "lastWeek" | "last14" | "thisMonth" | "lastMonth" | "last30" | "last90"
  | "next7" | "next30" | "overdue";

export const PRESET_LABEL: Record<PresetKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last3: "Last 3 days",
  last7: "Last 7 days",
  thisWeek: "This week",
  lastWeek: "Last week",
  last14: "Last 14 days",
  thisMonth: "This month",
  lastMonth: "Last month",
  last30: "Last 30 days",
  last90: "Last 90 days",
  next7: "Next 7 days",
  next30: "Next 30 days",
  overdue: "Overdue",
};

export interface SlicerPreset { key: string; label: string; from: string; to: string }

/** A quick filter's days. `min` is the start of the data, for "Overdue". */
export function presetRange(key: PresetKey, todayISO: string, min: string = addDaysISO(todayISO, -365)): { from: string; to: string } {
  const monthStart = `${todayISO.slice(0, 7)}-01`;
  switch (key) {
    case "today": return { from: todayISO, to: todayISO };
    case "yesterday": { const y = addDaysISO(todayISO, -1); return { from: y, to: y }; }
    case "last3": return { from: addDaysISO(todayISO, -2), to: todayISO };
    case "last7": return { from: addDaysISO(todayISO, -6), to: todayISO };
    case "last14": return { from: addDaysISO(todayISO, -13), to: todayISO };
    case "thisWeek": return { from: weekStartISO(todayISO), to: todayISO };
    case "lastWeek": { const start = weekStartISO(todayISO); return { from: addDaysISO(start, -7), to: addDaysISO(start, -1) }; }
    case "thisMonth": return { from: monthStart, to: todayISO };
    case "lastMonth": { const end = addDaysISO(monthStart, -1); return { from: `${end.slice(0, 7)}-01`, to: end }; }
    case "last30": return { from: addDaysISO(todayISO, -29), to: todayISO };
    case "last90": return { from: addDaysISO(todayISO, -89), to: todayISO };
    case "next7": return { from: todayISO, to: addDaysISO(todayISO, 6) };
    case "next30": return { from: todayISO, to: addDaysISO(todayISO, 29) };
    case "overdue": return { from: min, to: addDaysISO(todayISO, -1) };
  }
}

/** A period as the date filter writes it: "Tue 8 Dec", or "Sun 6 Dec → Tue 8 Dec". */
export const formatPeriod = (from: string, to: string): string => (from === to ? formatDate(from) : `${formatDate(from)} → ${formatDate(to)}`);

/** A period from the address (`?from=&to=`, real days, from <= to), else the screen's default quick pick, with its
 *  label (the slicer shows that pick as the default). One parse for every screen with a period (#455). */
export function periodFromAddress(sp: { from?: string; to?: string }, fallback: PresetKey, todayISO: string): { from: string; to: string; fallback: SlicerPreset } {
  const range = { key: fallback, label: PRESET_LABEL[fallback], ...presetRange(fallback, todayISO) };
  const { from = "", to = "" } = sp;
  const picked = parseISODate(from) && parseISODate(to) && from <= to;
  return picked ? { from, to, fallback: range } : { from: range.from, to: range.to, fallback: range };
}

/** The first day of the month before or after the one `monthISO` falls in. */
export function shiftMonthISO(monthISO: string, dir: -1 | 1): string {
  const [y, m] = monthISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10);
}

/** "December 2026": the calendar's month heading. */
export function monthTitle(monthISO: string): string {
  const [y, m] = monthISO.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The period ‹ › moves to (#842): a whole calendar month moves by a month, any other period by its own length;
 *  null when that would leave the strip (`min`..`max`). One day moves a day. */
export function stepPeriod(from: string, to: string, dir: -1 | 1, min: string, max: string): { from: string; to: string } | null {
  const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const [y, m] = from.split("-").map(Number);
  let next: { from: string; to: string };
  if (from.endsWith("-01") && to === monthEnd(y, m - 1)) {
    const d = new Date(Date.UTC(y, m - 1 + dir, 1));
    next = { from: d.toISOString().slice(0, 10), to: monthEnd(d.getUTCFullYear(), d.getUTCMonth()) };
  } else {
    const n = (daysBetweenISO(from, to) + 1) * dir;
    next = { from: addDaysISO(from, n), to: addDaysISO(to, n) };
  }
  const clamp = (iso: string) => (iso < min ? min : iso > max ? max : iso);
  return next.to < min || next.from > max ? null : { from: clamp(next.from), to: clamp(next.to) };
}

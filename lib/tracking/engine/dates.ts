// Dates as whole-day serial numbers (day 0 = 30-12-1899, as the plan files and the papers' sheets count them).
// The epoch, the month and weekday names and the serial of a calendar day are the app's one calendar (#287).
import { EXCEL_EPOCH_MS, MONTH_SHORT as MON, MS_PER_DAY, serialOfYmd } from "../../domain/rules/calendar";
import { str } from "./values";

/** [year, month 0-11, day of month, day of week 0 = Sunday] of a serial day. */
export function ymd(serial: number): [number, number, number, number] {
  const d = new Date(EXCEL_EPOCH_MS + Math.floor(serial) * MS_PER_DAY);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()];
}
export const pad2 = (n: number): string => (n < 10 ? "0" : "") + n;
/** dd-Mon */
export function fmtDM(s: number): string { const a = ymd(s); return pad2(a[2]) + "-" + MON[a[1]]; }
/** dd-mm-yyyy */
/** A serial as "YYYY-MM-DD". */
export function isoDay(s: number): string { const a = ymd(s); return a[0] + "-" + pad2(a[1] + 1) + "-" + pad2(a[2]); }
export function fmtDMY(s: number): string { const a = ymd(s); return pad2(a[2]) + "-" + pad2(a[1] + 1) + "-" + a[0]; }
/** The last day of the month of s. */
export function eomonth(s: number): number { const a = ymd(s); return serialOfYmd(a[0], a[1] + 1, 0); }
/** The first day of a month written 'Nov-2026' (or 'November 2026'); null when it is not a month. */
export function monthValue(t: unknown): number | null {
  const m = /^\s*([A-Za-z]+)[\s\-/]+(\d{4})\s*$/.exec(str(t));
  if (!m) return null;
  const mi = MON.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase());
  return mi < 0 ? null : serialOfYmd(+m[2], mi, 1);
}
/** A month's label, 'Dec-2026'. */
export function monthLabel(serial: number): string { const a = ymd(serial); return MON[a[1]] + "-" + a[0]; }
/** Month labels, newest first, each once (labels that are not months dropped). */
export function monthsSort(labels: readonly string[]): string[] {
  return [...new Set(labels)].filter((l) => monthValue(l) !== null).sort((a, b) => (monthValue(b) as number) - (monthValue(a) as number));
}

/** The days off of a week, Monday first, 1 = off ('0000011' = Saturday and Sunday off unless the settings say otherwise). */
const offMask = (weekend: unknown): string => { const w = str(weekend); return /^[01]{7}$/.test(w) ? w : "0000011"; };
export const isOff = (serial: number, weekend: unknown): boolean => offMask(weekend).charAt((ymd(serial)[3] + 6) % 7) === "1";
/** The working day `days` working days after start. */
export function workdayIntl(start: number, days: number, weekend: unknown): number {
  let d = Math.floor(start), left = days;
  while (left > 0) { d++; if (!isOff(d, weekend)) left--; }
  return d;
}

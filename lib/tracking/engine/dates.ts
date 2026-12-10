// Dates as whole-day serial numbers (day 0 = 30-12-1899, as the plan files and the papers' sheets count them).
import { str } from "./values";

export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Short day names, Sunday first (as Date.getUTCDay counts). */
export const DWD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EPOCH = Date.UTC(1899, 11, 30);

/** [year, month 0-11, day of month, day of week 0 = Sunday] of a serial day. */
export function ymd(serial: number): [number, number, number, number] {
  const d = new Date(EPOCH + Math.floor(serial) * 86400000);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()];
}
export const serialOf = (y: number, m: number, d: number): number => Math.round((Date.UTC(y, m, d) - EPOCH) / 86400000);
export const pad2 = (n: number): string => (n < 10 ? "0" : "") + n;
/** dd-Mon */
export function fmtDM(s: number): string { const a = ymd(s); return pad2(a[2]) + "-" + MON[a[1]]; }
/** dd-mm-yyyy */
export function fmtDMY(s: number): string { const a = ymd(s); return pad2(a[2]) + "-" + pad2(a[1] + 1) + "-" + a[0]; }
/** The last day of the month of s. */
export function eomonth(s: number): number { const a = ymd(s); return serialOf(a[0], a[1] + 1, 0); }
/** The first day of a month written 'Nov-2026' (or 'November 2026'); null when it is not a month. */
export function monthValue(t: unknown): number | null {
  const m = /^\s*([A-Za-z]+)[\s\-/]+(\d{4})\s*$/.exec(str(t));
  if (!m) return null;
  const mi = MON.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase());
  return mi < 0 ? null : serialOf(+m[2], mi, 1);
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

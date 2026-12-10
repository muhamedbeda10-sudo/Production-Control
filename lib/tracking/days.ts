// The report day and shift as the app names them (an ISO date in the address, a serial for the engine), and a report
// cell as it shows (the engine's report tabs write links as =HYPERLINK("#gid=…&range=…","21 units + 54 pcs")).
import type { Cell } from "./engine";

// the shown part is a quoted text or a bare number (=HYPERLINK("#gid=…",2000), the plan tabs' done cells)
const LINK_RE = /^=HYPERLINK\("#gid=\d+&range=[A-Z]+\d+(?::[A-Z]+\d+)?",\s*(?:"((?:[^"]|"")*)"|(-?[\d.]+))\)$/;

/** A number as the sheet shows it: whole numbers with thousands, fractions as a percentage. */
export function numText(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return Math.abs(n) >= 1e6 ? String(n) : n.toLocaleString("en-US"); // a code (SEC item) has no thousands
  if (Math.abs(n) <= 1.5) return `${Math.round(n * 100)}%`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** What a report cell shows: a link its text (or bare number), a number as the sheet shows it, a tick for true. */
export function shownText(v: Cell | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") return numText(v);
  if (typeof v === "boolean") return v ? "✔" : "";
  const m = LINK_RE.exec(v);
  if (!m) return v;
  return m[2] !== undefined ? numText(+m[2]) : m[1].replace(/""/g, '"');
}

// ---------- the report day: an ISO date in the address, a serial for the engine ----------

const EPOCH = Date.UTC(1899, 11, 30);
export const serialOf = (iso: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(t) ? null : Math.round((t - EPOCH) / 86_400_000);
};
export const isoOf = (serial: number): string => new Date(EPOCH + serial * 86_400_000).toISOString().slice(0, 10);
/** 'Tue 08-12-2026', the way the sheet names a day. */
export function dayLabel(serial: number): string {
  const d = new Date(EPOCH + serial * 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 'Tue 08-Dec-2026': how the sheet's pickers (and its report file) name a day (Code.gs dayText_). */
export function dayText(serial: number): string {
  const d = new Date(EPOCH + serial * 86_400_000);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/** The shifts as the address names them, and as the engine reads them (Code.gs SHIFTS_). */
export const SHIFTS = [
  { id: "full", label: "Day + Night", engine: "Shift: Day + Night" },
  { id: "day", label: "Day", engine: "Shift: Day" },
  { id: "night", label: "Night", engine: "Shift: Night" },
] as const;
export const shiftOf = (s: string | undefined | null): (typeof SHIFTS)[number] => SHIFTS.find((x) => x.id === s) ?? SHIFTS[0];

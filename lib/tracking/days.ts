// The report day and shift as the app names them (an ISO date in the address, a serial for the engine), and a report
// cell as it shows (the engine's report tabs write links as =HYPERLINK("#gid=…&range=…","21 units + 54 pcs")).
import type { Cell } from "./engine";
import { MONTH_SHORT, WEEKDAY_SHORT, serialToUtcMs } from "@/lib/domain/dates";
import { formatFigure, formatPercent } from "@/lib/domain/format";

// the shown part is a quoted text or a bare number (=HYPERLINK("#gid=…",2000), the plan tabs' done cells)
const LINK_RE = /^=HYPERLINK\("#gid=\d+&range=[A-Z]+\d+(?::[A-Z]+\d+)?",\s*(?:"((?:[^"]|"")*)"|(-?[\d.]+))\)$/;

/** A number as the sheet shows it: whole numbers with thousands, fractions as a percentage. */
export function numText(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return Math.abs(n) >= 1e6 ? String(n) : formatFigure(n); // a code (SEC item) has no thousands
  if (Math.abs(n) <= 1.5) return formatPercent(n);
  return formatFigure(n, 1);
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

// ---------- the report day: an ISO date in the address (serialOf / isoOf in lib/domain/dates.ts), a serial for the engine ----------

/** 'Tue 08-12-2026', the way the sheet names a day. */
export function dayLabel(serial: number): string {
  const d = new Date(serialToUtcMs(serial));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

/** 'Tue 08-Dec-2026': how the sheet's pickers (and its report file) name a day (Code.gs dayText_). */
export function dayText(serial: number): string {
  const d = new Date(serialToUtcMs(serial));
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}-${MONTH_SHORT[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/** The shifts as the address names them, and as the engine reads them (Code.gs SHIFTS_). */
export const SHIFTS = [
  { id: "full", label: "Day + Night", engine: "Shift: Day + Night" },
  { id: "day", label: "Day", engine: "Shift: Day" },
  { id: "night", label: "Night", engine: "Shift: Night" },
] as const;
export const shiftOf = (s: string | undefined | null): (typeof SHIFTS)[number] => SHIFTS.find((x) => x.id === s) ?? SHIFTS[0];

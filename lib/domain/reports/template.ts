// The words of a report (ADR 0107, #802): a value in the app's one format of its kind, and a text with slots a row and
// the report's filters fill. "{made}" is a row's field in its column's format, "{made|int}" in a format named, "{$day}"
// a filter's value; "[[ · supplied {supplied} pcs]]" is dropped whole when a slot inside it is empty. Pure: the screen,
// the Excel file and the API read the same words.

import { formatDate, formatFigure, formatNumber, formatPercent } from "@/lib/domain/format";
import { LINE_LABEL, isProductLine } from "@/lib/domain/lines";
import type { Format } from "./spec";

export type Row = Record<string, unknown>;
/** The report's filters as the words read them: $day, $from, $to, $shift, $shiftLabel, $month, $trackerMonth, $today, $line. */
export type Ctx = Readonly<Record<string, string>>;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));

/** A value as a report writes it; an empty one reads `empty`. */
export function formatValue(v: unknown, f: Format | undefined, empty = "—"): string {
  if (isEmpty(v)) return empty;
  switch (f) {
    case "int": return isNum(v) ? formatNumber(v, 0) : String(v);
    case "num": return isNum(v) ? formatFigure(Math.round(v * 100) / 100) : String(v);
    case "pct": return isNum(v) ? formatPercent(v, empty) : String(v);
    case "day": return typeof v === "string" ? formatDate(v) : String(v);
    case "hours": return isNum(v) ? `${formatFigure(Math.round(v * 10) / 10)} h` : String(v);
    case "sign": return isNum(v) ? (v > 0 ? `+${formatFigure(v)}` : v < 0 ? `−${formatFigure(-v)}` : "0") : String(v);
    case "line": return typeof v === "string" && isProductLine(v) ? LINE_LABEL[v] : String(v);
    // a code that is a number (SEC item, SN) reads as written, no thousands mark
    case "text": return String(v);
    default: return isNum(v) ? formatFigure(v) : String(v);
  }
}

const SLOT = /\{(\$?[A-Za-z][A-Za-z0-9]*)(?:\|([a-z]+))?\}/g;
const OPTIONAL = /\[\[([\s\S]*?)\]\]/g;

/** The fields and filters a text reads (the checker's look-up). */
export function slotsOf(t: string): { name: string; format: string | null }[] {
  return [...t.matchAll(SLOT)].map((m) => ({ name: m[1], format: m[2] ?? null }));
}

/** A text with its slots filled: a field in `formats`' format of it (else as it is), a filter by its value. */
export function fill(t: string, row: Row, ctx: Ctx, formats: Readonly<Record<string, Format>> = {}): string {
  const one = (s: string, keepEmpty: boolean): string | null => {
    let empty = false;
    const out = s.replace(SLOT, (_, name: string, f?: string) => {
      const v = name.startsWith("$") ? ctx[name.slice(1)] : row[name];
      if (isEmpty(v)) { empty = true; return keepEmpty ? "—" : ""; }
      return formatValue(v, (f as Format | undefined) ?? formats[name]);
    });
    return empty && !keepEmpty ? null : out;
  };
  // one pass: a filled value is never read again for slots (a typed "{mo}" stays as typed)
  let out = "", last = 0;
  for (const m of t.matchAll(OPTIONAL)) {
    out += one(t.slice(last, m.index), true) + (one(m[1], false) ?? "");
    last = m.index + m[0].length;
  }
  return out + one(t.slice(last), true);
}

/** A link parameter's value: the slots' raw values (no format), empty when one is empty. */
export function fillRaw(t: string, row: Row, ctx: Ctx): string {
  let empty = false;
  const out = t.replace(SLOT, (_, name: string) => {
    const v = name.startsWith("$") ? ctx[name.slice(1)] : row[name];
    if (isEmpty(v)) { empty = true; return ""; }
    return String(v);
  });
  return empty ? "" : out;
}

/** Whether a condition word holds: "{field}" not empty and not 0, or "!{field}" empty or 0. */
export function holds(when: string | undefined, row: Row, ctx: Ctx): boolean {
  if (!when) return true;
  const not = when.startsWith("!");
  const v = fillRaw(not ? when.slice(1) : when, row, ctx);
  const on = v !== "" && v !== "0" && v !== "false" && v !== "no";
  return not ? !on : on;
}

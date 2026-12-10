// The planning sheet's input tabs → the engine's inputs, exactly as the sheet's own Code.gs readInputs_ builds them
// (checked 09-12: every Log, Calc, Weekly and MO Follow-up row equal, value and type, and the Daily Report equal cell
// by cell). Pure: the tabs come in as the Sheets API's unformatted values (dates as serial numbers) and formatted
// text. The app no longer reads the planning sheet (H5 S1): `inputsFromSheet` is for the tests only, but the MTR sheet
// reader (mtrSync.ts: cellOf, colLetters) and the Excel writer (xlsxSheet.ts: colLetters) use this file's cell rules.
import type { Cell, Grid, TrackInputs } from "./engine";

/** The key column of each plan tab (engine PLAN[*].key): a plan is read up to it. */
const PLAN_KEY = { TX: 55, MB: 51, LV: 21 } as const;

/** One input range: the engine's name for it, the tab, its first row (1-based) and its width from column A. */
export interface InputRange { key: string; tab: string; row: number; cols: number }
export const INPUT_RANGES: readonly InputRange[] = [
  { key: "lists", tab: "Lists", row: 1, cols: 44 },
  { key: "TX", tab: "TX Plan", row: 1, cols: PLAN_KEY.TX + 1 },
  { key: "MB", tab: "MB Plan", row: 1, cols: PLAN_KEY.MB + 1 },
  { key: "LV", tab: "LV Plan", row: 1, cols: PLAN_KEY.LV + 1 },
  { key: "calc", tab: "Calc", row: 2, cols: 8 },
  { key: "log", tab: "Log", row: 2, cols: 11 },
  { key: "pmap", tab: "Parts Map", row: 2, cols: 12 },
  { key: "att", tab: "Attendance", row: 2, cols: 10 },
  { key: "zero", tab: "Zero Papers", row: 2, cols: 5 },
  { key: "rem", tab: "Remarks", row: 2, cols: 4 },
  { key: "fgt", tab: "FG Transfer", row: 2, cols: 5 },
  { key: "mof", tab: "MO Follow-up", row: 2, cols: 6 },
  { key: "weekly", tab: "Weekly Plan", row: 2, cols: 8 },
  { key: "mtr", tab: "MTR Delivery", row: 2, cols: 10 },
];
/** The single cells read beside the tabs: the report day, its shift filter, and the MTR import's first cell. */
export const META_CELLS = { rd: "'Daily Report'!N1", shift: "'Daily Report'!I1", mtrA1: "'MTR Delivery'!A1" } as const;

/** Column letters of a 0-based index (0 → A, 27 → AB). */
export function colLetters(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export const a1Of = (r: InputRange) => `'${r.tab}'!A${r.row}:${colLetters(r.cols - 1)}`;

/** The Log tab's columns A:K (Date, Shift, Stage, Machine, MO, BOM, FG Code, Part, Parts #, Qty, Note) in the engine's
 *  order (Date, Shift, Stage, Machine, FG, Part, Qty, Note, Parts #, MO, BOM). */
const LOG_ORDER = [0, 1, 2, 3, 6, 7, 9, 10, 8, 4, 5];

const DATE_TEXT = /^\s*(\w{3},?\s+)?\d{1,2}[-/ ](\d{1,2}|[A-Za-z]{3})([-/ ]\d{2,4})?(\s+\d{1,2}:\d{2}.*)?\s*$/;
const TIME_TEXT = /^\s*\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?\s*$/i;
const PLAIN_NUMBER = /^\s*[-+]?[\d,]*\.?\d+\s*%?\s*$/; // 1,359 · 0.5 · 67% (not 08-12-2026)

/** A cell as the engine reads it: a date-formatted number becomes its whole-day serial (Code.gs toSerial_), every
 *  other value stays as the sheet holds it; a cell past the row's end is ''. */
export function cellOf(raw: unknown, shown: unknown): Cell {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "number" && typeof shown === "string" && (DATE_TEXT.test(shown) || TIME_TEXT.test(shown)) && !PLAIN_NUMBER.test(shown)) {
    return Math.floor(raw);
  }
  return raw as Cell;
}

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const EPOCH = Date.UTC(1899, 11, 30);
/** A day cell as a serial (Code.gs daySerial_): a number, or text like 'Fri 04-Dec-2026' / '04-12-2026'; '' when unreadable. */
export function daySerial(v: unknown): number | "" {
  if (typeof v === "number") return Math.floor(v);
  const m = /(\d{1,2})[-/ ]([A-Za-z]{3}|\d{1,2})[-/ ](\d{4})/.exec(String(v ?? ""));
  if (!m) return "";
  const mo = /\d/.test(m[2]) ? +m[2] - 1 : MON[m[2].toLowerCase()];
  if (mo === undefined) return "";
  return Math.round((Date.UTC(+m[3], mo, +m[1]) - EPOCH) / 86_400_000);
}

/** One tab's rows, each padded to the range's width. */
function gridOf(range: InputRange, raw: unknown[][], shown: unknown[][]): Grid {
  return raw.map((row, i) => Array.from({ length: range.cols }, (_, j) => cellOf(row?.[j], shown[i]?.[j])));
}

/** The engine's inputs from the tabs as read (a tab the sheet does not have = no rows). */
export function inputsFromSheet(
  tabs: Record<string, { raw: unknown[][]; shown: unknown[][] } | undefined>,
  meta: { rd: unknown; shift: unknown; mtrA1: unknown },
): TrackInputs {
  const g = (key: string): Grid => {
    const range = INPUT_RANGES.find((r) => r.key === key)!;
    const t = tabs[key];
    return t ? gridOf(range, t.raw, t.shown) : [];
  };
  // Calc: rows with a blank first cell are left out; column D as a column letter becomes its index (readInputs_)
  const calc = g("calc").filter((r) => r[0] !== "").map((r) => {
    if (typeof r[3] === "string" && r[3] !== "") {
      let n = 0;
      for (const ch of r[3].toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
      r[3] = n - 1;
    }
    return r;
  });
  return {
    rd: daySerial(meta.rd),
    shift: String(meta.shift ?? ""),
    lists: g("lists"),
    plans: { TX: g("TX"), MB: g("MB"), LV: g("LV") },
    calc,
    log: g("log").map((r) => LOG_ORDER.map((j) => r[j])),
    pmap: g("pmap"),
    att: g("att"),
    zero: g("zero"),
    rem: g("rem"),
    fgt: g("fgt"),
    mof: g("mof"),
    weekly: g("weekly"),
    mtr: g("mtr"),
    mtrError: typeof meta.mtrA1 === "string" && meta.mtrA1.startsWith("#"),
  };
}

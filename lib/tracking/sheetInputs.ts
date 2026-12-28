// How a Google Sheet's cells are read as the engine's own: the MTR sheet's reader (mtrSync.ts: cellOf, colLetters) and
// the Excel writer (xlsxSheet.ts: colLetters) use these rules. Pure.
import type { Cell } from "./engine";

/** Column letters of a 0-based index (0 → A, 27 → AB). */
export function colLetters(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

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

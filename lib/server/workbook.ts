import "server-only";
import ExcelJS from "exceljs";
import { UserError } from "@/lib/server/errors";
import { isZip, zipBombCheck } from "@/lib/excel/zipGuard";

// The one door every uploaded workbook goes through on the server (audit SEC-1): the zip is checked
// (lib/excel/zipGuard.ts) before ExcelJS inflates any of it, and a file that would open to far more
// than a plan or a report is refused with a sentence for the person. ExcelJS reads .xlsx / .xlsm only:
// a legacy .xls is refused here with how to save it again (10-12, #240: the app reads and writes Excel
// with ExcelJS alone).

/** An uploaded workbook refused before it was opened; its message is written for the person. */
export class WorkbookRefused extends UserError {}
/** A file that is no .xlsx (a legacy .xls, a CSV, anything else): refused on its own, the other files read on. */
export class NotXlsx extends WorkbookRefused {}

const NOT_XLSX = "The file is not an Excel workbook (.xlsx): open it in Excel, save it as \"Excel Workbook (.xlsx)\" and send it again.";
/** The most cells a sheet may span, from A1 to its last value: far past any plan or paper (a plan is ~2,000 × 60). */
const MAX_CELLS = 2_000_000;
const TOO_WIDE = "A sheet of the file reaches far past its table (a value thousands of rows or columns away): delete the empty rows and columns after the table, save it and send it again.";

type Sheet = { ws: ExcelJS.Worksheet; rows: number; cols: number };

/** An uploaded workbook: its sheet names in tab order; read a sheet with gridOf or textGridOf. */
export interface Book {
  names: string[];
  sheets: Map<string, Sheet>;
  /** Whether its dates count from 1904 (an old Mac file). */
  date1904: boolean;
}

/** Each cell that holds something (not a merged cell's covered part), with its row and column from 1. */
function eachValue(ws: ExcelJS.Worksheet, f: (cell: ExcelJS.Cell, r: number, c: number) => void) {
  ws.eachRow((row, r) => row.eachCell((cell, c) => { if (cell.type !== ExcelJS.ValueType.Merge) f(cell, r, c); }));
}

/** The workbook, read once the zip check passed. Throws WorkbookRefused (NotXlsx for a file that is no zip),
 *  or ExcelJS's own error for a zip that is no workbook. */
export async function readWorkbook(bytes: ArrayBuffer | Uint8Array): Promise<Book> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isZip(u8)) throw new NotXlsx(NOT_XLSX);
  const refused = await zipBombCheck(u8);
  if (refused) throw new WorkbookRefused(refused);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength) as unknown as ExcelJS.Buffer);
  // a sheet's grid runs to its last value (a styled empty cell far away does not count), and no further than MAX_CELLS
  const sheets = new Map<string, Sheet>();
  for (const ws of wb.worksheets) { // in tab order
    let rows = 0, cols = 0;
    eachValue(ws, (_, r, c) => { rows = Math.max(rows, r); cols = Math.max(cols, c); });
    if (rows * cols > MAX_CELLS) throw new WorkbookRefused(TOO_WIDE);
    sheets.set(ws.name, { ws, rows, cols });
  }
  return { names: [...sheets.keys()], sheets, date1904: Boolean(wb.properties?.date1904) };
}

/** Excel's day number of a date ExcelJS read (it gives a date cell as a UTC date). */
const serialOf = (d: Date, date1904: boolean) => d.getTime() / 86_400_000 + (date1904 ? 24_107 : 25_569);

/** A cell's value as the importers read it: a number, a text, a yes/no, a date (or its day number), or null.
 *  A formula gives its last result, rich text its text, an error nothing. */
function plain(v: ExcelJS.CellValue, dates: boolean, date1904: boolean): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return dates ? v : serialOf(v, date1904);
  if (typeof v !== "object") return v;
  if ("result" in v || "formula" in v || "sharedFormula" in v) return plain((v as ExcelJS.CellFormulaValue).result ?? null, dates, date1904);
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("hyperlink" in v) return plain(v.text as ExcelJS.CellValue, dates, date1904);
  return null; // an error (#N/A, #REF!…)
}

/** A sheet's cells from A1 to its last value, blank rows as rows of nulls, every row as wide as the widest: a row
 *  number is the sheet's. */
function cellsOf<T>(book: Book, name: string, blank: T, value: (cell: ExcelJS.Cell) => T): T[][] {
  const s = book.sheets.get(name);
  if (!s) return [];
  const grid = Array.from({ length: s.rows }, () => new Array<T>(s.cols).fill(blank));
  eachValue(s.ws, (cell, r, c) => { grid[r - 1][c - 1] = value(cell); });
  return grid;
}

/** The sheet as the importers read it (see cellsOf): date cells as their day numbers, or as dates with `dates`. */
export const gridOf = (book: Book, name: string, dates = false): unknown[][] =>
  cellsOf<unknown>(book, name, null, (cell) => plain(cell.value, dates, book.date1904));

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A date cell as a person reads it: its day, its time when it has one, the time alone for a time of day. */
function dateText(d: Date, date1904: boolean): string {
  const h = d.getUTCHours(), m = d.getUTCMinutes(), sec = d.getUTCSeconds();
  const time = `${pad2(h)}:${pad2(m)}${sec ? `:${pad2(sec)}` : ""}`;
  if (serialOf(d, date1904) < 1) return time;
  const day = d.toISOString().slice(0, 10);
  return h || m || sec ? `${day} ${time}` : day;
}

/** A cell as text, close to what Excel shows: a date as yyyy-mm-dd (and its time), a percentage with its %, a
 *  code kept to its leading zeros; any other number as it is. */
function shownText(cell: ExcelJS.Cell, date1904: boolean): string {
  const v = plain(cell.value, true, date1904);
  if (v === null) return "";
  if (v instanceof Date) return dateText(v, date1904);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v !== "number") return String(v);
  const fmt = cell.numFmt ?? "";
  if (/%/.test(fmt)) return `${(v * 100).toFixed(/\.(0+)/.exec(fmt)?.[1].length ?? 0)}%`;
  if (/^0+$/.test(fmt) && Number.isInteger(v)) return String(v).padStart(fmt.length, "0");
  return String(v);
}

/** The sheet as text (see cellsOf), each cell as shownText reads it; for the AI to read. */
export const textGridOf = (book: Book, name: string): string[][] => cellsOf(book, name, "", (cell) => shownText(cell, book.date1904));

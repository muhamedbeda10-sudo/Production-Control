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

const NOT_XLSX = "The file is not an Excel workbook (.xlsx): open it in Excel, save it as \"Excel Workbook (.xlsx)\" and send it again.";

/** An uploaded workbook: its sheet names in tab order; read a sheet with gridOf. */
export interface Book {
  names: string[];
  sheets: Map<string, ExcelJS.Worksheet>;
  /** Whether its dates count from 1904 (an old Mac file). */
  date1904: boolean;
}

/** The workbook, read once the zip check passed. Throws WorkbookRefused, or ExcelJS's own error for a
 *  file that is no workbook. */
export async function readWorkbook(bytes: ArrayBuffer | Uint8Array): Promise<Book> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isZip(u8)) throw new WorkbookRefused(NOT_XLSX);
  const refused = await zipBombCheck(u8);
  if (refused) throw new WorkbookRefused(refused);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength) as unknown as ExcelJS.Buffer);
  const sheets = wb.worksheets; // in tab order
  return {
    names: sheets.map((s) => s.name),
    sheets: new Map(sheets.map((s) => [s.name, s])),
    date1904: Boolean(wb.properties?.date1904),
  };
}

/** Excel's day number of a date ExcelJS read (it gives a date cell as a UTC date). */
const serialOf = (d: Date, date1904: boolean) => d.getTime() / 86_400_000 + (date1904 ? 24_107 : 25_569);

/** A cell's value as the importers read it: a number, a text, a yes/no, a date (or its day number), or null.
 *  A formula gives its last result, rich text its text, an error or a merged cell's covered part nothing. */
function plain(v: ExcelJS.CellValue, dates: boolean, date1904: boolean): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return dates ? v : serialOf(v, date1904);
  if (typeof v !== "object") return v;
  if ("result" in v || "formula" in v || "sharedFormula" in v) return plain((v as ExcelJS.CellFormulaValue).result ?? null, dates, date1904);
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("hyperlink" in v) return plain(v.text as ExcelJS.CellValue, dates, date1904);
  return null; // an error (#N/A, #REF!…)
}

/** A sheet's cells from A1, every row to its last (blank ones as rows of nulls), every row as wide as the
 *  widest: a row number is the sheet's. Date cells as their day numbers (what the parsers read), or as
 *  dates with `dates`. */
export function gridOf(book: Book, name: string, dates = false): unknown[][] {
  const ws = book.sheets.get(name);
  if (!ws) return [];
  const rows = ws.rowCount, cols = ws.columnCount;
  const grid: unknown[][] = [];
  for (let r = 1; r <= rows; r++) {
    const row = ws.findRow(r);
    const out: unknown[] = new Array(cols).fill(null);
    if (row) {
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        if (c > cols || cell.type === ExcelJS.ValueType.Merge) return;
        out[c - 1] = plain(cell.value, dates, book.date1904);
      });
    }
    grid.push(out);
  }
  return grid;
}

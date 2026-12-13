import "server-only";
import { UserError } from "@/lib/server/errors";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { monthOfName, readTxPlanSheet } from "@/lib/tracking/planUpload";
import { readBoxPlanSheet } from "@/lib/tracking/boxPlanUpload";
import type { PlanFile } from "@/lib/server/tracking";
import type { MonthlyPlan } from "@/lib/schemas/planUpload";

// A monthly plan file (TX, LV, MB) read into plan rows by its layout (ADR 0077: no AI reads it) — one reader for the
// Plan Tracker's Plan orders (app/tracker/planUploadActions.ts) and the API's propose_plan_file card (#603).

/** The plan file's sheet: the sheet of the file name's month, else the one sheet named after a month (MM-YYYY), else
 *  the only sheet — read from A1, so row 3 is the sheet's row 3. */
async function sheetOf(buffer: ArrayBuffer, name: string): Promise<{ sheet: string; grid: unknown[][] }> {
  let book: Book;
  try {
    book = await readWorkbook(buffer);
  } catch (e) {
    throw new UserError(e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is an Excel file.");
  }
  const named = book.names.filter((n) => monthOfName(n)), want = monthOfName(name);
  if (!book.names.length) throw new UserError("The file has no sheet.");
  const sheet = named.find((n) => monthOfName(n) === want) ?? (named.length === 1 ? named[0] : book.names.length === 1 ? book.names[0] : null);
  if (!sheet) throw new UserError(`The file has ${named.length > 1 ? "several month sheets" : "several sheets"} (${book.names.join(", ")}): name the file after its month (MM-YYYY) or keep one sheet.`);
  return { sheet, grid: gridOf(book, sheet) };
}

/** The file read into plan rows by the reader's own columns, or the issues it is refused for. A file that is no
 *  workbook throws its sentence (UserError). */
export async function readMonthlyPlanFile(kind: MonthlyPlan, buffer: ArrayBuffer, name: string): Promise<{ file: PlanFile } | { issues: string[] }> {
  const { grid, sheet } = await sheetOf(buffer, name);
  const file = kind === "TX" ? readTxPlanSheet(grid, sheet, name) : readBoxPlanSheet(kind, grid, sheet, name);
  return file.issues.length ? { issues: file.issues } : { file };
}

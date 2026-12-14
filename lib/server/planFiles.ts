import "server-only";
import { UserError } from "@/lib/server/errors";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { monthOfName, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TypedOrder } from "@/lib/tracking/planUpload";
import { boxOrderOf, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile, type TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";
import { trackingInputs, type PlanFile } from "@/lib/server/tracking";

// A line's plan orders coming in by their layout (ADR 0077: no AI reads them), for the API's cards (#603, #625): a
// monthly plan file (TX, LV, MB) and one order typed (added, its quantity, cancelled = 0, its model corrected).

/** A monthly plan: the transformers' (TX), the LV panels' (Sub-Station file) or the meter boxes'. */
export const MONTHLY_PLANS = ["TX", "LV", "MB"] as const;
export type MonthlyPlan = (typeof MONTHLY_PLANS)[number];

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

/** One order typed: the transformers' fields, or the panels' / meter boxes'. */
export type AnyTypedOrder = { plan: "TX"; order: TypedOrder } | { plan: Exclude<MonthlyPlan, "TX">; order: TypedBoxOrder };

/** The typed order as a plan file of one line, or the issues it is refused for. An order of the list (its MO, in the
 *  month typed, else its first) keeps everything but its quantity (and a TX one's remark) and its model (a
 *  correction, #400); typed for a later month, its one row moves there (#739); a new one needs its month and model. */
export async function typedOrderPlanFile(t: AnyTypedOrder): Promise<{ file: PlanFile } | { issues: string[] }> {
  const inp = await trackingInputs();
  if (!inp) throw new UserError("The plan list is not loaded yet — try again in a minute.", "error");
  const { mo } = t.order, month = t.order.month || undefined;
  const file = t.plan === "TX"
    ? typedOrderFile(t.order, mo ? orderOf(inp.plans.TX, mo, month) ?? orderOf(inp.plans.TX, mo) : null, planMonthsOf(inp.plans.TX))
    : typedBoxOrderFile(t.plan, t.order, mo ? boxOrderOf(t.plan, inp.plans[t.plan], mo, month) ?? boxOrderOf(t.plan, inp.plans[t.plan], mo) : null, boxPlanMonthsOf(t.plan, inp.plans[t.plan]));
  return file.issues.length ? { issues: file.issues } : { file };
}

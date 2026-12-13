import "server-only";
import { revalidatePath } from "next/cache";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { importWeeklyPlan, type ImportBy, type ImportResult } from "@/lib/server/import";
import { parseISODate } from "@/lib/domain/dates";
import type { PlanImportParams } from "@/lib/domain/planImport";

// The weekly plan import's server side (on the Orders Registry's Weekly view): the workbook's sheets for the person
// to pick one, and the import itself — the weekly importer, a dry run first, the screens' refresh once it is for
// real. The monthly plans come in on the Plan Tracker (app/tracker/planUploadActions.ts).

/** The workbook's sheet names. Null when the file is a zip but no workbook; one that is no .xlsx, or opens to far
 *  more than a plan, throws WorkbookRefused. */
export async function readPlanWorkbook(buffer: ArrayBuffer): Promise<{ sheetNames: string[] } | null> {
  try {
    const book = await readWorkbook(buffer);
    return book.names.length === 0 ? null : { sheetNames: book.names };
  } catch (e) {
    if (e instanceof WorkbookRefused) throw e;
    return null;
  }
}

export type PlanImportOutcome = { kind: "weekly"; result: ImportResult };

const SCREENS = ["/orders", "/tracker", "/trace", "/capacity", "/dashboard", "/"];

/** Run the weekly import — a dry run when `preview` — through the app's own importer. A real one (who, and the file's
 *  name, in `o.by`) also writes the engine's rows of that week (ADR 0029) and refreshes the screens. */
export async function runPlanImport(buffer: ArrayBuffer, p: PlanImportParams, o: { preview: boolean; by?: ImportBy }): Promise<PlanImportOutcome> {
  const start = parseISODate(p.startDate);
  if (!start) return { kind: "weekly", result: { ok: false, error: "The plan's first day is not a real date." } };
  const result = await importWeeklyPlan(buffer, p.planNo, start, p.sheet, o.preview, o.by);
  if (result.ok && !o.preview) {
    for (const s of SCREENS) revalidatePath(s);
  }
  return { kind: "weekly", result };
}

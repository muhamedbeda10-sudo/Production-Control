import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { importWeeklyPlan, type ImportBy, type ImportResult } from "@/lib/server/import";
import { parseWeeklyPlan } from "@/lib/domain/importPlan";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import type { PlanImportContext, PlanImportParams, SheetDigestIn } from "@/lib/domain/planImport";

// The plan import's server side (on the Orders Registry's Weekly view): the workbook read for the AI
// (its sheets from A1 and what the weekly parser makes of each), what the AI is
// told of the plans already in, and the import itself — the weekly importer, a
// dry run first, the screens' refresh once it is for real. The monthly plans
// come in on the Plan Tracker (app/tracker/planUploadActions.ts).

const countSafe = (f: () => number) => {
  try {
    return f();
  } catch {
    return 0;
  }
};

/** The workbook as the AI reads it: each sheet's cells (dates as dates) and what the weekly parser finds in it.
 *  Null when the file is a zip but no workbook; one that is no .xlsx, or opens to far more than a plan, throws
 *  WorkbookRefused. */
export async function readPlanWorkbook(buffer: ArrayBuffer): Promise<{ sheetNames: string[]; sheets: SheetDigestIn[] } | null> {
  let book: Book;
  try {
    book = await readWorkbook(buffer);
  } catch (e) {
    if (e instanceof WorkbookRefused) throw e;
    return null;
  }
  if (book.names.length === 0) return null;
  const sheets = book.names.map((name) => {
    const grid = gridOf(book, name);
    return {
      name,
      grid: gridOf(book, name, true),
      signals: { weeklyRows: countSafe(() => parseWeeklyPlan(grid).orders.length) },
    };
  });
  return { sheetNames: book.names, sheets };
}

/** What the AI is told of the plans already in: the weekly plans, newest first. */
export async function planImportContext(now = new Date()): Promise<PlanImportContext> {
  const plans = await prisma.plan.findMany({ orderBy: { planNo: "desc" }, take: 8, select: { planNo: true, startDate: true } });
  return {
    todayISO: factoryDayISO(now),
    weeklyPlans: plans.map((p) => ({ planNo: p.planNo, startISO: toISODate(p.startDate) })),
  };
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

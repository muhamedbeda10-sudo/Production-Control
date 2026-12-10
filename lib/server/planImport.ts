import "server-only";
import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { importWeeklyPlan, type ImportResult } from "@/lib/server/import";
import { parseWeeklyPlan } from "@/lib/domain/importPlan";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import type { PlanImportContext, PlanImportParams, SheetDigestIn } from "@/lib/domain/planImport";

// The plan import's server side (on the Orders Registry's Weekly view): the workbook read for the AI
// (its sheets from A1 and what the weekly parser makes of each), what the AI is
// told of the plans already in, and the import itself — the weekly importer, a
// dry run first, the screens' refresh once it is for real. The monthly plans
// come in on the Plan Tracker (app/tracker/planUploadActions.ts).

/** A sheet's cells from A1 — the importers' own reading, so a row number is the sheet's. */
export function gridOf(ws: XLSX.WorkSheet): unknown[][] {
  const opts: XLSX.Sheet2JSONOpts = { header: 1, raw: true, defval: null, blankrows: true };
  if (ws["!ref"]) {
    const range = XLSX.utils.decode_range(ws["!ref"]);
    range.s.r = 0;
    range.s.c = 0;
    opts.range = XLSX.utils.encode_range(range);
  }
  return XLSX.utils.sheet_to_json<unknown[]>(ws, opts);
}

const countSafe = (f: () => number) => {
  try {
    return f();
  } catch {
    return 0;
  }
};

/** The workbook as the AI reads it: each sheet's cells (dates as dates) and what the parsers find in it.
 *  Null when the file is not a workbook. */
export function readPlanWorkbook(buffer: ArrayBuffer): { sheetNames: string[]; sheets: SheetDigestIn[] } | null {
  let raw: XLSX.WorkBook, dated: XLSX.WorkBook;
  try {
    raw = XLSX.read(new Uint8Array(buffer), { cellDates: false });
    dated = XLSX.read(new Uint8Array(buffer), { cellDates: true });
  } catch {
    return null;
  }
  if (raw.SheetNames.length === 0) return null;
  const sheets = raw.SheetNames.map((name) => {
    const grid = gridOf(raw.Sheets[name]);
    return {
      name,
      grid: gridOf(dated.Sheets[name]),
      signals: { weeklyRows: countSafe(() => parseWeeklyPlan(grid).orders.length) },
    };
  });
  return { sheetNames: raw.SheetNames, sheets };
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

const SCREENS = ["/orders", "/tracker", "/trace", "/"];

/** Run the weekly import — a dry run when `preview` — through the app's own importer. A real one refreshes the screens. */
export async function runPlanImport(buffer: ArrayBuffer, p: PlanImportParams, o: { preview: boolean }): Promise<PlanImportOutcome> {
  const start = parseISODate(p.startDate);
  if (!start) return { kind: "weekly", result: { ok: false, error: "The plan's first day is not a real date." } };
  const result = await importWeeklyPlan(buffer, p.planNo, start, p.sheet, o.preview);
  if (result.ok && !o.preview) {
    for (const s of SCREENS) revalidatePath(s);
  }
  return { kind: "weekly", result };
}

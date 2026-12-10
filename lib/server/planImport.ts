import "server-only";
import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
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

type DateCode = { y: number; m: number; d: number; H: number; M: number; S: number };
const SSF = XLSX.SSF as { is_date(fmt: string): boolean; parse_date_code(v: number, o?: { date1904?: boolean }): DateCode | null };

/** The sheet with its date cells as dates (what `cellDates: true` reads), taken from the one read with the
 *  number formats kept: the file is opened once, not twice (audit SEC-1). */
function datedSheet(ws: XLSX.WorkSheet, date1904: boolean): XLSX.WorkSheet {
  const out: XLSX.WorkSheet = { ...ws };
  for (const [at, cell] of Object.entries(ws)) {
    if (at.startsWith("!")) continue;
    const c = cell as XLSX.CellObject;
    if (c.t !== "n" || typeof c.v !== "number" || typeof c.z !== "string" || !SSF.is_date(c.z)) continue;
    const d = SSF.parse_date_code(c.v, { date1904 });
    if (d) out[at] = { ...c, t: "d", v: new Date(Date.UTC(d.y, d.m - 1, d.d, d.H, d.M, Math.round(d.S))) };
  }
  return out;
}

/** The workbook as the AI reads it: each sheet's cells (dates as dates) and what the weekly parser finds in it.
 *  Null when the file is not a workbook; a file that opens to far more than a plan throws WorkbookRefused. */
export async function readPlanWorkbook(buffer: ArrayBuffer): Promise<{ sheetNames: string[]; sheets: SheetDigestIn[] } | null> {
  let raw: XLSX.WorkBook;
  try {
    raw = await readWorkbook(buffer, { cellDates: false, cellNF: true });
  } catch (e) {
    if (e instanceof WorkbookRefused) throw e;
    return null;
  }
  if (raw.SheetNames.length === 0) return null;
  const date1904 = Boolean(raw.Workbook?.WBProps?.date1904);
  const sheets = raw.SheetNames.map((name) => {
    const grid = gridOf(raw.Sheets[name]);
    return {
      name,
      grid: gridOf(datedSheet(raw.Sheets[name], date1904)),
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

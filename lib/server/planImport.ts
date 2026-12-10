import "server-only";
import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { importMonthlyPlan, type MonthlyImportResult } from "@/lib/server/importMonthly";
import { importWeeklyPlan, type ImportResult } from "@/lib/server/import";
import { parseMonthlyPlan } from "@/lib/domain/importMonthly";
import { parseWeeklyPlan } from "@/lib/domain/importPlan";
import { factoryDayISO, monthLabelFromInput, monthLabelSortKey, parseISODate, toISODate } from "@/lib/domain/dates";
import { planKindLine, type PlanImportContext, type PlanImportParams, type SheetDigestIn } from "@/lib/domain/planImport";
import type { ProductLine } from "@/lib/domain/lines";

// The plan import's server side (on the Orders Registry): the workbook read for the AI (its
// sheets from A1 and what the app's own parsers make of each), what the AI is
// told of the plans already in, and the import itself — the monthly or the
// weekly importer as it always was, a dry run first, the event and the
// screens' refresh once it is for real.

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

/** The workbook as the AI reads it: each sheet's cells (dates as dates) and what the parsers find in it.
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
      signals: {
        monthlyTrRows: countSafe(() => parseMonthlyPlan(grid, "TR").rows.length),
        monthlyLvRows: countSafe(() => parseMonthlyPlan(grid, "LV").rows.length),
        weeklyRows: countSafe(() => parseWeeklyPlan(grid).orders.length),
      },
    };
  });
  return { sheetNames: raw.SheetNames, sheets };
}

/** What the AI is told of the plans already in: the weekly plans and each line's months, newest first. */
export async function planImportContext(now = new Date()): Promise<PlanImportContext> {
  const [plans, months] = await Promise.all([
    prisma.plan.findMany({ orderBy: { planNo: "desc" }, take: 8, select: { planNo: true, startDate: true } }),
    prisma.masterOrder.groupBy({ by: ["line", "sheetMonth"] }),
  ]);
  const byLine: Record<ProductLine, string[]> = { TR: [], LV: [] };
  for (const m of months) {
    const line = m.line === "LV" ? "LV" : "TR";
    if (m.sheetMonth && monthLabelSortKey(m.sheetMonth) > 0) byLine[line].push(m.sheetMonth);
  }
  for (const l of ["TR", "LV"] as const) byLine[l].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a));
  return {
    todayISO: factoryDayISO(now),
    weeklyPlans: plans.map((p) => ({ planNo: p.planNo, startISO: toISODate(p.startDate) })),
    months: byLine,
  };
}

export type PlanImportOutcome =
  | { kind: "monthly"; result: MonthlyImportResult }
  | { kind: "weekly"; result: ImportResult };

const SCREENS = ["/orders", "/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/trace", "/"];

/** Run the import the parameters say — a dry run when `preview` — through the app's own importers. A real one
 *  raises the usual events and refreshes the screens. `keepMissing` (monthly only): leave the month's orders the
 *  sheet does not list as they are — the default; false takes them out. */
export async function runPlanImport(buffer: ArrayBuffer, p: PlanImportParams, o: { preview: boolean; keepMissing?: boolean }): Promise<PlanImportOutcome> {
  if (p.kind === "weekly_tr") {
    const start = parseISODate(p.startDate);
    if (!start) return { kind: "weekly", result: { ok: false, error: "The plan's first day is not a real date." } };
    const result = await importWeeklyPlan(buffer, p.planNo, start, p.sheet, o.preview);
    if (result.ok && !o.preview) {
      for (const s of SCREENS) revalidatePath(s);
    }
    return { kind: "weekly", result };
  }

  const label = monthLabelFromInput(p.month);
  if (!label) return { kind: "monthly", result: { ok: false, error: "The plan's month is not a real month." } };
  const { line, family } = planKindLine(p.kind);
  const result = await importMonthlyPlan(buffer, label, o.preview, line, family, { keepMissing: o.keepMissing !== false, sheet: p.sheet });
  if (result.ok && !o.preview) {
    for (const s of SCREENS) revalidatePath(s);
  }
  return { kind: "monthly", result };
}

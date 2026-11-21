import "server-only";
import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { emitEvent, listed } from "@/lib/server/events";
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
function gridOf(ws: XLSX.WorkSheet): unknown[][] {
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
      await emitEvent({ type: "plan.imported", subject: `Weekly plan ${p.planNo}`, summary: `Imported weekly plan ${p.planNo} (week of ${p.startDate})`, data: { kind: "weekly", planNo: p.planNo, startDate: p.startDate } });
    }
    return { kind: "weekly", result };
  }

  const label = monthLabelFromInput(p.month);
  if (!label) return { kind: "monthly", result: { ok: false, error: "The plan's month is not a real month." } };
  const { line, family } = planKindLine(p.kind);
  const result = await importMonthlyPlan(buffer, label, o.preview, line, family, { keepMissing: o.keepMissing !== false, sheet: p.sheet });
  if (result.ok && !o.preview) {
    for (const s of SCREENS) revalidatePath(s);
    const removed = result.removed?.length ?? 0;
    await emitEvent({
      type: "plan.imported",
      subject: `${label}${line === "LV" ? " (LV)" : ""}`,
      summary: `Imported the ${label} plan${line === "LV" ? ` (LV${family ? `, ${family}` : ""})` : ""} — ${result.added ?? 0} new orders, ${result.updatedMos ?? 0} revised${removed ? `, ${removed} taken out` : ""}`,
      data: { kind: "monthly", month: label, line, added: result.added ?? 0, updated: result.updatedMos ?? 0, removed },
    });
    // the orders taken out with history behind them were closed, not deleted — said as a close
    const closed = (result.removed ?? []).filter((r) => r.action === "closed").map((r) => r.mo);
    if (closed.length > 0) {
      await emitEvent({
        type: "order.closed",
        subject: listed(closed),
        summary: `Closed ${listed(closed, 6)} — not on the ${label} plan any more`,
        data: { mos: closed, reason: "import" },
      });
    }
  }
  return { kind: "monthly", result };
}

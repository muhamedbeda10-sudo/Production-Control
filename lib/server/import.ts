import "server-only";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { parseWeeklyPlan, type ImportWarning } from "@/lib/domain/importPlan";
import { utcMsToSerial } from "@/lib/domain/dates";
import { weeklyPlanRows } from "@/lib/tracking/weeklyRows";
import { reviewWeeklyPlan, saveWeeklyPlan, trackingInputs } from "@/lib/server/tracking";
import type { WeeklyPlanReview } from "@/lib/tracking/weeklyPlanCheck";
import { weeklyPlan } from "@/lib/server/weeklyPlans";

export interface ImportResult {
  ok: boolean;
  error?: string;
  planNo?: number;
  sheetName?: string;
  orderCount?: number;
  scheduleCount?: number;
  warnings?: ImportWarning[];
  /** true = nothing was written, this is a dry-run report. */
  preview?: boolean;
  /** The plan's orders the import replaces (a dry run's count). */
  replacedOrders?: number;
  /** The engine's Weekly Plan rows the import wrote (ADR 0029, ADR 0084). */
  engineRows?: number;
  /** A dry run's check: what changes against the week as stored, the daily targets, the orders turned Delayed / at
   *  risk (brief phase 8). */
  review?: WeeklyPlanReview | null;
}

/** Pick the sheet to import: explicit request > "week-<planNo>" > single sheet. */
function pickSheet(names: string[], planNo: number, requested?: string): string | null {
  if (requested) {
    const hit = names.find((n) => n.trim().toLowerCase() === requested.trim().toLowerCase());
    return hit ?? null;
  }
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const want = `week${planNo}`;
  const byName = names.find((n) => norm(n) === want);
  if (byName) return byName;
  if (names.length === 1) return names[0];
  return null;
}

const NO_INPUTS = "The tracking has no inputs yet: nothing was imported. Import this week again once it has.";

/** Who imports, and the file's name: kept on the engine's rows and the Change history (a real import only). */
export interface ImportBy { id: number | null; name: string | null; fileName: string }

export async function importWeeklyPlan(
  buffer: ArrayBuffer,
  planNo: number,
  startDate: Date,
  sheetName?: string,
  preview = false,
  by: ImportBy = { id: null, name: null, fileName: "" }
): Promise<ImportResult> {
  let wb: Book;
  try {
    wb = await readWorkbook(buffer);
  } catch (e) {
    return { ok: false, error: e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is a valid Excel file." };
  }
  const name = pickSheet(wb.names, planNo, sheetName);
  if (!name) {
    return {
      ok: false,
      error:
        `The workbook has ${wb.names.length} sheets and none is named "week-${planNo}". ` +
        `Type the sheet name to import. Available: ${wb.names.join(", ")}`,
    };
  }
  // from A1, so absolute row 6 is always grid index 5, even when the sheet's leading rows are blank
  const grid = gridOf(wb, name);

  const parsed = parseWeeklyPlan(grid);
  if (parsed.orders.length === 0) {
    return { ok: false, error: "No order rows found (data starts on row 6 and the MO column is required)." };
  }

  // the engine dates a week by its oven days: a sheet with none would void the week's rows and bring in a week that
  // never comes into force (ADR 0029)
  if (parsed.schedules.length === 0) {
    return { ok: false, error: "No oven day has a quantity in this sheet — the week would have no day to start from. Check the day grid (the CF/TC/TN/CB columns)." };
  }

  // a dry run: what the import would put in, and what it would replace (the plan's one store is the engine's weekly
  // rows, ADR 0084: none before the first start's seed, so nothing to write; the real import is refused below)
  const rows = weeklyPlanRows(parsed.lines, planNo, utcMsToSerial(startDate.getTime()));
  if (preview) {
    if (!(await trackingInputs())) return { ok: false, error: NO_INPUTS };
    return {
      ok: true,
      preview: true,
      planNo,
      sheetName: name,
      orderCount: parsed.orders.length,
      scheduleCount: parsed.schedules.length,
      warnings: parsed.warnings,
      replacedOrders: (await weeklyPlan(planNo))?.orders.length ?? 0,
      review: await reviewWeeklyPlan(planNo, rows),
    };
  }

  // Idempotent replace: the week's rows in the engine's weekly plan, the plan's one store (ADR 0084), in one
  // transaction, so a failure part-way leaves the week's plan as it was instead of empty.
  const saved = await saveWeeklyPlan(planNo, rows, by, by.fileName);
  if (!saved) return { ok: false, error: NO_INPUTS };

  return {
    ok: true,
    planNo,
    sheetName: name,
    orderCount: parsed.orders.length,
    scheduleCount: parsed.schedules.length,
    warnings: parsed.warnings,
    engineRows: saved.added,
  };
}

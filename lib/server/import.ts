import "server-only";
import { prisma } from "@/lib/db";
import { audited, changedKeys } from "@/lib/server/audited";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { parseWeeklyPlan, type ImportWarning } from "@/lib/domain/importPlan";
import { toISODate, utcMsToSerial } from "@/lib/domain/dates";
import { weeklyPlanRows } from "@/lib/tracking/weeklyRows";
import { saveWeeklyPlan } from "@/lib/server/tracking";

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
  /** The engine's Weekly Plan rows the import wrote (ADR 0029); null = the app has no tracking inputs yet. */
  engineRows?: number | null;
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

const MS_PER_DAY = 86400000;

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

  // a dry run: what the import would put in, and what it would replace
  if (preview) {
    return {
      ok: true,
      preview: true,
      planNo,
      sheetName: name,
      orderCount: parsed.orders.length,
      scheduleCount: parsed.schedules.length,
      warnings: parsed.warnings,
      replacedOrders: await prisma.planOrder.count({ where: { planNo } }),
    };
  }

  // Idempotent replace: wipe this plan's orders + schedules, keep the header +
  // handover, and replace the engine's rows of this week (ADR 0029: the engine
  // and the planner read the same plan) — all in one transaction, so a failure
  // part-way leaves the week's plan as it was instead of empty.
  const saved = await saveWeeklyPlan(planNo, weeklyPlanRows(parsed.lines, planNo, utcMsToSerial(startDate.getTime())), by, by.fileName, async (tx) => {
    // what it replaces, for the audit log: the plan's start and its counts (the weekly plan is the transformers')
    const [was, wasOrders, wasDays] = await Promise.all([
      tx.plan.findUnique({ where: { planNo }, select: { startDate: true } }),
      tx.planOrder.count({ where: { planNo } }),
      tx.planSchedule.count({ where: { planNo } }),
    ]);
    const before = was ? { startDate: toISODate(was.startDate), orders: wasOrders, ovenDays: wasDays } : null;
    const after = { startDate: toISODate(startDate), orders: parsed.orders.length, ovenDays: parsed.schedules.length };
    // the orders are replaced even when their count is the same
    const changed = changedKeys(before, after);
    await audited(tx, {
      entity: "Plan", id: planNo, action: was ? "update" : "insert", subject: `Week ${planNo}`, line: "TR",
      changed: changed.length ? changed : ["orders"], before, after,
      reason: by.fileName ? `Imported from ${by.fileName}` : "Imported",
    }, by.name ? by : undefined);
    await tx.plan.upsert({
      where: { planNo },
      create: { planNo, startDate },
      update: { startDate },
    });
    await tx.planOrder.deleteMany({ where: { planNo } });
    await tx.planSchedule.deleteMany({ where: { planNo } });
    await tx.planOrder.createMany({
      data: parsed.orders.map((o) => ({
        planNo,
        bom: o.bom,
        soi: o.soi,
        mo: o.mo,
        description: o.description,
        item: o.item,
        requiredQty: o.requiredQty,
        plannerBalance: o.plannerBalance,
        targetQty: o.targetQty,
        remark: o.remark,
      })),
    });
    await tx.planSchedule.createMany({
      data: parsed.schedules.map((s) => ({
        planNo,
        bom: s.bom,
        soi: s.soi,
        mo: s.mo,
        description: s.description,
        item: s.item,
        ovenDate: new Date(startDate.getTime() + s.dayOffset * MS_PER_DAY),
        qty: s.qty,
      })),
    });
  });

  return {
    ok: true,
    planNo,
    sheetName: name,
    orderCount: parsed.orders.length,
    scheduleCount: parsed.schedules.length,
    warnings: parsed.warnings,
    engineRows: saved?.added ?? null,
  };
}

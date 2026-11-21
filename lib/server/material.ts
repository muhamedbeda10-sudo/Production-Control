import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import {
  actualPerUnit, lineOrders, materialPlanIndex, materialPlanMonths, sheetsDifference, sheetsForJob,
  type MaterialLineView, type MaterialPlanIndex,
} from "@/lib/domain/material";
import { MATERIAL_LINE } from "@/lib/domain/lines";

export interface MaterialPageData {
  lines: MaterialLineView[];
}

type Row = {
  id: number; month: string; bom: string; mo: string; units: number; partCode: string; partName: string; batch: string; materialCode: string;
  material: string; thicknessMm: number;
  sheetSize: string; sheetsPerUnit: number; actualPerUnit: number | null; actualPerUnitManual: boolean;
  sheetsUsed: number | null; producedQty: number | null; parentMo: string;
  soi: string; mtr: string; weightKg: number | null; utilization: number | null;
  note: string | null; recordedBy: string | null; updatedAt: Date;
};

/** The tab is the transformers' alone: the panels consume as their BOM says
 *  and keep no material sheet (their old lines were removed with the
 *  migration 20261104170000_drop_lv_material). */
const LINE = MATERIAL_LINE;

/** A line as the tab shows it: the sheet's figures, the two formula
 *  columns, and the order and plan months it belongs to. */
function toView(r: Row, plans: MaterialPlanIndex, isOrder: (mo: string) => boolean): MaterialLineView {
  const link = lineOrders(r, isOrder);
  const plan = materialPlanMonths(r, plans, link.orderMos);
  const forJob = sheetsForJob(r.sheetsPerUnit, r.units);
  return {
    id: r.id, month: r.month, bom: r.bom, mo: r.mo, units: r.units,
    partCode: r.partCode, partName: r.partName, batch: r.batch, materialCode: r.materialCode, material: r.material,
    thicknessMm: r.thicknessMm, sheetSize: r.sheetSize, sheetsPerUnit: r.sheetsPerUnit,
    sheetsUsed: r.sheetsUsed, producedQty: r.producedQty, note: r.note,
    soi: r.soi, mtr: r.mtr, weightKg: r.weightKg, utilization: r.utilization,
    actualWeightKg: r.sheetsUsed !== null && r.weightKg !== null ? Math.round(r.sheetsUsed * r.weightKg * 100) / 100 : null,
    forJob,
    difference: sheetsDifference(forJob, r.sheetsUsed),
    // the sheet's own rate where there is one; the old division only where
    // the line predates the column or was typed in by hand
    actualPerUnit: actualPerUnit(r.actualPerUnit, r.sheetsUsed, r.units),
    updatedISO: r.updatedAt.toISOString().slice(0, 10),
    recordedBy: r.recordedBy,
    planMonths: plan.months,
    planMatch: plan.match,
    orderMos: link.orderMos,
    orderFrom: link.orderFrom,
  };
}

/** The tab: the living sheet (`month` "", the default), one older sheet
 *  filed under its plan month, or everything ("all"). */
export async function getMaterialData(month: string): Promise<MaterialPageData> {
  return loadMaterial(month === "all" ? { line: LINE } : { month, line: LINE });
}

const ORDER_SELECT = { mo: true, soi: true, bom: true, months: true, source: true, planQty: true } as const;
const ROWS_ORDER = [{ month: "desc" as const }, { sortOrder: "asc" as const }, { id: "asc" as const }];

/** What loadMaterial reads its lines with: the lines, and — once their
 *  orders are known — the registry rows. */
interface MaterialSource {
  rows: Row[];
  orders: Promise<{ mo: string; soi: string | null; bom: string; months: string; source: string | null; planQty: number }[]>;
}

/** The tab: the whole line's log and registry, every query at once. */
async function wideSource(where: Prisma.MaterialUsageWhereInput): Promise<MaterialSource> {
  const line = LINE;
  // every order of the line, closed ones too: a month's sheet stays that month's
  const orders = prisma.masterOrder.findMany({ where: { line }, select: ORDER_SELECT });
  orders.catch(() => undefined); // awaited by the caller; a failure before then is the call's own
  const rows = await prisma.materialUsage.findMany({ where, orderBy: ROWS_ORDER });
  return { rows, orders };
}

/** The lines `where` picks, with what the registry says of them. */
async function loadMaterial(where: Prisma.MaterialUsageWhereInput): Promise<MaterialPageData> {
  const source = await wideSource(where);
  const rows = source.rows;
  const orders = await source.orders;
  const plans = materialPlanIndex(orders.map((o) => ({ ...o, months: (o.months || o.source || "").split(",") })));
  const registry = new Set(orders.map((o) => o.mo.trim().toUpperCase()));
  const lines = rows.map((r) => toView(r, plans, (mo) => registry.has(mo)));
  return { lines };
}

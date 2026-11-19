import "server-only";
import { prisma } from "@/lib/db";
import { buildMaterialDashboard, type MaterialDashboard, type MaterialRequest } from "@/lib/domain/materialDashboard";
import type { ProductLine } from "@/lib/domain/lines";

// The material dashboard's query, for the line on screen: every line of its
// material sheet (every month — the domain reads one copy of each MO). The
// sheet is NOT windowed — an MO is nested whenever it was nested. Nothing
// here writes; the page and the assistant read the same.

export interface MaterialDashboardData extends MaterialDashboard {
  /** When the sheet of the line last changed — null when empty. */
  sheetUpdatedISO: string | null;
}

/** `maxRows`: how many detail rows to carry — the page's few hundred by
 *  default, the assistant's Excel sheet all of them. */
export async function getMaterialDashboard(req: MaterialRequest, line: ProductLine, opts: { maxRows?: number } = {}): Promise<MaterialDashboardData> {
  const [material, sheetLatest] = await Promise.all([
    prisma.materialUsage.findMany({
      where: { line },
      select: {
        month: true, mo: true, soi: true, bom: true, partCode: true, partName: true, material: true, thicknessMm: true, sheetSize: true, units: true,
        sheetsPerUnit: true, actualPerUnit: true, sheetsUsed: true, weightKg: true, utilization: true,
      },
    }),
    prisma.materialUsage.aggregate({ where: { line }, _max: { updatedAt: true } }),
  ]);
  return {
    ...buildMaterialDashboard(material, req, opts),
    sheetUpdatedISO: sheetLatest._max.updatedAt ? sheetLatest._max.updatedAt.toISOString() : null,
  };
}

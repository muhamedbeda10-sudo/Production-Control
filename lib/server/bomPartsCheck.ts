import "server-only";
import { checkBomParts, partsGapsOf, type LaserRange, type PartsGap, type PartsIssue } from "@/lib/tracking/bomPartsCheck";
import type { ProductLine } from "@/lib/domain/lines";
import { cellKey } from "@/lib/tracking/cells";
import { engineActiveBoms } from "./bomMap";
import { libraryParts, liveMapsOf } from "./partsMap";
import { laserMachines } from "./plant";

// The BoM parts check's server side (#529): a line's active BoMs (Trace's landing list), its maps' live lines, the TR
// BoMs' cut parts in the Planning library and Plant setup's active lasers, handed to the pure check
// (lib/tracking/bomPartsCheck.ts). Read by the assistant's `check_bom_parts`, the Gaps tab and Data quality's count.

/** The active lasers' thickness ranges (none: every laser is switched off); null when Plant setup has no laser (no range
 *  is checked then). */
async function activeLasers(): Promise<LaserRange[] | null> {
  const ms = await laserMachines({ planCode: true, active: true, thkMinMm: true, thkMaxMm: true });
  return ms.length ? ms.filter((m) => m.active).map((m) => ({ code: m.planCode ?? "", thkMin: m.thkMinMm, thkMax: m.thkMaxMm })) : null;
}

/** Every finding on a line's active BoMs (`bom`: that BoM only), and how many BoMs were checked. Null while the inputs
 *  are not loaded. */
export async function bomPartsCheck(line: ProductLine, bom?: string | null): Promise<{ boms: number; issues: PartsIssue[] } | null> {
  const [active, maps, lasers] = await Promise.all([engineActiveBoms(line), liveMapsOf(line), line === "TR" ? activeLasers() : null]);
  if (!active || !maps) return null;
  const boms = active.boms.filter((b) => !bom?.trim() || cellKey(b.bom) === cellKey(bom));
  const library = line === "TR" && boms.length ? await libraryParts(boms.map((b) => b.bom)) : [];
  return { boms: boms.length, issues: checkBomParts({ line, boms, maps: maps.maps, parts: maps.parts, library, lasers }) };
}

/** A line's findings as the one Gaps tab lists them (Admin › Planning library › Gaps › Parts maps, #714). */
export async function partsGaps(line: ProductLine): Promise<{ boms: number; gaps: PartsGap[] } | null> {
  const r = await bomPartsCheck(line);
  return r && { boms: r.boms, gaps: partsGapsOf(line, r.issues) };
}

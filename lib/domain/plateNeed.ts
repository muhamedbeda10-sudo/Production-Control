// The plate a cutting plan needs (#528, ideas list item 12): sheets by material, thickness and sheet size, summed over
// the plan's days from the planner's own day issue tables (the sheets to issue: whole nested sheets where the day is
// nested, else its area over the sheet at the plan's utilization; `net` = the parts' area in sheets), with their
// weight. Nothing is nested or counted again here. Pure.

/** Steel's density, kg per m² of plate per mm of thickness: carbon steel 7.85 g/cm³ (the planner's own figure, parts.py),
 *  stainless 7.93 g/cm³. */
export const KG_PER_M2_MM = { carbon: 7.85, stainless: 7.93 } as const;

/** One row of a plan day's issue table, as the planner reads it (core/plans.py read_plan). */
export interface IssueRow { machine: string; material?: string | null; thk?: number | string | null; size?: string | null; issue?: number | string | null; net?: number | string | null }

export interface PlateNeedRow {
  material: string;
  thkMm: number;
  /** The sheet as the plan names it ("1220 x 2440"), and its sides in mm (null when unreadable). */
  size: string;
  sheetMm: [number, number] | null;
  /** Whole sheets to issue, and the parts' area in sheets. */
  sheets: number;
  net: number;
  /** The weight of the sheets to issue (null when the size is unreadable). */
  kg: number | null;
  days: string[];
}

export interface PlateNeed { rows: PlateNeedRow[]; sheets: number; kg: number; unweighed: number }

const num = (v: unknown): number => { const n = Number(String(v ?? "").trim()); return Number.isFinite(n) ? n : 0; };

/** A sheet size's sides in mm ("1220 x 2440", "1250x2500 mm"); null when not two numbers. */
export function sheetSides(size: string): [number, number] | null {
  const m = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(size);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Stainless as the plans name it (SS, S.S, stainless, 304 / 316); every other plate weighs as carbon steel. */
const isStainless = (material: string) => /^s\.?s\b|stainless|\b30[14]\b|\b316\b/i.test(material.trim());

/** The weight of `sheets` sheets of this plate, kg. */
export function plateKg(material: string, thkMm: number, sides: [number, number], sheets: number): number {
  const m2 = (sides[0] * sides[1]) / 1e6;
  return sheets * m2 * thkMm * (isStainless(material) ? KG_PER_M2_MM.stainless : KG_PER_M2_MM.carbon);
}

/** A plan's plate by material, thickness and size over its days' issue tables (each day's Total row left out). */
export function plateNeedOf(issue: Readonly<Record<string, readonly IssueRow[]>>): PlateNeed {
  const by = new Map<string, PlateNeedRow>();
  for (const [day, rows] of Object.entries(issue)) {
    for (const r of rows) {
      if (r.machine === "Total") continue;
      const material = String(r.material ?? "").trim(), thkMm = num(r.thk), size = String(r.size ?? "").trim().replace(/\s*x\s*/i, " x ");
      const sheets = num(r.issue), net = num(r.net);
      if (!sheets && !net) continue;
      const k = `${material.toLowerCase()}|${thkMm}|${size}`;
      const row = by.get(k) ?? { material, thkMm, size, sheetMm: sheetSides(size), sheets: 0, net: 0, kg: null, days: [] };
      row.sheets += sheets; row.net += net;
      if (!row.days.includes(day)) row.days.push(day);
      by.set(k, row);
    }
  }
  const rows = [...by.values()].map((r) => ({ ...r, net: Math.round(r.net * 100) / 100, kg: r.sheetMm ? Math.round(plateKg(r.material, r.thkMm, r.sheetMm, r.sheets)) : null }));
  rows.sort((a, b) => a.material.localeCompare(b.material) || a.thkMm - b.thkMm || a.size.localeCompare(b.size));
  return { rows, sheets: rows.reduce((n, r) => n + r.sheets, 0), kg: rows.reduce((n, r) => n + (r.kg ?? 0), 0), unweighed: rows.filter((r) => r.kg === null).length };
}

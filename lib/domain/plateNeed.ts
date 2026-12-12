// The plate a cutting plan needs (#528, ideas list item 12): sheets by material, thickness and sheet size, summed over
// the plan's days from the planner's own day issue tables (the sheets to issue: whole nested sheets where the day is
// nested, else its area over the sheet at the plan's utilization; `net` = the parts' area in sheets), with their
// weight. Nothing is nested or counted again here. Pure.

import { cellNumber } from "./sheetLayout";

/** Plate density, kg per m² per mm of thickness, by the plan's material names (the planner's plan.py names every plate
 *  MS HR, GI, Aluzinc, Aluminium or SS): stainless 7.93, aluminium 2.70, the steels 7.85 (the planner's own figure). */
const KG_PER_M2_MM = { carbon: 7.85, stainless: 7.93, aluminium: 2.7 } as const;
const densityOf = (material: string): number => {
  const m = material.trim().toLowerCase();
  return m === "ss" ? KG_PER_M2_MM.stainless : m === "aluminium" ? KG_PER_M2_MM.aluminium : KG_PER_M2_MM.carbon;
};

/** One row of a plan day's issue table, as the planner reads it (core/plans.py read_plan). */
export interface IssueRow { machine: string; material?: string | null; thk?: number | string | null; size?: string | null; issue?: number | string | null; net?: number | string | null }

export interface PlateNeedRow {
  material: string;
  thkMm: number;
  /** The sheet as "1220 x 2440" (the plan's text when its sides cannot be read). */
  size: string;
  /** Whole sheets to issue, and the parts' area in sheets. */
  sheets: number;
  net: number;
  /** The weight of the sheets to issue (null when the size is unreadable). */
  kg: number | null;
  days: string[];
}

export interface PlateNeed {
  rows: PlateNeedRow[];
  sheets: number;
  kg: number;
  /** Rows whose size could not be read (counted, not weighed). */
  unweighed: number;
  /** Rows with a plate and no sheets figure (the plan file's formulas were not calculated): the need is not complete. */
  unread: number;
}

/** A sheet size's sides in mm ("1220 x 2440", "1250x2500 mm"); null when not two numbers. */
export function sheetSides(size: string): [number, number] | null {
  const m = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(size);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** The weight of `sheets` sheets of this plate, kg. */
export function plateKg(material: string, thkMm: number, sides: [number, number], sheets: number): number {
  return sheets * ((sides[0] * sides[1]) / 1e6) * thkMm * densityOf(material);
}

/** A plan's plate by material, thickness and size over the days' issue tables given (each day's Total row left out). */
export function plateNeedOf(issue: Readonly<Record<string, readonly IssueRow[]>>): PlateNeed {
  const by = new Map<string, PlateNeedRow & { sides: [number, number] | null }>();
  let unread = 0;
  for (const [day, rows] of Object.entries(issue)) {
    for (const r of rows) {
      if (r.machine === "Total") continue;
      const material = String(r.material ?? "").trim(), raw = String(r.size ?? "").trim(), sheets = cellNumber(r.issue), net = cellNumber(r.net) ?? 0;
      if (sheets === null && material && raw) { unread++; continue; }
      if (!sheets && !net) continue;
      const thkMm = cellNumber(r.thk) ?? 0, sides = sheetSides(raw), size = sides ? `${sides[0]} x ${sides[1]}` : raw;
      const k = `${material.toLowerCase()}|${thkMm}|${size}`;
      const row = by.get(k) ?? { material, thkMm, size, sides, sheets: 0, net: 0, kg: null, days: [] };
      row.sheets += sheets ?? 0; row.net += net;
      if (!row.days.includes(day)) row.days.push(day);
      by.set(k, row);
    }
  }
  const rows: PlateNeedRow[] = [...by.values()].map(({ sides, ...r }) => ({ ...r, net: Math.round(r.net * 100) / 100, kg: sides ? Math.round(plateKg(r.material, r.thkMm, sides, r.sheets)) : null }));
  rows.sort((a, b) => a.material.localeCompare(b.material) || a.thkMm - b.thkMm || a.size.localeCompare(b.size));
  return { rows, sheets: rows.reduce((n, r) => n + r.sheets, 0), kg: rows.reduce((n, r) => n + (r.kg ?? 0), 0), unweighed: rows.filter((r) => r.kg === null).length, unread };
}

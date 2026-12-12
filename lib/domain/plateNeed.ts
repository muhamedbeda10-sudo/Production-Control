// The plate a cutting plan needs (#528, ideas list item 12): sheets by material, thickness and sheet size, summed over
// the plan's days from the planner's own day issue tables (the sheets to issue: whole nested sheets where the day is
// nested, else its area over the sheet at the plan's utilization; `net` = the parts' area in sheets), with their
// weight. Nothing is nested or counted again here. Pure.

/** Plate density, kg per m² per mm of thickness: carbon steel 7.85 g/cm³ (the planner's own figure, parts.py; coated
 *  steel GI / Aluzinc too), stainless 7.93, aluminium 2.70. */
export const KG_PER_M2_MM = { carbon: 7.85, stainless: 7.93, aluminium: 2.7 } as const;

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

export interface PlateNeed {
  rows: PlateNeedRow[];
  sheets: number;
  kg: number;
  /** Rows whose size could not be read (counted, not weighed). */
  unweighed: number;
  /** Rows with a plate and no sheets figure (the plan file's formulas were not calculated): the need is not complete. */
  unread: number;
}

const num = (v: unknown): number => { const n = Number(String(v ?? "").trim()); return Number.isFinite(n) ? n : 0; };
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

/** A sheet size's sides in mm ("1220 x 2440", "1250x2500 mm"); null when not two numbers. */
export function sheetSides(size: string): [number, number] | null {
  const m = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(size);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** A plate's density class as the plans name it: stainless (SS, S.S, S/S, SS304, 316), aluminium, else carbon steel. */
export function densityOf(material: string): number {
  const m = material.trim();
  if (/^s[./-]?s|stainless|30[14]|316/i.test(m)) return KG_PER_M2_MM.stainless;
  return /alumin/i.test(m) && !/zinc/i.test(m) ? KG_PER_M2_MM.aluminium : KG_PER_M2_MM.carbon;
}

/** The weight of `sheets` sheets of this plate, kg. */
export function plateKg(material: string, thkMm: number, sides: [number, number], sheets: number): number {
  return sheets * ((sides[0] * sides[1]) / 1e6) * thkMm * densityOf(material);
}

/** A plan's plate by material, thickness and size over its days' issue tables (each day's Total row left out); `days`
 *  names the days to sum (all when not given). */
export function plateNeedOf(issue: Readonly<Record<string, readonly IssueRow[]>>, days?: ReadonlySet<string>): PlateNeed {
  const by = new Map<string, PlateNeedRow>();
  let unread = 0;
  for (const [day, rows] of Object.entries(issue)) {
    if (days && !days.has(day)) continue;
    for (const r of rows) {
      if (r.machine === "Total") continue;
      const material = String(r.material ?? "").trim(), thkMm = num(r.thk), raw = String(r.size ?? "").trim();
      if (blank(r.issue) && material && raw) { unread++; continue; }
      const sheets = num(r.issue), net = num(r.net);
      if (!sheets && !net) continue;
      const sides = sheetSides(raw), size = sides ? `${sides[0]} x ${sides[1]}` : raw;
      const k = `${material.toLowerCase()}|${thkMm}|${size}`;
      const row = by.get(k) ?? { material, thkMm, size, sheetMm: sides, sheets: 0, net: 0, kg: null, days: [] };
      row.sheets += sheets; row.net += net;
      if (!row.days.includes(day)) row.days.push(day);
      by.set(k, row);
    }
  }
  const rows = [...by.values()].map((r) => ({ ...r, net: Math.round(r.net * 100) / 100, kg: r.sheetMm ? Math.round(plateKg(r.material, r.thkMm, r.sheetMm, r.sheets)) : null }));
  rows.sort((a, b) => a.material.localeCompare(b.material) || a.thkMm - b.thkMm || a.size.localeCompare(b.size));
  return { rows, sheets: rows.reduce((n, r) => n + r.sheets, 0), kg: rows.reduce((n, r) => n + (r.kg ?? 0), 0), unweighed: rows.filter((r) => r.kg === null).length, unread };
}

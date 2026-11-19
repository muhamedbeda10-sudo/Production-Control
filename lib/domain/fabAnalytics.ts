// What a sheet off the Material tab weighs: its size, its thickness and its
// material's density. Pure — the Material dashboard brings the rows.

/** Kilograms a cubic metre of each material weighs. Anything unrecognised is
 *  taken as steel — every sheet in the plant's tracker but a handful is. */
const DENSITY: Record<string, number> = {
  "hr sheet": 7850,
  steel: 7850,
  "galvanized steel": 7850,
  "stainless steel": 8000,
  aluminium: 2700,
  copper: 8960,
};
const STEEL = 7850;

export function densityOf(material: string): number {
  return DENSITY[material.trim().toLowerCase()] ?? STEEL;
}

/** "1220*2440" → square metres. Null when the cell is not a size at all. */
export function sheetAreaM2(sheetSize: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[*x×]\s*(\d+(?:\.\d+)?)\s*$/i.exec(sheetSize);
  if (!m) return null;
  const a = Number(m[1]) / 1000;
  const b = Number(m[2]) / 1000;
  return a > 0 && b > 0 ? a * b : null;
}

/** What one sheet of this spec weighs, in kilograms. */
export function sheetKg(sheetSize: string, thicknessMm: number, material: string): number | null {
  const area = sheetAreaM2(sheetSize);
  if (area === null || !(thicknessMm > 0)) return null;
  return area * (thicknessMm / 1000) * densityOf(material);
}

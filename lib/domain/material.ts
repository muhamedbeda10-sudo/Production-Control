// Numbers as a sheet or the shop floor writes them, and the three-decimal rounding of a parts map's pieces.
// (The MATERIAL tab and the 🧱 these served first left the app 11-12, #397.)

/** Three decimals. */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** A number as the sheet or the shop floor writes it. Blanks, text and
 *  Excel's #VALUE! come back null — never NaN, never 0. */
export function parseSheetNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const clean = String(raw).replace(/,/g, "").trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

/** parseSheetNumber, but a figure with a note beside it ("60 (urgent)") still
 *  reads as the number it starts with (comma-stripped parseFloat); anything
 *  else — blank, text, #VALUE! — is `fallback`. */
export function sheetNumberOr(v: unknown, fallback = 0): number {
  const n = parseSheetNumber(v);
  if (n !== null) return n;
  const lead = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(lead) ? lead : fallback;
}

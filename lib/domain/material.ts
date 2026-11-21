// MATERIAL — the planner's "Nesting Project Tracker" sheet, month by month.
//
// One line per month × BOM × part × material × thickness × sheet size,
// exactly the sheet's row: Quantity of Units, Part Code and Name, the
// material's code, the sheets ONE unit needs, the sheets nested for one unit
// and the sheets actually nested for the job — every figure AS THE SHEET
// WRITES IT, to its four decimals, in the sheet's own row order. The planner
// asked for the sheet back the way it is; the tab's arithmetic is confined to
// the two formula columns, which it recomputes from what it stores so they
// cannot come back as #VALUE!:
//   sheets for the job = sheets per unit × quantity of units
//   difference         = sheets for the job − sheets actually nested
//
// The tab also shows the actual rate:
//   actual per unit      = sheets actually nested / quantity of units
//
// Transformers only: the LV panels consume as their BOM says and keep no
// material sheet.


/** Three decimals — the material popup's coarser figures. */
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

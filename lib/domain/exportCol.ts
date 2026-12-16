// A screen table's head as the Excel icon reads it (#890): its column key and how the column derives from others of its
// row (a Calc over their keys), so the sheet writes it as a formula (read back by screenSheet, lib/domain/screenExport.ts).
// Kept apart so a table's head does not load the export's code.

import type { Calc } from "./reports/sources";

/** A head's column key and its calc for the Excel icon (#890): a derived column is written as a formula over the
 *  columns its calc names (their keys), read back by screenSheet. */
export function exportCol(col: string, calc?: Calc): { "data-export-col": string; "data-calc"?: string } {
  // its own attribute: data-col keys a table's saved column layout (columnOrderEngine), which must not move
  return { "data-export-col": col, ...(calc ? { "data-calc": JSON.stringify(calc) } : {}) };
}

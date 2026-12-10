// The report tabs' sheet ids and the links between them (H5 S2; the Excel file keeps the same links).
import type { Grid } from "../values";

export const DET_GID = 900118; // the Details tab's sheet id (format-scripts/details_setup.py): every MO, its numbers and its Log rows (D160)
// A link lands on its whole block, highlighted, at the TOP of the screen (Beda 09-12 08:33 + 08:38, D203): it selects the
// block's rows, columns B:L (tested in Sheets on a computer: the selected range scrolls to the top and is tinted). The Excel
// file gets the same range (rsFormula_ / the plan tabs' link text).
export function linkAt(gid: number, r0: number, r1?: number) { return '#gid=' + gid + '&range=B' + r0 + ':L' + Math.max(r0, r1 || r0); }
export function blockEnd(rows: Grid, r: number, stops: string[]) { // the last sheet row of the block starting on row r (rows start on sheet row 4): up to the next row tagged with one of stops
  let i = r - 4 + 1; while (i < rows.length && stops.indexOf(String(rows[i][0])) < 0) i++;
  while (i - 1 > r - 4 && (rows[i - 1][0] === 'E' || rows[i - 1][0] === '')) i--; // not the blank row between blocks
  return i - 1 + 4;
}
export const SRC_GID = 900119; // the Sources tab's sheet id (format-scripts/sources_setup.py): the records behind each report number (D202)
export const PCS_GID = 900117; // the Pieces tab's sheet id (format-scripts/pieces_setup.py); Report.gs reads it for the Excel link formula

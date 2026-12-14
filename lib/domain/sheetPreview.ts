// A kept sheet paper (.xlsx / .csv) shown inside the app (the Log's paper viewer): each sheet's text grid, cut to what a
// person reads on a screen. The server reads the file (lib/server/paperPreview.ts); the screen draws the table.

/** The most rows and columns of a sheet a preview carries; past them the screen says how many more and offers the file. */
export const PREVIEW_ROWS = 500;
export const PREVIEW_COLS = 40;

export interface SheetPreview {
  name: string;
  /** the sheet's rows from row 1, each cut to PREVIEW_COLS cells */
  rows: string[][];
  /** rows and columns past the cut (0: the whole sheet is shown) */
  moreRows: number;
  moreCols: number;
}

/** One sheet's preview: trailing empty rows and columns dropped, then cut. */
export function previewOf(name: string, grid: readonly (readonly string[])[]): SheetPreview {
  let rows = grid.length;
  while (rows > 0 && grid[rows - 1].every((c) => !c.trim())) rows--;
  let cols = 0;
  for (let r = 0; r < rows; r++) for (let c = grid[r].length - 1; c >= cols; c--) if (grid[r][c]?.trim()) { cols = c + 1; break; }
  const shown = Math.min(rows, PREVIEW_ROWS), wide = Math.min(cols, PREVIEW_COLS);
  return {
    name,
    rows: grid.slice(0, shown).map((row) => Array.from({ length: wide }, (_, c) => row[c] ?? "")),
    moreRows: rows - shown,
    moreCols: cols - wide,
  };
}

/** A column's letters as Excel names it (0 → A, 26 → AA). */
export function columnName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

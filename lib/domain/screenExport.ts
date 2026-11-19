// A table on the screen, read for Excel — what the page shows after its
// filters, nothing more. The browser side (components/TableExport.tsx) reads
// each cell's text, spans and whether its column is hidden; this lays them
// out as the browser does and gives the header row and the rows as text, for
// tableSheetRows (lib/domain/tableExport.ts) to name, tidy and type. A head
// of two rows — a band over some columns (Tank over its stages) — goes on
// the sheet as the page prints it: the band over its columns, each column's
// own name under it (lib/domain/sheetBands.ts).

import { ITEM_PRODUCT, productColor, productSlot } from "./productColors";
import type { Item } from "./constants";
import { tokenHex, type SheetBand, type SheetDress } from "./sheetBands";
import { sheetPlaces } from "./tableExport";

/** One cell as drawn: its text, how far it spans, and whether its column was
 *  hidden from the table head's chooser (data-col-hidden). */
export interface ReadCell {
  text: string;
  colSpan?: number;
  rowSpan?: number;
  hidden?: boolean;
}

interface Placed { text: string; first: boolean; single: boolean; hidden: boolean; /** The column its cell starts on. */ start: number }

/** The rows laid on a grid the way the browser lays them: a cell that spans
 *  rows or columns covers each place it spans. */
function layOut(rows: readonly (readonly ReadCell[])[]): Placed[][] {
  const grid: Placed[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row) {
      while (grid[r][c]) c++;
      const cs = Math.max(1, Math.min(1000, Math.floor(cell.colSpan ?? 1)));
      const rs = Math.max(1, Math.floor(cell.rowSpan ?? 1));
      for (let dr = 0; dr < rs && r + dr < rows.length; dr++) {
        for (let dc = 0; dc < cs; dc++) {
          grid[r + dr][c + dc] = { text: cell.text, first: dr === 0 && dc === 0, single: cs === 1, hidden: !!cell.hidden, start: c };
        }
      }
      c += cs;
    }
  });
  return grid;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** A dash the screen draws for "nothing" is an empty cell on the sheet. */
const value = (s: string) => (/^[—–-]$/.test(clean(s)) ? "" : clean(s));

/** The table laid out: its header row and its rows of text — the head's
 *  rows joined into one name a column ("Tank · Cut"), a column the chooser
 *  hid left out, and a body cell spanning columns given to the first of them
 *  only — and, for each column, the band over it: the head's first-row cell
 *  when it spans columns and the column has a name of its own under it. */
function gridOf(head: readonly (readonly ReadCell[])[], body: readonly (readonly ReadCell[])[]): { grid: string[][]; over: ({ start: number; text: string; leaf: string } | null)[] } {
  const headGrid = layOut(head);
  const bodyGrid = layOut(body);
  const width = Math.max(0, ...headGrid.map((r) => r.length), ...bodyGrid.map((r) => r.length));

  // a column is hidden when the cells that are its alone are all hidden
  const shown: number[] = [];
  for (let c = 0; c < width; c++) {
    let alone = 0;
    let off = 0;
    for (const row of [...headGrid, ...bodyGrid]) {
      const p = row[c];
      if (!p?.single) continue;
      alone++;
      if (p.hidden) off++;
    }
    if (alone === 0 || off < alone) shown.push(c);
  }

  const parts = shown.map((c) => {
    const out: string[] = [];
    for (const row of headGrid) {
      const t = clean(row[c]?.text ?? "");
      if (t && out[out.length - 1] !== t) out.push(t);
    }
    return out;
  });
  const names = parts.map((p) => p.join(" · "));
  // a table with no head is named by its columns' places
  const header = names.some(Boolean) ? names : shown.map((_, i) => `Column ${i + 1}`);
  const over = shown.map((c, i) => {
    const top = headGrid[0]?.[c];
    return top && !top.single && parts[i].length >= 2 && parts[i][0] === clean(top.text) ? { start: top.start, text: parts[i][0], leaf: parts[i].slice(1).join(" · ") } : null;
  });
  return { grid: [header, ...bodyGrid.map((row) => shown.map((c) => (row[c]?.first ? value(row[c].text) : "")))], over };
}

/** The table as a header row and its rows of text. */
export function screenGrid(head: readonly (readonly ReadCell[])[], body: readonly (readonly ReadCell[])[]): string[][] {
  return gridOf(head, body).grid;
}

/** A band as the screens write theirs: a component's code before its name
 *  ("TN Tank") is the band's short name, and a component or a product keeps
 *  its colour (lib/domain/productColors.ts); any other band is plain. */
function bandLook(text: string): Pick<SheetBand, "label" | "short" | "color"> {
  const [first, ...rest] = text.split(" ");
  const product = first.toUpperCase() in ITEM_PRODUCT ? ITEM_PRODUCT[first.toUpperCase() as Item] : null;
  if (product && rest.length > 0) return { label: rest.join(" "), short: first, color: tokenHex(productColor(product)) };
  const named = product ?? (productSlot(text) !== null ? text : null);
  return { label: text, short: null, color: named ? tokenHex(productColor(named)) : null };
}

/** The table as a sheet (tableSheetRows) — and, where its head has bands, as
 *  the page prints it: each band over its columns, every column's own name
 *  under its band, every value centred as the screens' tables read. */
export function screenSheet(head: readonly (readonly ReadCell[])[], body: readonly (readonly ReadCell[])[]): ({ rows: Record<string, string | number>[] } & SheetDress) | { error: string } {
  const { grid, over } = gridOf(head, body);
  const sheet = sheetPlaces(grid);
  if ("error" in sheet) return sheet;
  const { columns, rows, keptColumns } = sheet;
  const bands = new Map<number, SheetBand & { columns: string[] }>();
  const heads: Record<string, string> = {};
  columns.forEach((c, k) => {
    const top = over[keptColumns[k]];
    if (!top) return;
    const band = bands.get(top.start) ?? { ...bandLook(top.text), columns: [] };
    band.columns.push(c);
    bands.set(top.start, band);
    heads[c] = top.leaf;
  });
  return bands.size === 0 ? { rows } : { rows, bands: [...bands.values()], heads, centered: true };
}

/** The file's name: the page's title and the day, fit for any disk. */
export function exportFileName(title: string, dateISO: string, ext: string): string {
  const base = clean(title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")).slice(0, 80) || "table";
  return `${base} ${dateISO}.${ext}`;
}

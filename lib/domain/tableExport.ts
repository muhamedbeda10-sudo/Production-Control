import { oneLine } from "./aiExplain";
import { columnKind } from "./aiTable";
import { cellNumber } from "./sheetLayout";

// A table read off the screen, tidied, and each cell as it goes on an Excel
// sheet (lib/domain/screenExport). Pure: the grid in, the sheet's rows out.

/** A table as text: its column names and each row's cells. */
export interface ScreenTable {
  columns: string[];
  rows: string[][];
}

const clean = (s: string) => oneLine(s, Infinity);

/** The table tidied — blank rows and columns out, every column named once — with where each column and row it kept stood in the table as given (from 0). */
function tidyPlaces(t: ScreenTable): ScreenTable & { keptColumns: number[]; keptRows: number[] } {
  const width = t.rows.reduce((w, r) => Math.max(w, r.length), t.columns.length);
  const all = t.rows.map((r) => Array.from({ length: width }, (_, c) => clean(r[c] ?? "")));
  const keptRows = all.flatMap((r, i) => (r.some(Boolean) ? [i] : []));
  const rows = keptRows.map((i) => all[i]);
  const keep: number[] = [];
  for (let c = 0; c < width; c++) {
    if (clean(t.columns[c] ?? "") || rows.some((r) => r[c])) keep.push(c);
  }
  const taken = new Set<string>();
  const columns = keep.map((c, n) => {
    const base = clean(t.columns[c] ?? "") || `Column ${n + 1}`;
    let name = base;
    for (let times = 2; taken.has(name.toLowerCase()); times++) name = `${base} (${times})`;
    taken.add(name.toLowerCase());
    return name;
  });
  return { columns, rows: rows.map((r) => keep.map((c) => r[c])), keptColumns: keep, keptRows };
}

/** A cell of the attached table as it goes on the sheet: a plain figure
 *  ("1,234.5", "-12") is a number Excel can add up — except in a column of
 *  names (an MO, a BOM, a code), where a leading zero is part of it
 *  ("007"), or a run of a dozen digits or more (a code, never a quantity,
 *  past what a number keeps exactly); anything else stays the text the
 *  file holds. */
function sheetCell(v: string, idColumn: boolean): string | number {
  if (idColumn || /^-?0\d/.test(v.trim()) || /\d{12,}/.test(v)) return v;
  return cellNumber(v) ?? v;
}

/** The grid (its header row first) as sheet rows, with where each column and row it kept stood in the grid's table (from 0, the header row apart). */
export function sheetPlaces(grid: readonly (readonly string[])[]): { columns: string[]; rows: Record<string, string | number>[]; keptColumns: number[]; keptRows: number[] } | { error: string } {
  const [header, ...body] = grid;
  if (!header || header.every((h) => !h.trim())) return { error: "The file has no header row to name its columns." };
  const t = tidyPlaces({ columns: [...header], rows: body.map((r) => [...r]) });
  const ids = t.columns.map((c) => columnKind(c) === "id");
  return { columns: t.columns, rows: t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, sheetCell(r[i], ids[i])]))), keptColumns: t.keptColumns, keptRows: t.keptRows };
}

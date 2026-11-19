import { oneLine } from "./aiExplain";
import { columnKind } from "./aiTable";
import { cellNumber } from "./sheetLayout";
import { groupColorOf, type AiCellTone } from "./aiTableBlock";
import { tokenHex, type SheetBand, type SheetDress, type SheetMark } from "./sheetBands";

// A sheet attached in a chat (make_excel's `attached` sheet): a CSV's text
// back to its rows, tidied, and each cell as it goes on the sheet. Pure:
// the file's text in, the sheet's rows out.

/** A table as text: its column names and each row's cells. */
export interface ScreenTable {
  columns: string[];
  rows: string[][];
}

const clean = (s: string) => oneLine(s, Infinity);

/** The table made fit for a sheet: every column named (an unnamed one
 *  "Column N"), no two alike ("Done", "Done (2)"), an unnamed column with
 *  nothing in any row left out (a row's ⋯ button, a colour strip), and
 *  the rows with nothing in them dropped. */
export function tidyTable(t: ScreenTable): ScreenTable {
  const { columns, rows } = tidyPlaces(t);
  return { columns, rows };
}

/** tidyTable, with where each column and row it kept stood in the table as given (from 0). */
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

/** A CSV file's text back to its rows — quoted cells, doubled quotes and
 *  line breaks inside quotes taken in; a byte-order mark ignored. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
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

/** The rows of an attached table (its header row first) as a sheet's rows. */
export function tableSheetRows(grid: readonly (readonly string[])[]): { columns: string[]; rows: Record<string, string | number>[] } | { error: string } {
  const sheet = sheetPlaces(grid);
  return "error" in sheet ? sheet : { columns: sheet.columns, rows: sheet.rows };
}

/** tableSheetRows, with where each column and row it kept stood in the grid's table (from 0, the header row apart). */
export function sheetPlaces(grid: readonly (readonly string[])[]): { columns: string[]; rows: Record<string, string | number>[]; keptColumns: number[]; keptRows: number[] } | { error: string } {
  const [header, ...body] = grid;
  if (!header || header.every((h) => !h.trim())) return { error: "The file has no header row to name its columns." };
  const t = tidyPlaces({ columns: [...header], rows: body.map((r) => [...r]) });
  const ids = t.columns.map((c) => columnKind(c) === "id");
  return { columns: t.columns, rows: t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, sheetCell(r[i], ids[i])]))), keptColumns: t.keptColumns, keptRows: t.keptRows };
}

/** A table the assistant writes in its answer, as a sheet (make_excel's
 *  `table`): the most columns and rows one takes, and a cell's length. */
export const MAX_TABLE_COLUMNS = 40;
export const MAX_TABLE_ROWS = 500;
export const MAX_TABLE_CELL = 400;
/** The most cells or rows of one written table that carry a tone. */
export const MAX_TABLE_TONES = 2000;

/** What is wrong with a written table, or null: it has its heads and its
 *  rows, and no row runs past the heads. */
export function writtenTableProblem(
  headers: readonly string[] | undefined, rows: readonly (readonly (string | null)[])[] | undefined,
  groups?: readonly WrittenGroup[], tones?: readonly WrittenTone[],
): string | null {
  if (!headers?.length || !rows?.length) return "A table sheet needs its column heads (headers) and its rows (rows), as the answer writes them.";
  const long = rows.findIndex((r) => r.length > headers.length);
  if (long >= 0) return `Row ${long + 1} has ${rows[long].length} cells for ${headers.length} column heads — give every row its cells in the heads' order.`;
  if (groups) {
    const covered = groups.reduce((n, g) => n + g.span, 0);
    if (covered !== headers.length) return `The groups cover ${covered} column heads for ${headers.length} — give them left to right over every head: each band with its span, and a stretch of ungrouped heads as an entry with its span alone.`;
    if (!groups.some((g) => g.label?.trim())) return "No group has a label — leave groups out for a table with no bands.";
  }
  for (const t of tones ?? []) {
    if (t.row > rows.length) return `A tone is on row ${t.row} — the table has ${rows.length} rows (counted from 1, the heads apart).`;
    if (t.column !== undefined && t.column > headers.length) return `A tone is on column ${t.column} — the table has ${headers.length} column heads (counted from 1).`;
  }
  return null;
}

/** A band over a written table's heads, as its table block groups them — or,
 *  with no label, a stretch of heads under no band. */
export interface WrittenGroup {
  /** How many heads it covers, from where the entry before it ends. */
  span: number;
  label?: string;
  short?: string;
  /** The band's colour as the block names it: a product, an item code, a tone, a slot 1–8. */
  color?: string;
}

/** A tone on a cell of a written table (row and column counted from 1), or on a whole row (no column). */
export interface WrittenTone {
  row: number;
  column?: number;
  tone: AiCellTone;
}

/** A table of the answer as a sheet's rows — and, when its table block has
 *  groups or tones, dressed as the answer draws it (lib/domain/sheetBands.ts):
 *  a head under a band is keyed "Band · Head" (the same head under two bands
 *  stays two columns) and reads its own name under the band; the tones follow
 *  their rows and columns past the empty ones a sheet leaves out. */
export function writtenTableSheet(
  headers: readonly string[], rows: readonly (readonly (string | null)[])[],
  groups?: readonly WrittenGroup[], tones?: readonly WrittenTone[],
): ({ columns: string[]; rows: Record<string, string | number>[] } & SheetDress) | { error: string } {
  // each head's band, or none
  const bandOf: (WrittenGroup | null)[] = [];
  for (const g of groups ?? []) for (let k = 0; k < g.span; k++) bandOf.push(g.label?.trim() ? g : null);
  const nameOf = (g: WrittenGroup) => clean(g.short ?? "") || clean(g.label ?? "");
  const keyed = headers.map((h, i) => (bandOf[i] && clean(h) ? `${nameOf(bandOf[i])} · ${clean(h)}` : h));
  const sheet = sheetPlaces([keyed, ...rows.map((r) => r.map((c) => c ?? ""))]);
  if ("error" in sheet) return sheet;
  const { columns, keptColumns, keptRows } = sheet;
  if (!groups?.length && !tones?.length) return { columns, rows: sheet.rows };

  const bands: SheetBand[] = (groups ?? []).filter((g) => g.label?.trim()).map((g) => ({
    label: clean(g.label!), short: clean(g.short ?? "") || null, color: tokenHex(groupColorOf(g.color)),
    columns: columns.filter((_, k) => bandOf[keptColumns[k]] === g),
  }));
  const heads = Object.fromEntries(columns.map((c, k) => [c, (bandOf[keptColumns[k]] && clean(headers[keptColumns[k]])) || c]));
  const rowAt = new Map(keptRows.map((from, at) => [from, at]));
  const columnAt = new Map(keptColumns.map((from, at) => [from, columns[at]]));
  const marks: SheetMark[] = [];
  for (const t of tones ?? []) {
    const row = rowAt.get(t.row - 1);
    const column = t.column === undefined ? null : columnAt.get(t.column - 1);
    if (row !== undefined && column !== undefined) marks.push({ row, column, tone: t.tone });
  }
  return { columns, rows: sheet.rows, bands, heads, marks, centered: true };
}

// A workbook the person attached, filled in: the assistant reads how it is
// laid out (its labels, formulas, drop-down lists, the empty cells it frames
// for an answer) and writes the app's data into a COPY of it — the cells it
// names and the tables' ranges — so the file comes back as the person's own
// form, to the cell: its colours, merged cells, formulas, lists and rules as
// they were. Pure: cell references, what a value is written as, whether a
// filling fits, and the layout as the assistant reads it. The reading and
// the writing of the workbook itself is lib/server/ai/template.ts.

import { cellNumber } from "./sheetLayout";
import { columnLetter } from "./sheetStyle";

export const TEMPLATE_LIMITS = {
  /** The template's size — a form, not a data dump. */
  bytes: 2 * 1024 * 1024,
  /** Single cells one filling writes, and tables. */
  cells: 500,
  tables: 12,
  /** Rows and columns one table's range may hold. */
  rows: 5000,
  columns: 100,
  /** Characters one written cell may hold. */
  text: 1000,
  /** Rows of a sheet one read of its layout covers, and the most it lists. */
  layoutRows: 200,
  layoutColumns: 300,
  /** Ranges of framed empty cells, lists and merged cells one layout lists. */
  listed: 80,
} as const;

/** Excel's own bounds. */
const MAX_ROW = 1_048_576;
const MAX_COLUMN = 16_384;

/** A cell's place: its row and column, from 1. */
export interface CellAt {
  row: number;
  col: number;
}

/** A block of cells: its corners, from 1, both in. */
export interface RangeAt {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** A column's letters as its place ("AB" → 28), or null. */
function columnOf(letters: string): number | null {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n >= 1 && n <= MAX_COLUMN ? n : null;
}

/** A cell as it is named ("B12", "$b$12") — null for anything else. */
export function cellAt(ref: string): CellAt | null {
  const m = /^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/.exec(ref.trim());
  if (!m) return null;
  const col = columnOf(m[1]);
  const row = Number(m[2]);
  return col !== null && row <= MAX_ROW ? { row, col } : null;
}

/** A range as it is named ("A9:E28" — or one cell) with its corners in order, or null. */
export function rangeAt(ref: string): RangeAt | null {
  const [a, b, ...more] = ref.trim().split(":");
  const from = cellAt(a ?? "");
  const to = b === undefined ? from : cellAt(b);
  if (!from || !to || more.length > 0) return null;
  return { top: Math.min(from.row, to.row), left: Math.min(from.col, to.col), bottom: Math.max(from.row, to.row), right: Math.max(from.col, to.col) };
}

export const cellRef = (row: number, col: number) => `${columnLetter(col)}${row}`;
export const rangeRef = (r: RangeAt) => (r.top === r.bottom && r.left === r.right ? cellRef(r.top, r.left) : `${cellRef(r.top, r.left)}:${cellRef(r.bottom, r.right)}`);
const within = (r: RangeAt, at: CellAt) => at.row >= r.top && at.row <= r.bottom && at.col >= r.left && at.col <= r.right;

/** Whether a number format is a date's or a time's (dd-mmm-yy, h:mm) — not a figure's, text's or the general one. */
export function isDateFormat(fmt: string | undefined): boolean {
  if (!fmt || /^(general|standard|@)$/i.test(fmt.trim())) return false;
  const bare = fmt.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  return /[dmyhs]/i.test(bare) && !/[0#?]/.test(bare);
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z?)?$/;

/** A value as it goes into a cell — what the assistant writes as text, or a
 *  query hands over: nothing clears the cell; a day (YYYY-MM-DD) is a date
 *  the cell shows in its own format; a plain figure is a number — never a
 *  code with a leading zero or a run of a dozen digits, nor in a cell
 *  formatted as text; a share ("85%") is its fraction in a cell formatted in
 *  per cent; anything else is the text as it is. A text is never a formula. */
export function templateValue(v: unknown, numFmt?: string): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const text = (typeof v === "string" ? v : JSON.stringify(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, TEMPLATE_LIMITS.text);
  if (text === "") return null;
  if (numFmt === "@") return text;
  const day = ISO_DAY.exec(text);
  if (day) {
    const d = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
    if (d.getUTCMonth() === Number(day[2]) - 1 && d.getUTCDate() === Number(day[3])) return d;
  }
  const share = /^(-?\d+(?:\.\d+)?)\s*%$/.exec(text);
  if (share && numFmt?.includes("%")) return Number(share[1]) / 100;
  if (/^-?0\d/.test(text) || /\d{12,}/.test(text)) return text;
  return cellNumber(text) ?? text;
}

/** One cell to write, and one table: a range of the sheet and the rows that
 *  go into it from its top — as text, or as a query's. */
export interface FillCell {
  cell: string;
  value: string | null;
  sheet?: string;
}
export interface FillTable {
  range: string;
  sheet?: string;
  rows?: (string | null)[][];
  sql?: string;
}

/** What is wrong with a filling before the workbook is opened, or null. */
export function fillProblem(cells: readonly FillCell[] | undefined, tables: readonly FillTable[] | undefined): string | null {
  if (!cells?.length && !tables?.length) return "Say what to fill: single cells (cells), tables (tables), or both.";
  const seen = new Set<string>();
  for (const c of cells ?? []) {
    if (!cellAt(c.cell)) return `"${c.cell}" is not a cell — name one as the sheet does (B2).`;
    const key = `${(c.sheet ?? "").trim().toLowerCase()}!${c.cell.trim().toUpperCase().replace(/\$/g, "")}`;
    if (seen.has(key)) return `Cell ${c.cell} is given twice.`;
    seen.add(key);
  }
  for (const t of tables ?? []) {
    const r = rangeAt(t.range);
    if (!r) return `"${t.range}" is not a range — give a table's body as its first and last cell (A9:E28).`;
    const height = r.bottom - r.top + 1;
    const width = r.right - r.left + 1;
    if (height > TEMPLATE_LIMITS.rows || width > TEMPLATE_LIMITS.columns) return `The range ${t.range} is ${height} rows × ${width} columns — at most ${TEMPLATE_LIMITS.rows} × ${TEMPLATE_LIMITS.columns} a table.`;
    if ((t.rows === undefined) === (t.sql === undefined)) return `The table ${t.range} takes its rows (rows) or a query (sql) — one of them.`;
    const problem = t.rows ? rowsProblem(t.range, r, t.rows) : null;
    if (problem) return problem;
    for (const c of cells ?? []) {
      if ((c.sheet ?? "").trim().toLowerCase() === (t.sheet ?? "").trim().toLowerCase() && within(r, cellAt(c.cell)!)) return `Cell ${c.cell} lies inside the table ${t.range} — give it in the table's rows.`;
    }
  }
  return null;
}

/** Why a table's rows do not fit its range, or null — nothing is ever written past a range. */
export function rowsProblem(name: string, r: RangeAt, rows: readonly (readonly unknown[])[]): string | null {
  const height = r.bottom - r.top + 1;
  const width = r.right - r.left + 1;
  if (rows.length > height) return `The table ${name} holds ${height} rows; ${rows.length} are given — the form has no room for the rest. Tell the person: fewer rows (the largest, the rest summed in one row), or a second copy of the form for the rest.`;
  const wide = rows.findIndex((row) => row.length > width);
  if (wide >= 0) return `Row ${wide + 1} of the table ${name} has ${rows[wide].length} cells; the range is ${width} columns wide.`;
  return null;
}

/** The values a drop-down list written into a cell allows ("a,b,c" as Excel keeps it) — null for a list that is a range of the sheet. */
export function listValues(formula: unknown): string[] | null {
  if (typeof formula !== "string") return null;
  const m = /^"(.*)"$/.exec(formula.trim());
  if (!m) return null;
  const values = m[1].replace(/""/g, '"').split(",").map((s) => s.trim()).filter(Boolean);
  return values.length > 0 ? values : null;
}

/** Cells as the fewest blocks that hold them, top to bottom: each row's runs
 *  of neighbouring cells, a run joined to the same run on the row under it. */
export function blocksOf(cells: readonly CellAt[]): RangeAt[] {
  const byRow = new Map<number, number[]>();
  for (const c of cells) byRow.set(c.row, [...(byRow.get(c.row) ?? []), c.col]);
  const done: RangeAt[] = [];
  let open: RangeAt[] = [];
  for (const row of [...byRow.keys()].sort((a, b) => a - b)) {
    const cols = [...new Set(byRow.get(row)!)].sort((a, b) => a - b);
    const runs: RangeAt[] = [];
    for (const col of cols) {
      const last = runs[runs.length - 1];
      if (last && last.right === col - 1) last.right = col;
      else runs.push({ top: row, left: col, bottom: row, right: col });
    }
    const next: RangeAt[] = [];
    for (const run of runs) {
      const above = open.find((o) => o.bottom === row - 1 && o.left === run.left && o.right === run.right);
      if (above) { above.bottom = row; next.push(above); } else next.push(run);
    }
    for (const o of open) if (!next.includes(o)) done.push(o);
    open = next;
  }
  return [...done, ...open].sort((a, b) => a.top - b.top || a.left - b.left);
}

/** One cell of a template as it is read: what it holds, and how it is dressed. */
export interface TemplateCell extends CellAt {
  /** Its text as the sheet shows it — "" for an empty cell. */
  text: string;
  /** Its formula, without the "=". */
  formula?: string;
  /** A formula filled down or across from this cell: the last cell it reaches. */
  filledTo?: string;
  /** An empty cell the form frames or fills: a place for an answer. */
  framed?: boolean;
  /** Formatted as a date. */
  date?: boolean;
}

export interface TemplateSheet {
  sheets: string[];
  sheet: string;
  /** The sheet's last row and column in use. */
  rows: number;
  columns: number;
  cells: TemplateCell[];
  /** Merged blocks, drop-down lists, the filter's range, the ranges live rules colour. */
  merged: string[];
  lists: { cells: string; allowed: string[] }[];
  filter?: string;
  rules: string[];
  frozenRows: number;
  /** What a filled copy cannot carry (charts, pivot tables, macros). */
  lost: string[];
}

/** The layout as the assistant reads it, from one row on: each row's filled
 *  cells by their column's letter (a formula with its "="), the blocks of
 *  empty cells the form frames for an answer, the cells formatted as dates,
 *  the merged cells, the lists, the filter and the rules. */
export function templateLayout(t: TemplateSheet, fromRow = 1, count: number = TEMPLATE_LIMITS.layoutRows): Record<string, unknown> {
  const last = fromRow + count - 1;
  const shown = t.cells.filter((c) => c.row >= fromRow && c.row <= last);
  const rows: Record<string, Record<string, string>> = {};
  for (const c of shown) {
    const text = c.formula !== undefined ? `=${c.formula}${c.filledTo ? ` (filled to ${c.filledTo})` : ""}` : c.text;
    if (text === "") continue;
    (rows[c.row] ??= {})[columnLetter(c.col)] = text.length > 160 ? `${text.slice(0, 159)}…` : text;
  }
  const cut = <T>(list: T[]) => list.slice(0, TEMPLATE_LIMITS.listed);
  const blank = blocksOf(shown.filter((c) => c.framed)).map(rangeRef);
  const dates = blocksOf(shown.filter((c) => c.date && c.text === "" && c.formula === undefined)).map(rangeRef);
  return {
    sheets: t.sheets,
    sheet: t.sheet,
    size: `${t.rows} rows × ${t.columns} columns (to ${cellRef(Math.max(1, t.rows), Math.max(1, t.columns))})`,
    ...(fromRow > 1 || last < t.rows ? { shown: `rows ${fromRow}–${Math.min(last, t.rows)}${last < t.rows ? ` — read on from row ${last + 1}` : ""}` } : {}),
    rows,
    ...(blank.length > 0 && { blank: cut(blank), blankNote: "Empty cells the form frames or fills — where its answers go. A block under a row of heads is a table's body." }),
    ...(dates.length > 0 && { dateCells: cut(dates) }),
    ...(t.merged.length > 0 && { merged: cut(t.merged) }),
    ...(t.lists.length > 0 && { lists: cut(t.lists) }),
    ...(t.filter && { filter: t.filter }),
    ...(t.rules.length > 0 && { coloredByRule: cut(t.rules) }),
    ...(t.frozenRows > 0 && { frozenRows: t.frozenRows }),
    ...(t.lost.length > 0 && { notCarried: `A filled copy cannot carry this workbook's ${t.lost.join(", ")} — say so before you fill it.` }),
  };
}

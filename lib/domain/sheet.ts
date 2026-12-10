// A sheet's column heads behave like a spreadsheet's: each one sorts the
// rows or keeps only the values ticked in its list (Excel's AutoFilter).
// This is the arithmetic of it — what a cell is worth for sorting, which
// rows a filter keeps, what a column's list shows — with no React in it.
// components/SheetHead.tsx (useSheet, SheetButton) keeps the state and draws
// the heads; every table hands its rows and a getter per column.

/** What a cell holds, as the column's getter returns it. */
export type CellValue = string | number | boolean | Date | null | undefined;

export type CellGetter<T> = (row: T) => CellValue;
/** A column: its getter, or the getter with its own wording of a value
 *  (a status code shown as its name, a day as the app writes it). */
export type SheetCol<T> = CellGetter<T> | { get: CellGetter<T>; text?: (v: CellValue) => string };
export type SheetCols<T> = Record<string, SheetCol<T>>;

export type SortDir = "asc" | "desc";
export interface SheetSort { col: string; dir: SortDir }
export interface SheetState {
  sort: SheetSort | null;
  /** Per column, the values (as text) the filter keeps; a column not here keeps every row. */
  filters: Record<string, readonly string[]>;
}
export const EMPTY_SHEET: SheetState = { sort: null, filters: {} };

/** A value's wording in the list and for a filter's match: blanks read as "". */
export function sheetValueText(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  return String(v).trim();
}

const isBlank = (v: CellValue) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v)) || (v instanceof Date && Number.isNaN(v.getTime()));

// one collator for every comparison — "MO-2" before "MO-10", case aside
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const getterOf = <T,>(col: SheetCol<T>): CellGetter<T> => (typeof col === "function" ? col : col.get);
/** A column's wording of a value: its own, never asked about a blank. */
const textOf = <T,>(col: SheetCol<T>): ((v: CellValue) => string) => {
  if (typeof col === "function" || !col.text) return sheetValueText;
  const own = col.text;
  return (v) => (isBlank(v) ? "" : own(v));
};

/** A cell's value in `col`. */
export function cellOf<T>(row: T, cols: SheetCols<T>, col: string): CellValue {
  const c = cols[col];
  return c ? getterOf(c)(row) : undefined;
}

/** A cell's wording in `col`. */
export function cellTextOf<T>(row: T, cols: SheetCols<T>, col: string): string {
  const c = cols[col];
  return c ? textOf(c)(getterOf(c)(row)) : "";
}

/** Two cells in sorting order: numbers by size, days by time, words as a
 *  person reads them (case aside, "MO-2" before "MO-10"), a blank after
 *  everything, whichever way the sort goes. */
export function compareCells(a: CellValue, b: CellValue): number {
  const ba = isBlank(a), bb = isBlank(b);
  if (ba || bb) return ba === bb ? 0 : ba ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  if (typeof a === "number" && typeof b !== "number") return -1;
  if (typeof b === "number" && typeof a !== "number") return 1;
  return collator.compare(sheetValueText(a), sheetValueText(b));
}

/** Whether a sort or a filter is on. */
export const isSheetActive = (s: SheetState) => s.sort !== null || Object.keys(s.filters).length > 0;
export const isSheetFiltered = (s: SheetState) => Object.keys(s.filters).length > 0;

/** The rows a state's filters keep, `except` one column's filter left out
 *  (that column's own list shows what the other filters leave). */
export function filterRows<T>(rows: readonly T[], cols: SheetCols<T>, state: SheetState, except?: string): T[] {
  const active = Object.entries(state.filters).filter(([col]) => col !== except && cols[col]);
  if (!active.length) return rows as T[];
  const sets = active.map(([col, kept]) => [col, new Set(kept)] as const);
  return rows.filter((r) => sets.every(([col, kept]) => kept.has(cellTextOf(r, cols, col))));
}

/** The rows in the state's order: untouched without a sort, else a stable
 *  sort on the column, blanks last either way. */
export function sortRows<T>(rows: readonly T[], cols: SheetCols<T>, sort: SheetSort | null): T[] {
  if (!sort || !cols[sort.col]) return rows as T[];
  const sign = sort.dir === "desc" ? -1 : 1;
  // each cell read and worded once, not on every comparison
  const keyed = rows.map((row, i) => {
    const v = cellOf(row, cols, sort.col);
    const blank = isBlank(v);
    const byText = !blank && !(typeof v === "number" || v instanceof Date || typeof v === "boolean");
    return { row, i, v, blank, t: byText ? sheetValueText(v) : "" };
  });
  return keyed
    .sort((a, b) => {
      if (a.blank !== b.blank) return a.blank ? 1 : -1; // blanks last, whichever way
      if (a.blank) return a.i - b.i;
      const c = a.t && b.t ? collator.compare(a.t, b.t) : compareCells(a.v, b.v);
      return sign * c || a.i - b.i;
    })
    .map((x) => x.row);
}

/** The rows a sheet shows: filtered, then sorted. */
export function applySheet<T>(rows: readonly T[], cols: SheetCols<T>, state: SheetState): T[] {
  return sortRows(filterRows(rows, cols, state), cols, state.sort);
}

export interface SheetOption { text: string; count: number }

/** A column's list: each value once with how many rows carry it among the
 *  rows the other columns' filters leave, in sorting order, a blank last. */
export function sheetOptions<T>(rows: readonly T[], cols: SheetCols<T>, state: SheetState, col: string): SheetOption[] {
  if (!cols[col]) return [];
  const seen = new Map<string, { v: CellValue; count: number }>();
  for (const row of filterRows(rows, cols, state, col)) {
    const text = cellTextOf(row, cols, col);
    const hit = seen.get(text);
    if (hit) hit.count += 1;
    else seen.set(text, { v: cellOf(row, cols, col), count: 1 });
  }
  return [...seen.entries()]
    .sort(([ta, a], [tb, b]) => compareCells(a.v, b.v) || collator.compare(ta, tb))
    .map(([text, { count }]) => ({ text, count }));
}

/** What kind of values a column mostly holds — for the wording of its sort
 *  entries ("Smallest to largest" for figures, "Oldest to newest" for days). */
export type ColKind = "text" | "number" | "date";
export function columnKind<T>(rows: readonly T[], cols: SheetCols<T>, col: string): ColKind {
  let n = 0, d = 0, t = 0;
  for (const row of rows) {
    const v = cellOf(row, cols, col);
    if (isBlank(v)) continue;
    if (typeof v === "number") n += 1; else if (v instanceof Date) d += 1; else t += 1;
    if (n + d + t >= 50) break;
  }
  if (!n && !d && !t) return "text";
  if (n >= d && n >= t) return "number";
  return d >= t ? "date" : "text";
}

/** The sort entries' wording for a kind of column. */
export const SORT_WORDS: Record<ColKind, { asc: string; desc: string }> = {
  text: { asc: "Sort A to Z", desc: "Sort Z to A" },
  number: { asc: "Sort smallest to largest", desc: "Sort largest to smallest" },
  date: { asc: "Sort oldest to newest", desc: "Sort newest to oldest" },
};

/** The state with a sort set (or cleared with `null`). */
export function withSort(state: SheetState, col: string, dir: SortDir | null): SheetState {
  return { ...state, sort: dir ? { col, dir } : null };
}

/** The state with a column's filter set to the values kept, or lifted when
 *  `kept` is null — or names every value in `all`, when `all` is given
 *  (nothing is filtered then). */
export function withFilter(state: SheetState, col: string, kept: readonly string[] | null, all: readonly string[] = []): SheetState {
  const filters = { ...state.filters };
  const keptSet = kept ? new Set(kept) : null;
  if (!keptSet || (all.length > 0 && all.every((t) => keptSet.has(t)))) delete filters[col];
  else filters[col] = [...keptSet];
  return { ...state, filters };
}

/** Whether an option matches what was typed in the list's search. */
export function optionMatches(text: string, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return !needle || text.toLowerCase().includes(needle);
}

/** The wording of a value in the list: a blank is named. */
export const BLANK_LABEL = "(Blanks)";
export const optionLabel = (text: string) => (text === "" ? BLANK_LABEL : text);

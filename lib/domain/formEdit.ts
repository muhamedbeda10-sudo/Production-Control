// A saved form changed in place: the person has the form open beside the
// chat and asks the assistant to change it — a label, a colour, a frame, a
// merged title, a column's width, a row more or a column less — and the
// workbook itself is rewritten, its earlier state kept so the change can be
// undone. Pure: what one change may hold and whether it is well formed, a
// colour as the workbook keeps it, and how a block of cells and a formula's
// references move when rows or columns are put in or taken out. The
// workbook's own rewriting is lib/server/ai/formEdit.ts.

import { cellAt, cellRef, rangeAt, type RangeAt } from "./sheetTemplate";
import { columnLetter } from "./sheetStyle";

export const FORM_EDIT_LIMITS = {
  /** Earlier states of one form that are kept, to undo. */
  versions: 8,
  /** Cells written, ranges dressed, blocks merged or parted, sizes set — in one change. */
  cells: 300,
  styles: 100,
  merges: 60,
  sizes: 100,
  /** Rows or columns put in or taken out at once. */
  shift: 200,
  /** Cells one dressed range may cover. */
  rangeCells: 5000,
  text: 1000,
  formula: 500,
  note: 300,
} as const;

export const FORM_BORDERS = ["none", "thin", "medium", "thick", "dotted", "dashed", "double"] as const;
export type FormBorder = (typeof FORM_BORDERS)[number];
/** Which sides of a range a frame goes on: every cell's four sides, the
 *  range's outline alone, or one side of the range. */
export const FORM_EDGES = ["all", "outline", "top", "bottom", "left", "right"] as const;
export type FormEdges = (typeof FORM_EDGES)[number];

/** One cell written: a text, a figure or a day as text, nothing (null), or a formula. */
export interface FormCellEdit {
  cell: string;
  value?: string | null;
  /** A formula, with or without its "=". */
  formula?: string;
  sheet?: string;
}

/** How a range of cells is dressed — only what is given changes. */
export interface FormStyleEdit {
  range: string;
  sheet?: string;
  /** "#RRGGBB"; null takes the fill off. */
  fill?: string | null;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  wrap?: boolean;
  border?: FormBorder;
  borderColor?: string;
  edges?: FormEdges;
  numFmt?: string;
}

/** A column's width (in characters) or a row's height (in points), shown or hidden. */
export interface FormSizeEdit {
  column?: string;
  row?: number;
  width?: number;
  height?: number;
  hidden?: boolean;
  sheet?: string;
}

export interface FormEdit {
  /** The sheet everything is on when it names none — the first when left out. */
  sheet?: string;
  insertRows?: { before: number; count: number };
  deleteRows?: { from: number; count: number };
  insertColumns?: { before: string; count: number };
  deleteColumns?: { from: string; count: number };
  unmerge?: string[];
  merge?: string[];
  cells?: FormCellEdit[];
  styles?: FormStyleEdit[];
  sizes?: FormSizeEdit[];
  /** What the change does, in a few words — kept with the state it replaced. */
  note: string;
}

/** Rows or columns put in (count > 0, before `at`) or taken out (count < 0, from `at`). */
export interface Shift {
  axis: "row" | "col";
  at: number;
  count: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** What a style change may set on a range. */
const DRESS = ["fill", "color", "bold", "italic", "underline", "size", "align", "valign", "wrap", "border", "numFmt"] as const;

/** A screen's colour ("#1A8150") as a workbook keeps it ("FF1A8150") — null for anything else. */
export function argbOf(color: unknown): string | null {
  return typeof color === "string" && HEX.test(color.trim()) ? `FF${color.trim().slice(1).toUpperCase()}` : null;
}

/** A column as it is named ("C", "ab") as its place (3, 28) — null for anything else. */
export function columnAt(letters: unknown): number | null {
  if (typeof letters !== "string" || !/^[A-Za-z]{1,3}$/.test(letters.trim())) return null;
  return cellAt(`${letters.trim()}1`)?.col ?? null;
}

/** Whether two blocks of cells share a cell. */
export const overlaps = (a: RangeAt, b: RangeAt): boolean => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;

/** The rows or columns one change puts in or takes out — null for none. */
export function shiftOf(e: FormEdit): Shift | null {
  if (e.insertRows) return { axis: "row", at: e.insertRows.before, count: e.insertRows.count };
  if (e.deleteRows) return { axis: "row", at: e.deleteRows.from, count: -e.deleteRows.count };
  if (e.insertColumns) return { axis: "col", at: columnAt(e.insertColumns.before) ?? 0, count: e.insertColumns.count };
  if (e.deleteColumns) return { axis: "col", at: columnAt(e.deleteColumns.from) ?? 0, count: -e.deleteColumns.count };
  return null;
}

/** What is wrong with a change as it is asked, or null. */
export function formEditProblem(e: FormEdit): string | null {
  const shifts = [e.insertRows, e.deleteRows, e.insertColumns, e.deleteColumns].filter(Boolean).length;
  if (shifts > 1) return "One change puts in or takes out rows OR columns, once — make the second in another call (its addresses are then the sheet's new ones).";
  if ((e.insertColumns && columnAt(e.insertColumns.before) === null) || (e.deleteColumns && columnAt(e.deleteColumns.from) === null)) return "Name a column by its letter (C).";
  const lists = (e.unmerge?.length ?? 0) + (e.merge?.length ?? 0) + (e.cells?.length ?? 0) + (e.styles?.length ?? 0) + (e.sizes?.length ?? 0);
  if (shifts === 0 && lists === 0) return "Give at least one change: cells, styles, merge, unmerge, sizes, or rows or columns to put in or take out.";
  for (const r of [...(e.unmerge ?? []), ...(e.merge ?? [])]) {
    const at = rangeAt(r);
    if (!at) return `"${r}" is not a range of cells (A1:D1).`;
    if (at.top === at.bottom && at.left === at.right) return `"${r}" is one cell — a merged block is a range (A1:D1).`;
  }
  const merges = (e.merge ?? []).map((r) => rangeAt(r)!);
  for (let a = 0; a < merges.length; a++) for (let b = a + 1; b < merges.length; b++) {
    if (overlaps(merges[a], merges[b])) return `The blocks to merge overlap: ${e.merge![a]} and ${e.merge![b]}.`;
  }
  for (const c of e.cells ?? []) {
    if (!cellAt(c.cell)) return `"${c.cell}" is not a cell (B4).`;
    if ((c.value === undefined) === (c.formula === undefined)) return `${c.cell}: give its value (a text, or null to empty it) or its formula — one of them.`;
    if (c.formula !== undefined && !c.formula.replace(/^=/, "").trim()) return `${c.cell}: the formula is empty.`;
  }
  for (const s of e.styles ?? []) {
    const at = rangeAt(s.range);
    if (!at) return `"${s.range}" is not a cell or a range (A7:G7).`;
    if ((at.bottom - at.top + 1) * (at.right - at.left + 1) > FORM_EDIT_LIMITS.rangeCells) return `${s.range} is more than ${FORM_EDIT_LIMITS.rangeCells} cells — dress the part of the form that is used.`;
    for (const [name, v] of [["fill", s.fill], ["color", s.color], ["borderColor", s.borderColor]] as const) {
      if (v !== undefined && v !== null && !argbOf(v)) return `${s.range}: ${name} is a colour as #RRGGBB (#1A8150).`;
    }
    if ((s.borderColor !== undefined || s.edges !== undefined) && s.border === undefined) return `${s.range}: say which line the frame is (border) with its colour or its sides.`;
    if (!DRESS.some((k) => s[k] !== undefined)) return `${s.range}: say what changes — fill, color, bold, size, align, wrap, border, numFmt …`;
  }
  for (const z of e.sizes ?? []) {
    if ((z.column === undefined) === (z.row === undefined)) return "A size names a column (its letter) or a row (its number) — one of them.";
    if (z.column !== undefined && columnAt(z.column) === null) return `"${z.column}" is not a column (C).`;
    if (z.column !== undefined && z.height !== undefined) return `Column ${z.column}: a column has a width, not a height.`;
    if (z.row !== undefined && z.width !== undefined) return `Row ${z.row}: a row has a height, not a width.`;
    if (z.width === undefined && z.height === undefined && z.hidden === undefined) return `${z.column ?? `Row ${z.row}`}: give its width or height, or hidden.`;
  }
  return null;
}

/** Where one row or column lands after a shift — null when it was taken out. */
export function shiftIndex(n: number, s: Shift): number | null {
  if (s.count >= 0) return n >= s.at ? n + s.count : n;
  const end = s.at - s.count - 1;
  if (n < s.at) return n;
  return n > end ? n + s.count : null;
}

/** A block of cells after a shift: moved when it lies after the place, grown
 *  when rows or columns are put inside it, shrunk when some of its own are
 *  taken out — null when all of it is. */
export function shiftRange(r: RangeAt, s: Shift): RangeAt | null {
  const lo = s.axis === "row" ? r.top : r.left;
  const hi = s.axis === "row" ? r.bottom : r.right;
  let from: number;
  let to: number;
  if (s.count >= 0) {
    from = s.at <= lo ? lo + s.count : lo;
    to = s.at <= hi ? hi + s.count : hi;
  } else {
    const n = -s.count;
    const end = s.at + n - 1;
    if (hi < s.at) return r;
    if (lo >= s.at && hi <= end) return null;
    from = lo < s.at ? lo : lo > end ? lo - n : s.at;
    to = hi > end ? hi - n : s.at - 1;
  }
  return s.axis === "row" ? { ...r, top: from, bottom: to } : { ...r, left: from, right: to };
}

/** A range as it is named, after a shift ("C3:C6" → "C3:C8") — null when it was taken out. */
export function shiftRef(ref: string, s: Shift): string | null {
  const at = rangeAt(ref.replace(/\$/g, ""));
  if (!at) return ref;
  const moved = shiftRange(at, s);
  if (!moved) return null;
  return moved.top === moved.bottom && moved.left === moved.right && !ref.includes(":") ? cellRef(moved.top, moved.left) : `${cellRef(moved.top, moved.left)}:${cellRef(moved.bottom, moved.right)}`;
}

/** A band of whole rows or columns as a sheet names it ("1:2", "$A:$B" — its
 *  print titles) after a shift along its own axis; a shift along the other
 *  leaves it; none when it was taken out. */
export function shiftBand(band: unknown, s: Shift, axis: Shift["axis"]): string | undefined {
  if (typeof band !== "string" || !band) return undefined;
  if (s.axis !== axis) return band;
  const m = /^\$?([A-Za-z]{1,3}|\d+):\$?([A-Za-z]{1,3}|\d+)$/.exec(band.trim());
  const at = (v: string) => (axis === "row" ? Number(v) : columnAt(v));
  const from = m ? at(m[1]) : null;
  const to = m ? at(m[2]) : null;
  if (!from || !to) return band;
  const moved = shiftRange(axis === "row" ? { top: from, bottom: to, left: 1, right: 1 } : { left: from, right: to, top: 1, bottom: 1 }, s);
  if (!moved) return undefined;
  return axis === "row" ? `${moved.top}:${moved.bottom}` : `${columnLetter(moved.left)}:${columnLetter(moved.right)}`;
}

const REF = /^(?:(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!)?(?:(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7}))?|(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})|(\$?)(\d{1,7}):(\$?)(\d{1,7}))(?![\w(!.])/;

/** A formula with its references moved for a shift on one sheet: the
 *  references to that sheet — the plain ones when the formula lives on it
 *  (`own`), the ones that name it from anywhere — follow their cells; one
 *  whose cells were all taken out reads #REF!. Texts in quotes, function
 *  names and other sheets' cells are left as they are. */
export function shiftFormula(formula: string, s: Shift, o: { own: boolean; sheet: string }): string {
  let out = "";
  let i = 0;
  const target = o.sheet.trim().toLowerCase();
  while (i < formula.length) {
    const ch = formula[i];
    if (ch === '"') {
      // a text: to its closing quote, a doubled one inside it
      let j = i + 1;
      while (j < formula.length && (formula[j] !== '"' || formula[j + 1] === '"')) j += formula[j] === '"' ? 2 : 1;
      out += formula.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const m = /[\w$.']/.test(ch) && !/[\w.$]/.test(formula[i - 1] ?? "") ? REF.exec(formula.slice(i)) : null;
    if (!m) {
      // a word that is no reference (a function's name, a number) goes whole
      const word = /^[\w.$]+/.exec(formula.slice(i));
      const step = word && !/[\w.$]/.test(formula[i - 1] ?? "") ? word[0].length : 1;
      out += formula.slice(i, i + step);
      i += step;
      continue;
    }
    const named = m[1]?.replace(/''/g, "'") ?? m[2];
    const prefix = m[0].includes("!") ? m[0].slice(0, m[0].indexOf("!") + 1) : "";
    const mine = named === undefined ? o.own : named.trim().toLowerCase() === target;
    i += m[0].length;
    if (!mine) {
      out += m[0];
      continue;
    }
    const col = (letters: string) => columnAt(letters)!;
    if (m[4] !== undefined) {
      // a cell or a range of cells
      const a = { row: Number(m[6]), col: col(m[4]) };
      const b = m[8] !== undefined ? { row: Number(m[10]), col: col(m[8]) } : a;
      const moved = shiftRange({ top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row), left: Math.min(a.col, b.col), right: Math.max(a.col, b.col) }, s);
      if (!moved) out += `${prefix}#REF!`;
      else {
        const first = `${m[3]}${columnLetter(moved.left)}${m[5]}${moved.top}`;
        out += m[8] !== undefined ? `${prefix}${first}:${m[7]}${columnLetter(moved.right)}${m[9]}${moved.bottom}` : `${prefix}${first}`;
      }
    } else if (m[12] !== undefined) {
      // whole columns (C:E)
      const moved = s.axis === "col" ? shiftRange({ top: 1, bottom: 1, left: Math.min(col(m[12]), col(m[14])), right: Math.max(col(m[12]), col(m[14])) }, s) : undefined;
      out += moved === undefined ? m[0] : moved ? `${prefix}${m[11]}${columnLetter(moved.left)}:${m[13]}${columnLetter(moved.right)}` : `${prefix}#REF!`;
    } else {
      // whole rows (3:9)
      const moved = s.axis === "row" ? shiftRange({ left: 1, right: 1, top: Math.min(Number(m[16]), Number(m[18])), bottom: Math.max(Number(m[16]), Number(m[18])) }, s) : undefined;
      out += moved === undefined ? m[0] : moved ? `${prefix}${m[15]}${moved.top}:${m[17]}${moved.bottom}` : `${prefix}#REF!`;
    }
  }
  return out;
}

/** What a change did, in a line for its history and for the answer. */
export function formEditNote(note: string): string {
  return note.replace(/\s+/g, " ").trim().slice(0, FORM_EDIT_LIMITS.note);
}

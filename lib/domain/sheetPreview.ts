// The uploaded workbook as Excel shows it — its sheets, cells and merged
// ranges — for the daily report's popup to draw beside the lines read off it
// (components/SheetPreview.tsx): the person checks a line against the sheet
// without leaving the popup. Read in the browser, from the file already
// picked: nothing is uploaded again. Pure — the workbook comes in as SheetJS
// gives it (lib/domain/sheetPreview.test.ts).

/** At most this much of a sheet is drawn — a day's report is a few hundred rows. */
export const PREVIEW_MAX_ROWS = 5000;
export const PREVIEW_MAX_COLS = 200;
/** A row's height and the two heads' sizes, in px — the grid is drawn by these. */
export const PREVIEW_ROW_H = 26;
export const PREVIEW_HEAD_H = 24;
export const PREVIEW_ROWHEAD_W = 44;

/** A cell as it reads on the sheet; `n`: a number (drawn to the right). */
export interface PreviewCell { t: string; n?: true }
/** A merged range: its first cell, and how far it reaches. */
export interface PreviewMerge { r: number; c: number; rows: number; cols: number }
export interface PreviewSheet {
  name: string;
  /** Hidden in Excel — shown here all the same (the app reads it too). */
  hidden: boolean;
  /** How much is drawn: from A1 to the last cell with something in it. */
  rows: number;
  cols: number;
  /** The sheet holds more than is drawn. */
  cut: boolean;
  /** [row][column], only the cells with something in them. */
  cells: (PreviewCell | undefined)[][];
  merges: PreviewMerge[];
  /** Each column's width (px) and where it starts — one longer than `cols`. */
  widths: number[];
  starts: number[];
}

/** A cell and a workbook as SheetJS gives them — only what is read here. */
interface RawCell { t?: string; v?: unknown; w?: string }
interface RawRange { s: { r: number; c: number }; e: { r: number; c: number } }
export type RawSheet = Record<string, unknown>;
export interface RawBook {
  SheetNames: string[];
  Sheets: Record<string, RawSheet | undefined>;
  Workbook?: { Sheets?: ({ Hidden?: number } | undefined)[] };
}

/** "B12" → row 11, column 1; null when it is no cell address. */
export function decodeAddr(a: string): { r: number; c: number } | null {
  let i = 0, c = 0;
  for (; i < a.length; i++) {
    const k = a.charCodeAt(i);
    if (k < 65 || k > 90) break;
    c = c * 26 + (k - 64);
  }
  if (i === 0 || i === a.length) return null;
  let r = 0;
  for (; i < a.length; i++) {
    const k = a.charCodeAt(i);
    if (k < 48 || k > 57) return null;
    r = r * 10 + (k - 48);
  }
  return r > 0 ? { r: r - 1, c: c - 1 } : null;
}

/** The last cell of a range ("A1:K40" → K40). */
function rangeEnd(ref: unknown): { r: number; c: number } | null {
  if (typeof ref !== "string") return null;
  return decodeAddr(ref.slice(ref.indexOf(":") + 1).replace(/\$/g, ""));
}

const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** A cell's text as Excel shows it: its formatted text when the file carries one. */
export function previewText(cell: RawCell): PreviewCell | undefined {
  const { t, v, w } = cell;
  if (t === "z" || v === undefined || v === null) return undefined;
  if (t === "n" && typeof v === "number") {
    const s = typeof w === "string" && w.trim() ? w.trim() : String(Number(v.toPrecision(12)));
    return { t: s, n: true };
  }
  if (v instanceof Date) {
    const s = typeof w === "string" && w.trim() ? w.trim() : Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
    return s ? { t: s, n: true } : undefined;
  }
  if (t === "b") return { t: v ? "TRUE" : "FALSE" };
  if (t === "e") return { t: typeof w === "string" && w ? w : "#ERROR" };
  const s = oneLine(typeof w === "string" && w ? w : String(v));
  return s ? { t: s } : undefined;
}

/** A column's width for its longest text, within reason. */
const widthOf = (chars: number) => Math.round(Math.min(Math.max(chars, 4), 38) * 8.4 + 18);

/** One sheet, from A1 to its last cell with something in it (within the limits). */
export function previewSheet(name: string, ws: RawSheet | undefined, hidden = false, maxRows = PREVIEW_MAX_ROWS, maxCols = PREVIEW_MAX_COLS): PreviewSheet {
  const cells: (PreviewCell | undefined)[][] = [];
  let lastR = -1, lastC = -1, beyond = false;
  const src = ws ?? {};
  for (const addr in src) {
    if (addr.charCodeAt(0) === 33) continue; // "!ref", "!merges" …
    const at = decodeAddr(addr);
    if (!at) continue;
    const cell = previewText(src[addr] as RawCell);
    if (!cell) continue;
    if (at.r >= maxRows || at.c >= maxCols) { beyond = true; continue; }
    (cells[at.r] ??= [])[at.c] = cell;
    if (at.r > lastR) lastR = at.r;
    if (at.c > lastC) lastC = at.c;
  }
  // a merged range with something in it reaches as far as it is drawn
  const merges: PreviewMerge[] = [];
  for (const m of (Array.isArray(src["!merges"]) ? src["!merges"] : []) as RawRange[]) {
    if (!m?.s || !m.e || m.s.r >= maxRows || m.s.c >= maxCols || !cells[m.s.r]?.[m.s.c]) continue;
    const rows = Math.min(m.e.r, maxRows - 1) - m.s.r + 1;
    const cols = Math.min(m.e.c, maxCols - 1) - m.s.c + 1;
    if (rows < 1 || cols < 1 || (rows === 1 && cols === 1)) continue;
    merges.push({ r: m.s.r, c: m.s.c, rows, cols });
    lastR = Math.max(lastR, m.s.r + rows - 1);
    lastC = Math.max(lastC, m.s.c + cols - 1);
  }
  const rows = lastR + 1, cols = lastC + 1;
  // the file was read up to the limit (its own range says how far it goes): rows may follow the last one drawn
  const full = rangeEnd(src["!fullref"]);
  if (full && full.r >= maxRows && lastR >= maxRows - 25) beyond = true;

  // a column is as wide as its longest text — a merged heading does not widen its first column,
  // nor does what a file keeps in the cells under a merged range (they are not drawn)
  const across = new Set<number>();
  for (const m of merges) {
    for (let r = m.r; r < m.r + m.rows; r++) for (let c = m.c; c < m.c + m.cols; c++) if (m.cols > 1 || r !== m.r) across.add(r * cols + c);
  }
  const chars: number[] = new Array(cols).fill(0);
  for (let r = 0; r < rows; r++) {
    const row = cells[r];
    if (!row) continue;
    for (let c = 0; c < cols; c++) {
      const cell = row[c];
      if (cell && cell.t.length > chars[c] && !across.has(r * cols + c)) chars[c] = cell.t.length;
    }
  }
  const widths = chars.map(widthOf);
  const starts = [0];
  for (const w of widths) starts.push(starts[starts.length - 1] + w);
  return { name, hidden, rows, cols, cut: beyond, cells, merges, widths, starts };
}

/** Every sheet of the workbook, in its tabs' order. */
export function previewBook(wb: RawBook, maxRows = PREVIEW_MAX_ROWS, maxCols = PREVIEW_MAX_COLS): PreviewSheet[] {
  return wb.SheetNames.map((name, i) => previewSheet(name, wb.Sheets[name], !!wb.Workbook?.Sheets?.[i]?.Hidden, maxRows, maxCols));
}

// ------------------------------------------------------------ what is drawn

export interface PreviewWindow { r0: number; r1: number; c0: number; c1: number }

/** The rows and columns in view (and a few around them): [r0, r1) × [c0, c1). */
export function previewWindow(s: Pick<PreviewSheet, "rows" | "cols" | "starts">, scrollTop: number, scrollLeft: number, height: number, width: number, over = 6): PreviewWindow {
  const r0 = Math.max(0, Math.floor(scrollTop / PREVIEW_ROW_H) - over);
  const r1 = Math.min(s.rows, Math.ceil((scrollTop + Math.max(height, PREVIEW_ROW_H)) / PREVIEW_ROW_H) + over);
  // the first column ending after the left edge, the first starting after the right edge
  let lo = 0, hi = s.cols;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (s.starts[mid + 1] <= scrollLeft) lo = mid + 1; else hi = mid; }
  const c0 = Math.max(0, lo - 2);
  let c1 = lo;
  const right = scrollLeft + Math.max(width, 1);
  while (c1 < s.cols && s.starts[c1] < right) c1++;
  return { r0, r1: Math.max(r0, r1), c0, c1: Math.min(s.cols, c1 + 2) };
}

export interface PreviewBox { key: string; r: number; c: number; left: number; top: number; width: number; height: number; cell?: PreviewCell }

/** The cell a merged range covers each cell with (its own index + 1), for the cells of `s`. */
export function previewCover(s: Pick<PreviewSheet, "cols" | "merges">): Map<number, number> {
  const cover = new Map<number, number>();
  s.merges.forEach((m, i) => {
    for (let r = m.r; r < m.r + m.rows; r++) for (let c = m.c; c < m.c + m.cols; c++) cover.set(r * s.cols + c, i + 1);
  });
  return cover;
}

/** The boxes to draw for a window: every cell in it, a merged range once, at its full size. */
export function previewBoxes(s: PreviewSheet, cover: Map<number, number>, w: PreviewWindow): PreviewBox[] {
  const out: PreviewBox[] = [];
  const done = new Set<number>();
  for (let r = w.r0; r < w.r1; r++) {
    const row = s.cells[r];
    for (let c = w.c0; c < w.c1; c++) {
      const mi = cover.get(r * s.cols + c);
      if (mi) {
        if (done.has(mi)) continue;
        done.add(mi);
        const m = s.merges[mi - 1];
        out.push({ key: `m${mi}`, r: m.r, c: m.c, left: s.starts[m.c], top: m.r * PREVIEW_ROW_H, width: s.starts[m.c + m.cols] - s.starts[m.c], height: m.rows * PREVIEW_ROW_H, cell: s.cells[m.r]?.[m.c] });
        continue;
      }
      out.push({ key: `${r}:${c}`, r, c, left: s.starts[c], top: r * PREVIEW_ROW_H, width: s.widths[c], height: PREVIEW_ROW_H, cell: row?.[c] });
    }
  }
  return out;
}

/** The cells holding the words typed in the search, top to bottom — at most `max`. */
export function previewFind(s: Pick<PreviewSheet, "cells" | "rows">, query: string, max = 500): { r: number; c: number }[] {
  const q = query.trim().toLowerCase();
  const out: { r: number; c: number }[] = [];
  if (!q) return out;
  for (let r = 0; r < s.rows && out.length < max; r++) {
    const row = s.cells[r];
    if (!row) continue;
    for (let c = 0; c < row.length && out.length < max; c++) if (row[c]?.t.toLowerCase().includes(q)) out.push({ r, c });
  }
  return out;
}

/** The sheet a line was read from, by its name — as written, or the same but for case and spaces. */
export function previewSheetIndex(sheets: readonly Pick<PreviewSheet, "name">[], name: string): number {
  const exact = sheets.findIndex((s) => s.name === name);
  if (exact >= 0) return exact;
  const norm = (x: string) => x.replace(/\s+/g, " ").trim().toLowerCase();
  return name.trim() ? sheets.findIndex((s) => norm(s.name) === norm(name)) : -1;
}

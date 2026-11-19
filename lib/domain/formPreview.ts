// A saved report's form as the Reports pane shows it: the workbook drawn as
// it looks — each sheet's cells with their fills, fonts, frames and merged
// blocks, the column widths and row heights, its pictures — so the person
// sees which form a report keeps without downloading it. Pure: the limits, a
// workbook colour as a screen's, a value as its cell shows it, sizes in
// pixels, and a sheet's cells laid out as a table's (who draws which edge,
// which blocks span). The reading of the workbook itself is
// lib/server/ai/formPreview.ts.

import { isDateFormat } from "./sheetTemplate";
import { THEME_COLORS, tinted } from "./sheetLook";

export const FORM_PREVIEW_LIMITS = {
  /** Sheets drawn, and of each its first rows and columns. */
  sheets: 10,
  rows: 200,
  columns: 60,
  /** Characters of one cell. */
  text: 400,
  /** Pictures of one sheet, and what they may weigh together. */
  images: 6,
  imageBytes: 600_000,
} as const;

/** One drawn edge of a cell: its width in pixels, its line and its colour ("#1F2937"). */
export interface PreviewBorder {
  w: 1 | 2 | 3;
  line: "solid" | "dashed" | "dotted" | "double";
  ink: string;
}

/** A cell as the workbook dresses it — before the sheet is laid out. Its
 *  edges are the workbook's own sides (left is left, whichever way it reads). */
export interface RawCell {
  text: string;
  /** A figure or a date: it sits at the far side unless aligned, and never runs over its neighbours. */
  figure?: boolean;
  fill?: string;
  ink?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** The font's size in points. */
  size?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  wrap?: boolean;
  top?: PreviewBorder;
  right?: PreviewBorder;
  bottom?: PreviewBorder;
  left?: PreviewBorder;
}

/** How a drawn cell looks. An edge: a line, `null` for none (not even the
 *  sheet's grid), left out for the grid's own. A cell draws the edge at its
 *  end and under it; the first row and column draw the sheet's outer edges too. */
export interface PreviewStyle {
  fill?: string;
  ink?: string;
  bold?: true;
  italic?: true;
  underline?: true;
  size?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  wrap?: true;
  end?: PreviewBorder | null;
  bottom?: PreviewBorder | null;
  top?: PreviewBorder | null;
  start?: PreviewBorder | null;
}

/** One drawn cell: its place among the rows and columns shown (from 0), the
 *  block it spans, and its style's place in the sheet's list. */
export interface PreviewCell {
  row: number;
  col: number;
  text: string;
  rowSpan?: number;
  colSpan?: number;
  style?: number;
}

/** A picture over the sheet: its corner from the sheet's start, in pixels. */
export interface PreviewImage {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PreviewSheet {
  name: string;
  /** A right-to-left sheet: column A is on the right. */
  rtl: boolean;
  /** Each shown column's width and row's height, in pixels. */
  widths: number[];
  heights: number[];
  cells: PreviewCell[];
  styles: PreviewStyle[];
  images: PreviewImage[];
  /** The sheet runs past the rows or columns drawn. */
  cut: boolean;
}

export interface FormPreview {
  name: string;
  sheets: PreviewSheet[];
  /** Sheets past the ones drawn. */
  moreSheets: number;
  /** What a filled copy cannot carry (charts, pivot tables, macros) — not drawn either. */
  lost: string[];
}

/** Excel's old 56-colour palette, by the index a cell names (an .xls saved as .xlsx keeps them). */
const INDEXED = [
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF",
  "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF",
  "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
];

/** The workbook's own theme colours read off its theme part, in the order a
 *  cell names them (light 1, dark 1, light 2, dark 2, accents 1–6) — Office's
 *  default where the part is missing or does not read. */
export function themeColors(xml: string | undefined): readonly string[] {
  if (!xml) return THEME_COLORS;
  const one = (tag: string) => {
    const m = new RegExp(`<a:${tag}>\\s*<a:(?:srgbClr\\s+val|sysClr\\b[^>]*?\\blastClr)="([0-9A-Fa-f]{6})"`).exec(xml);
    return m ? m[1].toUpperCase() : null;
  };
  const read = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map(one);
  return read.map((c, i) => c ?? THEME_COLORS[i]);
}

/** A workbook colour as a screen's ("#1A8150") — a plain one, a theme's with
 *  its tint, or one of the old palette; undefined for the automatic one. */
export function excelColor(c: { argb?: unknown; theme?: unknown; tint?: unknown; indexed?: unknown } | undefined | null, theme: readonly string[] = THEME_COLORS): string | undefined {
  if (!c) return undefined;
  if (typeof c.argb === "string" && /^[0-9a-f]{8}$/i.test(c.argb)) return `#${c.argb.slice(2).toUpperCase()}`;
  if (typeof c.argb === "string" && /^[0-9a-f]{6}$/i.test(c.argb)) return `#${c.argb.toUpperCase()}`;
  if (typeof c.theme === "number" && theme[c.theme]) return `#${tinted(theme[c.theme], typeof c.tint === "number" && Number.isFinite(c.tint) ? c.tint : 0)}`;
  if (typeof c.indexed === "number" && INDEXED[c.indexed]) return `#${INDEXED[c.indexed]}`;
  return undefined;
}

/** A border as the workbook names it ("thin", "mediumDashed", "double") drawn
 *  on a screen, in its colour — black for the automatic one. */
export function previewBorder(style: unknown, ink: string | undefined): PreviewBorder | undefined {
  if (typeof style !== "string" || !style || style === "none") return undefined;
  const heavy = /^(medium|thick)/.test(style) || style === "slantDashDot";
  const line = style === "double" ? "double" : /dot/i.test(style) && !/dash/i.test(style) ? "dotted" : /dash/i.test(style) ? "dashed" : "solid";
  return { w: line === "double" || style === "thick" ? 3 : heavy ? 2 : 1, line, ink: ink ?? "#000000" };
}

/** A column's width (in characters, as the sheet keeps it) and a row's
 *  height (in points) in pixels — the sheet's default where it keeps none. */
export const columnPx = (width: number | undefined, fallback = 8.43) => Math.round(Math.max(0, Math.min(255, width && width > 0 ? width : fallback)) * 7 + 5);
export const rowPx = (height: number | undefined, fallback = 15) => Math.round((Math.max(0, Math.min(409, height && height > 0 ? height : fallback)) * 4) / 3);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** A value as its cell shows it, near enough to read the form by: a day as a
 *  day, a share in per cent, a figure with the decimals and the thousands its
 *  format asks for. */
export function previewText(v: unknown, numFmt?: string): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    const day = `${v.getUTCDate()} ${MONTHS[v.getUTCMonth()]} ${v.getUTCFullYear()}`;
    const time = `${two(v.getUTCHours())}:${two(v.getUTCMinutes())}`;
    const bare = (numFmt ?? "").replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
    // a time of day alone (h:mm), a day alone, or both
    if (/h/i.test(bare) && !/[dy]/i.test(bare)) return time;
    return /h/i.test(bare) && time !== "00:00" ? `${day} ${time}` : day;
  }
  if (typeof v !== "number" || !Number.isFinite(v)) return "";
  const fmt = (numFmt ?? "").split(";")[0];
  if (!fmt || /^general$/i.test(fmt.trim()) || fmt === "@" || isDateFormat(fmt)) return String(Number(v.toPrecision(11)));
  const bare = fmt.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  const percent = bare.includes("%");
  const decimals = Math.min(10, /\.([0#?]+)/.exec(bare)?.[1].length ?? 0);
  const { head, tail } = formatWords(fmt);
  return head + (percent ? v * 100 : v).toLocaleString("en", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: bare.includes(",") }) + (percent ? "%" : "") + tail;
}

/** The words a number format writes round its figure — a unit in quotes
 *  (0.0" kg"), a currency ("EGP" #,##0, $#,##0, [$€-407]) — before and after it. */
function formatWords(fmt: string): { head: string; tail: string } {
  let head = "";
  let tail = "";
  let digits = false;
  for (const m of fmt.matchAll(/"([^"]*)"|\\(.)|\[\$([^\]-]*)[^\]]*\]|\[[^\]]*\]|[_*].|([0#?]+)|([$€£¥ ])|./g)) {
    if (m[4] !== undefined) {
      digits = true;
      tail = "";
      continue;
    }
    const word = m[1] ?? m[2] ?? m[3] ?? m[5];
    if (word === undefined) continue;
    if (digits) tail += word;
    else head += word;
  }
  return { head: head.trimStart(), tail: tail.trimEnd() };
}

/** What a cell holds as it shows it, whatever shape the workbook keeps it
 *  in: a formula's kept result, a rich text's or a link's words, an error's
 *  name — a text, a figure, a day, a tick, or nothing. */
export function shownValue(v: unknown): unknown {
  if (!v || typeof v !== "object" || v instanceof Date) return v;
  const words = (rich: unknown) => (Array.isArray(rich) ? rich.map((r: { text?: unknown }) => (typeof r?.text === "string" ? r.text : "")).join("") : null);
  const o = v as { richText?: unknown; text?: unknown; result?: unknown; error?: unknown; formula?: unknown; sharedFormula?: unknown };
  const rich = words(o.richText);
  if (rich !== null) return rich;
  if (o.formula !== undefined || o.sharedFormula !== undefined) return shownValue(o.result);
  if (o.error !== undefined) return String(o.error);
  if (o.text !== undefined) return shownValue(o.text) ?? "";
  return "";
}

/** A block of merged cells among the rows and columns shown (from 0, both ends in). */
export interface PreviewMerge {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** A sheet's cells laid out as a table draws them. Every edge between two
 *  cells is drawn once — by the cell before it, as its end or its bottom —
 *  taking the frame either cell gives it, else the sheet's grid where the
 *  sheet shows one and neither cell is filled. A merged block is one cell;
 *  and a text longer than its cell runs over the empty cells after it —
 *  unframed, on the same paper or fill — as the sheet shows it. Only the cells that hold or draw
 *  something are listed. */
export function layoutSheet(i: { rows: number; cols: number; rtl: boolean; grid: boolean; at: (row: number, col: number) => RawCell | undefined; merges: readonly PreviewMerge[]; widths: readonly number[] }): { cells: PreviewCell[]; styles: PreviewStyle[] } {
  const { rows, cols, at } = i;
  // the workbook's own sides at a cell's start and end, as the sheet reads
  const startSide = i.rtl ? "right" : "left";
  const endSide = i.rtl ? "left" : "right";
  const inside = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < cols;
  const raw = (r: number, c: number) => (inside(r, c) ? at(r, c) : undefined);

  // each merged block by its first cell, and the cells it covers
  const blockAt = new Map<number, PreviewMerge>();
  const covered = new Set<number>();
  const key = (r: number, c: number) => r * cols + c;
  for (const m of i.merges) {
    const b = { top: Math.max(0, m.top), left: Math.max(0, m.left), bottom: Math.min(rows - 1, m.bottom), right: Math.min(cols - 1, m.right) };
    if (b.top > b.bottom || b.left > b.right || (b.top === b.bottom && b.left === b.right)) continue;
    blockAt.set(key(b.top, b.left), b);
    for (let r = b.top; r <= b.bottom; r++) for (let c = b.left; c <= b.right; c++) if (r !== b.top || c !== b.left) covered.add(key(r, c));
  }
  const merged = (r: number, c: number) => covered.has(key(r, c)) || blockAt.has(key(r, c));
  /** An empty cell a text may run over: nothing in it, no frame, and the paper (or the fill) the text's own cell has. */
  const open = (cell: RawCell | undefined, fill: string | undefined) => (cell ? !cell.text && !cell.top && !cell.right && !cell.bottom && !cell.left && cell.fill === fill : fill === undefined);

  /** The edge between two cells (the second may be outside the sheet). */
  const edge = (own: PreviewBorder | undefined, other: PreviewBorder | undefined, a: RawCell | undefined, b: RawCell | undefined): PreviewBorder | null | undefined =>
    own ?? other ?? (i.grid && !a?.fill && !b?.fill ? undefined : null);

  const styles: PreviewStyle[] = [];
  const styleKey = new Map<string, number>();
  const cells: PreviewCell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (covered.has(key(r, c))) continue;
      const cell = raw(r, c);
      let block = blockAt.get(key(r, c)) ?? { top: r, left: c, bottom: r, right: c };
      // a long text over the empty cells after it
      if (cell?.text && block.right === c && block.bottom === r && !cell.wrap && !cell.figure && !cell.bottom && !raw(r + 1, c)?.top && (cell.align ?? startSide) === startSide) {
        const need = cell.text.length * (cell.size ?? 11) * 0.75 + 8;
        let have = i.widths[c] ?? 0;
        let last = c;
        while (have < need && last + 1 < cols && !merged(r, last + 1) && open(raw(r, last + 1), cell.fill) && !raw(r + 1, last + 1)?.top && !raw(r, last)?.[endSide]) {
          last++;
          have += i.widths[last] ?? 0;
        }
        if (last > c) block = { ...block, right: last };
      }
      const endCell = raw(block.top, block.right);
      const lowCell = raw(block.bottom, block.left);
      const style: PreviewStyle = {
        ...(cell?.fill && { fill: cell.fill }),
        ...(cell?.ink && { ink: cell.ink }),
        ...(cell?.bold && { bold: true as const }),
        ...(cell?.italic && { italic: true as const }),
        ...(cell?.underline && { underline: true as const }),
        ...(cell?.size && cell.size !== 11 && { size: cell.size }),
        ...(cell?.align ? { align: cell.align } : cell?.figure && cell.text ? { align: i.rtl ? ("left" as const) : ("right" as const) } : {}),
        ...(cell?.valign && cell.valign !== "bottom" && { valign: cell.valign }),
        ...(cell?.wrap && { wrap: true as const }),
      };
      const end = edge(endCell?.[endSide], raw(block.top, block.right + 1)?.[startSide], endCell ?? cell, raw(block.top, block.right + 1));
      const bottom = edge(lowCell?.bottom, raw(block.bottom + 1, block.left)?.top, lowCell ?? cell, raw(block.bottom + 1, block.left));
      if (end !== undefined) style.end = end;
      if (bottom !== undefined) style.bottom = bottom;
      if (r === 0) {
        const top = edge(cell?.top, undefined, cell, undefined);
        if (top !== undefined) style.top = top;
      }
      if (c === 0) {
        const start = edge(cell?.[startSide], undefined, cell, undefined);
        if (start !== undefined) style.start = start;
      }
      const spans = block.bottom > r || block.right > c;
      const plain = Object.keys(style).length === 0;
      if (plain && !cell?.text && !spans) continue;
      const out: PreviewCell = { row: r, col: c, text: cell?.text ?? "" };
      if (block.bottom > r) out.rowSpan = block.bottom - r + 1;
      if (block.right > c) out.colSpan = block.right - c + 1;
      if (!plain) {
        const k = JSON.stringify(style);
        let n = styleKey.get(k);
        if (n === undefined) {
          n = styles.push(style) - 1;
          styleKey.set(k, n);
        }
        out.style = n;
      }
      cells.push(out);
      // the cells a text ran over are drawn by it
      if (!blockAt.has(key(r, c))) for (let cc = c + 1; cc <= block.right; cc++) covered.add(key(r, cc));
    }
  }
  return { cells, styles };
}

/** One place of a drawn row: a cell of the sheet, or an empty one. */
export interface PreviewSlot {
  col: number;
  cell?: PreviewCell;
}

/** A sheet's rows as a table writes them: each row's cells in order, an
 *  empty place where the sheet holds nothing, and no place where a block
 *  from before or above covers it. */
export function previewRows(sheet: Pick<PreviewSheet, "widths" | "heights" | "cells">): PreviewSlot[][] {
  const cols = sheet.widths.length;
  const taken = new Set<number>();
  const at = new Map<number, PreviewCell>();
  for (const cell of sheet.cells) {
    at.set(cell.row * cols + cell.col, cell);
    for (let r = cell.row; r < cell.row + (cell.rowSpan ?? 1); r++) for (let c = cell.col; c < cell.col + (cell.colSpan ?? 1); c++) if (r !== cell.row || c !== cell.col) taken.add(r * cols + c);
  }
  return sheet.heights.map((_, r) => {
    const row: PreviewSlot[] = [];
    for (let c = 0; c < cols; c++) {
      if (taken.has(r * cols + c)) continue;
      const cell = at.get(r * cols + c);
      row.push(cell ? { col: c, cell } : { col: c });
    }
    return row;
  });
}

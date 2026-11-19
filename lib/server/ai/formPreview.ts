import "server-only";
import ExcelJS from "exceljs";
import {
  FORM_PREVIEW_LIMITS, columnPx, excelColor, layoutSheet, previewBorder, previewText, rowPx, shownValue, themeColors,
  type FormPreview, type PreviewImage, type PreviewMerge, type PreviewSheet, type RawCell,
} from "@/lib/domain/formPreview";
import { rangeAt } from "@/lib/domain/sheetTemplate";
import { lostParts, merges as mergesOf } from "@/lib/server/ai/template";

// A kept form drawn for the Reports pane (lib/domain/formPreview.ts): the
// workbook opened, and each of its sheets read cell by cell — what it shows,
// how it is dressed, the merged blocks, the widths and heights, the pictures
// — over its first rows and columns. Hidden sheets, rows and columns are
// left out, as the sheet leaves them out. Nothing is written.

/** How far a sheet is read to find where it ends: rows, and one more than the columns. */
const SCAN = { rows: 4000, columns: 401 } as const;
/** One EMU (a picture's offset in its cell) in pixels. */
const EMU = 9525;
const PICTURE: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg", gif: "image/gif" };

type Color = Parameters<typeof excelColor>[0];

/** What a cell shows: its value — a formula's kept result — in its format. */
function shown(cell: ExcelJS.Cell): { text: string; figure: boolean } {
  const v = shownValue(cell.value);
  const text = previewText(v, cell.numFmt).slice(0, FORM_PREVIEW_LIMITS.text);
  return { text, figure: text !== "" && (typeof v === "number" || v instanceof Date) };
}

function rawOf(cell: ExcelJS.Cell, theme: readonly string[]): RawCell | undefined {
  const s = cell.style ?? {};
  // a cell inside a merged block shows nothing of its own — the block's first cell does — but keeps its own frame
  const { text, figure } = cell.isMerged && cell.master !== cell ? { text: "", figure: false } : shown(cell);
  const out: RawCell = { text, ...(figure && { figure }) };
  const fill = s.fill;
  if (fill?.type === "pattern" && fill.pattern === "solid") {
    // a white fill too: it is how a form hides the sheet's grid
    const c = excelColor(fill.fgColor as Color, theme);
    if (c) out.fill = c;
  }
  const f = s.font;
  if (f && text) {
    const ink = excelColor(f.color as Color, theme);
    if (ink && ink !== "#000000") out.ink = ink;
    if (f.bold) out.bold = true;
    if (f.italic) out.italic = true;
    if (f.underline) out.underline = true;
    if (typeof f.size === "number" && f.size >= 6 && f.size <= 48) out.size = f.size;
  }
  const a = s.alignment;
  if (a && text) {
    if (a.horizontal === "left" || a.horizontal === "center" || a.horizontal === "right") out.align = a.horizontal;
    else if (a.horizontal === "centerContinuous") out.align = "center";
    if (a.vertical === "top" || a.vertical === "middle" || a.vertical === "bottom") out.valign = a.vertical;
    if (a.wrapText) out.wrap = true;
  }
  for (const side of ["top", "right", "bottom", "left"] as const) {
    const b = s.border?.[side];
    const line = previewBorder(b?.style, excelColor(b?.color as Color, theme));
    if (line) out[side] = line;
  }
  return out.text || out.fill || out.top || out.right || out.bottom || out.left ? out : undefined;
}

/** The places (from 1) that are shown, up to a limit, and whether more follow. */
function visible(last: number, limit: number, hidden: (n: number) => boolean): { list: number[]; cut: boolean } {
  const list: number[] = [];
  for (let n = 1; n <= last; n++) {
    if (hidden(n)) continue;
    if (list.length === limit) return { list, cut: true };
    list.push(n);
  }
  return { list, cut: false };
}

function sheetOf(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, theme: readonly string[], budget: { bytes: number }): PreviewSheet {
  const view = ws.views?.[0];
  const merges = mergesOf(ws).map(rangeAt).filter((m) => m !== null);
  const pictures = ws.getImages();
  // how far the sheet runs: its last cell that holds or draws something, its merged blocks, its pictures.
  // Only the part that is drawn is read cell by cell: past its last row or column, one cell that holds
  // something is enough to say the sheet runs on.
  let lastRow = 0;
  let lastCol = 0;
  let more = false;
  const cellsAt = new Map<number, RawCell>();
  const at = (r: number, c: number) => r * SCAN.columns + c;
  const rowHidden = (r: number) => ws.findRow(r)?.hidden === true;
  // a column folded to no width is hidden, whether or not it is flagged so
  const colHidden = (c: number) => { const col = ws.getColumn(c); return col.hidden === true || col.width === 0; };
  // the last column that can be drawn: the one the limit's count of shown columns ends on
  let endCol = 0;
  for (let c = 1, seen = 0; c < SCAN.columns && seen < FORM_PREVIEW_LIMITS.columns; c++) {
    endCol = c;
    if (!colHidden(c)) seen++;
  }
  const maxRow = Math.min(ws.rowCount, SCAN.rows);
  for (let r = 1, seen = 0; r <= maxRow && !(more && seen > FORM_PREVIEW_LIMITS.rows); r++) {
    const row = ws.findRow(r);
    if (row?.hidden) continue;
    seen++;
    if (!row) continue;
    const drawn = seen <= FORM_PREVIEW_LIMITS.rows;
    for (let c = 1; c <= Math.min(row.cellCount, SCAN.columns - 1); c++) {
      const inside = drawn && c <= endCol;
      if (!inside && more) break;
      const cell = row.findCell(c);
      const raw = cell ? rawOf(cell, theme) : undefined;
      if (!raw) continue;
      if (!inside) {
        more = true;
        continue;
      }
      cellsAt.set(at(r, c), raw);
      lastRow = Math.max(lastRow, r);
      lastCol = Math.max(lastCol, c);
    }
  }
  for (const m of merges) {
    lastRow = Math.max(lastRow, m.bottom);
    lastCol = Math.max(lastCol, m.right);
  }
  for (const p of pictures) {
    lastRow = Math.max(lastRow, (p.range.br?.nativeRow ?? p.range.tl.nativeRow) + 1);
    lastCol = Math.max(lastCol, (p.range.br?.nativeCol ?? p.range.tl.nativeCol) + 1);
  }
  const rows = visible(lastRow, FORM_PREVIEW_LIMITS.rows, rowHidden);
  const cols = visible(lastCol, FORM_PREVIEW_LIMITS.columns, colHidden);
  const rowIndex = new Map(rows.list.map((r, i) => [r, i]));
  const colIndex = new Map(cols.list.map((c, i) => [c, i]));
  const widths = cols.list.map((c) => columnPx(ws.getColumn(c).width, ws.properties?.defaultColWidth));
  const heights = rows.list.map((r) => rowPx(ws.findRow(r)?.height, ws.properties?.defaultRowHeight));

  // a merged block among what is shown: its shown rows and columns
  const shownMerges: PreviewMerge[] = [];
  for (const m of merges) {
    const rs = rows.list.filter((r) => r >= m.top && r <= m.bottom);
    const cs = cols.list.filter((c) => c >= m.left && c <= m.right);
    if (rs.length === 0 || cs.length === 0) continue;
    shownMerges.push({ top: rowIndex.get(rs[0])!, bottom: rowIndex.get(rs[rs.length - 1])!, left: colIndex.get(cs[0])!, right: colIndex.get(cs[cs.length - 1])! });
    // its first cell hidden (a title merged from a hidden column): the first shown cell shows what it holds, in its own frame
    if (rs[0] === m.top && cs[0] === m.left) continue;
    const head = ws.findCell(m.top, m.left);
    const held = head ? rawOf(head, theme) : undefined;
    if (!held) continue;
    const first = at(rs[0], cs[0]);
    const own = cellsAt.get(first);
    cellsAt.set(first, { ...held, top: own?.top, right: own?.right, bottom: own?.bottom, left: own?.left });
  }
  const rtl = view?.rightToLeft === true;
  const { cells, styles } = layoutSheet({
    rows: rows.list.length, cols: cols.list.length, rtl, grid: view?.showGridLines !== false, widths, merges: shownMerges,
    at: (r, c) => cellsAt.get(at(rows.list[r], cols.list[c])),
  });

  // the pictures, each at its corner from the sheet's start
  const before = (sizes: number[], n: number) => sizes.slice(0, n).reduce((a, b) => a + b, 0);
  const images: PreviewImage[] = [];
  for (const p of pictures) {
    if (images.length === FORM_PREVIEW_LIMITS.images) break;
    const r = rowIndex.get(p.range.tl.nativeRow + 1);
    const c = colIndex.get(p.range.tl.nativeCol + 1);
    const media = wb.getImage(Number(p.imageId)) as { extension?: string; buffer?: ArrayBuffer | Uint8Array } | undefined;
    const type = PICTURE[String(media?.extension ?? "").toLowerCase()];
    if (r === undefined || c === undefined || !media?.buffer || !type) continue;
    const bytes = Buffer.from(media.buffer as Uint8Array);
    if (bytes.length > budget.bytes) continue;
    const x = before(widths, c) + Math.round((p.range.tl.nativeColOff ?? 0) / EMU);
    const y = before(heights, r) + Math.round((p.range.tl.nativeRowOff ?? 0) / EMU);
    // a picture pinned by one corner keeps its own size (ext); by two, it fills between them
    const ext = (p.range as { ext?: { width?: number; height?: number } }).ext;
    const br = p.range.br;
    const brRow = br ? rowIndex.get(br.nativeRow + 1) : undefined;
    const brCol = br ? colIndex.get(br.nativeCol + 1) : undefined;
    const width = ext?.width ?? (br && brCol !== undefined ? before(widths, brCol) + Math.round((br.nativeColOff ?? 0) / EMU) - x : 0);
    const height = ext?.height ?? (br && brRow !== undefined ? before(heights, brRow) + Math.round((br.nativeRowOff ?? 0) / EMU) - y : 0);
    if (!(width > 0 && height > 0)) continue;
    budget.bytes -= bytes.length;
    images.push({ src: `data:${type};base64,${bytes.toString("base64")}`, x, y, width: Math.round(width), height: Math.round(height) });
  }
  return { name: ws.name, rtl, widths, heights, cells, styles, images, cut: more || rows.cut || cols.cut || ws.rowCount > maxRow };
}

/** A workbook as it looks, sheet by sheet — or why it cannot be drawn. */
export async function previewForm(f: { name: string; data: Uint8Array }): Promise<FormPreview | { error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) as ArrayBuffer);
  } catch {
    return { error: `"${f.name}" could not be opened to show it — download it to look at it.` };
  }
  const sheets = wb.worksheets.filter((w) => w.state !== "hidden" && w.state !== "veryHidden");
  if (sheets.length === 0) return { error: `"${f.name}" has no sheet to show.` };
  const theme = themeColors((wb as unknown as { _themes?: Record<string, string> })._themes?.theme1);
  const budget = { bytes: FORM_PREVIEW_LIMITS.imageBytes };
  return {
    name: f.name,
    sheets: sheets.slice(0, FORM_PREVIEW_LIMITS.sheets).map((ws) => sheetOf(wb, ws, theme, budget)),
    moreSheets: Math.max(0, sheets.length - FORM_PREVIEW_LIMITS.sheets),
    lost: lostParts(f.data),
  };
}

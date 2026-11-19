import "server-only";
import ExcelJS from "exceljs";
import type { AiFile } from "@prisma/client";
import { fileSizeText } from "@/lib/domain/aiFiles";
import { LOOK_LIMITS, THEME_COLORS, tinted, type CellLook, type SheetLook } from "@/lib/domain/sheetLook";

// A model file's look read off its sheet (lib/domain/sheetLook.ts): the title
// lines, the header row's and the first data row's cell styles, the widths,
// the panes. Only an .xlsx carries one — a CSV or an old .xls has no styles
// to read.

/** A colour as ARGB — a plain one, or a theme's (with its tint). */
function argbOf(c: Partial<ExcelJS.Color> & { tint?: number } | undefined): string | undefined {
  if (!c) return undefined;
  if (typeof c.argb === "string" && /^[0-9a-f]{8}$/i.test(c.argb)) return `FF${c.argb.slice(2).toUpperCase()}`;
  if (typeof c.theme === "number" && THEME_COLORS[c.theme]) return `FF${tinted(THEME_COLORS[c.theme], typeof c.tint === "number" ? c.tint : 0)}`;
  return undefined;
}

function cellLook(cell: ExcelJS.Cell): CellLook {
  const s = cell.style ?? {};
  const out: CellLook = {};
  const fill = s.fill;
  if (fill?.type === "pattern" && fill.pattern === "solid") {
    const c = argbOf(fill.fgColor);
    if (c) out.fill = c;
  }
  const f = s.font;
  if (f) {
    const ink = argbOf(f.color);
    if (ink) out.ink = ink;
    if (f.bold) out.bold = true;
    if (f.italic) out.italic = true;
    if (typeof f.size === "number" && f.size >= 6 && f.size <= 36) out.size = f.size;
    if (typeof f.name === "string" && f.name) out.font = f.name.slice(0, 60);
  }
  const a = s.alignment;
  if (a) {
    if (a.horizontal === "left" || a.horizontal === "center" || a.horizontal === "right") out.align = a.horizontal;
    if (a.vertical === "top" || a.vertical === "middle" || a.vertical === "bottom") out.valign = a.vertical;
    if (a.wrapText) out.wrap = true;
  }
  const sides = [s.border?.top, s.border?.bottom, s.border?.left, s.border?.right].filter((b) => b?.style);
  // a grid: at least the cell's bottom and one side drawn
  if (s.border?.bottom?.style && sides.length >= 2) {
    out.border = sides.some((b) => b!.style === "medium" || b!.style === "thick") ? "medium" : "thin";
    const ink = argbOf(sides[0]!.color);
    if (ink) out.borderInk = ink;
  }
  if (typeof s.numFmt === "string" && s.numFmt && s.numFmt !== "General" && s.numFmt.length <= 60) out.numFmt = s.numFmt;
  return out;
}

const textOf = (cell: ExcelJS.Cell) => (cell.text ?? "").toString().replace(/\s+/g, " ").trim();

/** How many cells of a row are filled, and the last one's column. */
function filled(row: ExcelJS.Row): { count: number; last: number } {
  let count = 0;
  let last = 0;
  row.eachCell({ includeEmpty: false }, (cell, col) => {
    if (textOf(cell)) { count++; last = col; }
  });
  return { count, last };
}

/** The look of a kept file's sheet — its first, or the one named; the header
 *  on the row given, else the first row that reads as one. Or why not. */
export async function lookOfFile(f: Pick<AiFile, "name" | "kind" | "type" | "data" | "size">, o: { sheet?: string; headerRow?: number } = {}): Promise<SheetLook | { error: string }> {
  if (f.kind !== "excel" || !f.name.toLowerCase().match(/\.xls[xm]$/)) return { error: `"${f.name}" carries no look to copy — only an Excel workbook (.xlsx) does; a CSV, an old .xls, a photo or a PDF has none.` };
  if (f.size > LOOK_LIMITS.bytes) return { error: `"${f.name}" is ${fileSizeText(f.size)} — a model file is at most ${fileSizeText(LOOK_LIMITS.bytes)}: its look needs the title, the header and a few rows, so ask for a copy with most of its rows taken out.` };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) as ArrayBuffer);
  } catch {
    return { error: `"${f.name}" could not be opened to read its look.` };
  }
  const ws = o.sheet === undefined ? wb.worksheets[0] : wb.worksheets.find((w) => w.name.trim().toLowerCase() === o.sheet!.trim().toLowerCase());
  if (!ws) return { error: o.sheet ? `"${f.name}" has no sheet "${o.sheet}" — it has: ${wb.worksheets.map((w) => w.name).join(", ")}.` : `"${f.name}" has no sheet.` };

  // the header: the row given, else the first of the top rows about as full as the fullest
  let headerRow = o.headerRow ?? 0;
  if (!headerRow) {
    const top = Array.from({ length: LOOK_LIMITS.headerRow }, (_, i) => filled(ws.getRow(i + 1)).count);
    const most = Math.max(...top);
    headerRow = top.findIndex((n) => n >= 2 && n >= most * 0.6) + 1;
  }
  if (headerRow < 1 || headerRow > LOOK_LIMITS.headerRow) return { error: `No header row was found in the first ${LOOK_LIMITS.headerRow} rows of "${f.name}" — say which row its headings are on (headerRow).` };
  const head = ws.getRow(headerRow);
  const width = Math.min(filled(head).last, LOOK_LIMITS.columns);
  if (width === 0) return { error: `Row ${headerRow} of "${f.name}" has no headings — say which row they are on (headerRow).` };

  const first = ws.getRow(headerRow + 1);
  const second = ws.getRow(headerRow + 2);
  const columns = Array.from({ length: width }, (_, i) => {
    const w = ws.getColumn(i + 1).width;
    return { name: textOf(head.getCell(i + 1)).slice(0, LOOK_LIMITS.text), ...(typeof w === "number" && w > 0 ? { width: Math.min(120, Math.round(w * 10) / 10) } : {}), header: cellLook(head.getCell(i + 1)), body: cellLook(first.getCell(i + 1)) };
  });
  // banded rows: the second data row filled another colour than the first
  const fills = (row: ExcelJS.Row) => cellLook(row.getCell(1)).fill;
  // (the band lies on the second row of each pair; a model that fills its first and leaves its second plain bands in white over the fill)
  const band = fills(second) && fills(second) !== fills(first) ? fills(second) : fills(first) && !fills(second) && filled(second).count > 0 ? "FFFFFFFF" : undefined;

  const titles: SheetLook["titles"] = [];
  for (let r = 1; r < headerRow && titles.length < LOOK_LIMITS.titles; r++) {
    const row = ws.getRow(r);
    let cell: ExcelJS.Cell | undefined;
    row.eachCell({ includeEmpty: false }, (c) => { if (!cell && textOf(c)) cell = c; });
    if (cell) titles.push({ row: r, text: textOf(cell).slice(0, LOOK_LIMITS.text), cell: cellLook(cell) });
  }
  const view = ws.views?.[0];
  return {
    from: f.name,
    titles,
    headerRow,
    ...(typeof head.height === "number" && head.height > 0 ? { headerHeight: Math.min(200, head.height) } : {}),
    columns,
    ...(band ? { band } : {}),
    frozen: view?.state === "frozen" && (view.ySplit ?? 0) > 0,
    freezeColumns: view?.state === "frozen" ? Math.max(0, Math.min(5, view.xSplit ?? 0)) : 0,
    filter: Boolean(ws.autoFilter),
    ...(ws.pageSetup?.orientation ? { landscape: ws.pageSetup.orientation === "landscape" } : {}),
    ...(view?.rightToLeft ? { rtl: true } : {}),
  };
}

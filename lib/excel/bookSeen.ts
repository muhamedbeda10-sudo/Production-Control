import ExcelJS from "exceljs";
import type { CellSeen, SheetSeen } from "@/lib/domain/assistant/answer";
import { toISODate } from "@/lib/domain/dates";
import { formatValue } from "@/lib/domain/reports/template";
import { shownAs } from "./shownAs";

// An Excel file of the app looked at in the chat before it is downloaded (Beda 27-12): its sheets as Excel shows them, in
// their colours, the result of each formula. Read in the browser, out of the file the server made; charts and drawings
// are not drawn here.

export const VIEW_ROWS = 300, VIEW_COLS = 40;

export async function bookSeen(bytes: ArrayBuffer): Promise<SheetSeen[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  return book.worksheets.filter((ws) => ws.state === "visible").map(sheetSeen);
}

function sheetSeen(ws: ExcelJS.Worksheet): SheetSeen {
  const said = new Set<number>();
  let high = 0, wide = 0;
  ws.eachRow((row, r) => { if (!row.hidden) row.eachCell((cell, c) => { if (cell.type !== ExcelJS.ValueType.Merge && textOf(cell)) { said.add(r); high = Math.max(high, r); wide = Math.max(wide, c); } }); });
  const rows: number[] = [], cols: number[] = [];
  // the empty rows under a chart are not walked through: two of them stand for all
  for (let r = 1, bare = 0; r <= high && rows.length < VIEW_ROWS; r++) {
    if (ws.getRow(r).hidden) continue;
    bare = said.has(r) ? 0 : bare + 1;
    if (bare <= 2) rows.push(r);
  }
  for (let c = 1; c <= wide && cols.length < VIEW_COLS; c++) if (!ws.getColumn(c).hidden) cols.push(c);
  return {
    name: ws.name, rtl: Boolean(ws.views?.[0]?.rightToLeft), charts: [], nums: rows, cols: cols.map((c) => ({ n: ws.getColumn(c).letter, w: ws.getColumn(c).width ?? 9 })),
    more: (rows.at(-1) ?? 0) < high || (cols.at(-1) ?? 0) < wide,
    rows: rows.map((r) => { let spilt = 0; return cols.map((c, at) => {
      if (spilt > 0) { spilt--; return null; }
      const cell = ws.getCell(r, c);
      if (!cell.isMerged) {
        const one = seen(cell), over = typeof valueOf(cell) === "string" && one.align !== "right" && one.align !== "center" ? spill(ws, r, cols, at, one.t.length) : 1;
        spilt = over - 1;
        return over > 1 ? { ...one, wide: over } : one;
      }
      // a merged cell stands once on each of its rows, as wide as what is shown of it
      const main = cell.master, own = cols.filter((x) => { const y = ws.getCell(r, x); return y.isMerged && y.master.address === main.address; });
      return c !== own[0] ? null : { ...seen(main, Number(main.row) === r), wide: own.length };
    }); }),
  };
}

/** How many columns a text runs over: as Excel shows it, on into the empty cells beside it. */
function spill(ws: ExcelJS.Worksheet, r: number, cols: readonly number[], at: number, long: number): number {
  const width = (c: number) => ws.getColumn(c).width ?? 9;
  let over = 1;
  for (let room = width(cols[at]); room < long && at + over < cols.length; over++) {
    const next = ws.getCell(r, cols[at + over]);
    if (next.isMerged || valueOf(next) !== null) break;
    room += width(cols[at + over]);
  }
  return over;
}

/** What a cell shows: a formula's result, that ExcelJS leaves out of its value when it is 0. */
const valueOf = (cell: ExcelJS.Cell) => plain(cell.type === ExcelJS.ValueType.Formula ? (cell.result as ExcelJS.CellValue) : cell.value);

function textOf(cell: ExcelJS.Cell): string {
  const v = valueOf(cell);
  return v instanceof Date ? formatValue(toISODate(v), "day") : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : shownAs(v, cell.numFmt ?? "");
}

function plain(v: ExcelJS.CellValue): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object" || v instanceof Date) return v;
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("hyperlink" in v) return plain(v.text as ExcelJS.CellValue);
  if ("error" in v) return String(v.error);
  return plain(((v as ExcelJS.CellFormulaValue).result ?? null) as ExcelJS.CellValue);
}

const hex = (c: Partial<ExcelJS.Color> | undefined): string | undefined => (c?.argb && /^[0-9a-f]{8}$/i.test(c.argb) ? c.argb.slice(2) : undefined);

function seen(cell: ExcelJS.Cell, words = true): CellSeen {
  const fill = cell.fill?.type === "pattern" && cell.fill.pattern === "solid" ? hex(cell.fill.fgColor) : undefined, ink = hex(cell.font?.color), side = cell.alignment?.horizontal;
  const t = words ? textOf(cell).slice(0, 200) : "";
  const align = side === "center" || side === "right" || side === "left" ? side : typeof valueOf(cell) === "number" ? "right" : undefined;
  return { t, ...(fill && { fill }), ...(ink && { ink }), ...(cell.font?.bold && { bold: true }), ...(align && { align }) };
}

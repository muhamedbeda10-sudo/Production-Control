import "server-only";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import type { AiFile } from "@prisma/client";
import { fileSizeText } from "@/lib/domain/aiFiles";
import {
  TEMPLATE_LIMITS, blocksOf, cellAt, cellRef, isDateFormat, listValues, rangeAt, rangeRef, rowsProblem, templateValue,
  type CellAt, type FillCell, type RangeAt, type TemplateCell, type TemplateSheet,
} from "@/lib/domain/sheetTemplate";

// A workbook the person attached, read as a form and filled in
// (lib/domain/sheetTemplate.ts): opened whole with its styles, formulas,
// merged cells, lists and rules, only the cells named are written, and the
// copy is written back — so everything else is the person's own file as it
// was. Only an .xlsx carries a form to keep.

export type TemplateFile = Pick<AiFile, "name" | "kind" | "data" | "size">;

/** What a formula cell holds, as ExcelJS hands it. */
export interface FormulaValue {
  formula?: string;
  sharedFormula?: string;
  ref?: string;
  shareType?: string;
  result?: unknown;
}
export const formulaOf = (cell: ExcelJS.Cell): FormulaValue | null => (cell.type === ExcelJS.ValueType.Formula ? (cell.value as FormulaValue) : null);

export async function openWorkbook(f: TemplateFile): Promise<ExcelJS.Workbook | { error: string }> {
  if (f.kind !== "excel" || !/\.xls[xm]$/i.test(f.name)) return { error: `"${f.name}" cannot be filled in — only an Excel workbook (.xlsx) keeps a form: an old .xls or a CSV is saved as .xlsx first, and a photo or a PDF of a form is made as a new sheet instead (make_excel).` };
  if (f.size > TEMPLATE_LIMITS.bytes) return { error: `"${f.name}" is ${fileSizeText(f.size)} — a form to fill is at most ${fileSizeText(TEMPLATE_LIMITS.bytes)}: ask for a copy with its old data taken out.` };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) as ArrayBuffer);
  } catch {
    return { error: `"${f.name}" could not be opened as a workbook.` };
  }
  return wb.worksheets.length > 0 ? wb : { error: `"${f.name}" has no sheet.` };
}

export function sheetOf(wb: ExcelJS.Workbook, file: string, name: string | undefined): ExcelJS.Worksheet | { error: string } {
  const ws = name === undefined ? wb.worksheets[0] : wb.worksheets.find((w) => w.name.trim().toLowerCase() === name.trim().toLowerCase());
  return ws ?? { error: `"${file}" has no sheet "${name}" — it has: ${wb.worksheets.map((w) => w.name).join(", ")}.` };
}

/** What a filled copy cannot carry: the parts of the workbook the writer
 *  does not keep — read off the names of its parts, and its drawings for a
 *  shape or a text box (a picture is kept). */
export function lostParts(data: Uint8Array): string[] {
  let files: Record<string, { content?: Uint8Array }>;
  try {
    files = (XLSX.read(data, { type: "array", bookFiles: true, sheetRows: 1 }) as XLSX.WorkBook & { files?: Record<string, { content?: Uint8Array }> }).files ?? {};
  } catch {
    return [];
  }
  const entries = Object.keys(files).map((e) => e.toLowerCase());
  const has = (part: string) => entries.some((e) => e.includes(part));
  const shapes = Object.entries(files).some(([name, f]) => /xl\/drawings\/drawing\d+\.xml$/i.test(name) && f.content && f.content.length < 4_000_000 && /<xdr:(sp|cxnSp)[ >]/.test(new TextDecoder().decode(f.content)));
  return [
    has("xl/charts/") ? "charts" : "", has("xl/pivottables/") ? "pivot tables" : "", has("vbaproject") ? "macros" : "",
    shapes ? "shapes and text boxes" : "", has("xl/ctrlprops/") ? "buttons and check boxes" : "",
    has("xl/slicers/") ? "slicers" : "", has("xl/externallinks/") ? "links to other workbooks" : "", has("xl/embeddings/") ? "embedded objects" : "",
  ].filter(Boolean);
}

/** A cell's text as the assistant reads it. */
function textOf(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().replace(/T00:00:00\.000Z$/, "");
  if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
  if ("text" in v) return String(v.text ?? "").trim();
  if ("error" in v) return String(v.error);
  return "";
}

const WHITE_RE = /^(FF)?FFFFFF$/i;
/** Whether an empty cell is dressed as a place for an answer: filled (not in white) or framed. */
function isFramed(cell: ExcelJS.Cell): boolean {
  const { fill, border } = cell.style ?? {};
  if (fill?.type === "pattern" && fill.pattern === "solid") {
    const c = fill.fgColor;
    if (c && !(typeof c.argb === "string" && WHITE_RE.test(c.argb)) && !(c.theme === 0 && !(c as { tint?: number }).tint)) return true;
  }
  return [border?.top, border?.bottom, border?.left, border?.right].some((b) => b?.style);
}

/** The cells a drop-down list covers, by the values it allows — a list kept in a range of the workbook read off it. */
function listsOf(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): Map<string, { allowed: string[]; cells: CellAt[] }> {
  const lists = new Map<string, { allowed: string[]; cells: CellAt[] }>();
  const model = (ws as unknown as { dataValidations?: { model?: Record<string, { type?: string; formulae?: unknown[] }> } }).dataValidations?.model ?? {};
  for (const [address, dv] of Object.entries(model)) {
    const at = cellAt(address);
    const formula = dv.formulae?.[0];
    if (dv.type !== "list" || !at || typeof formula !== "string") continue;
    const entry = lists.get(formula) ?? { allowed: listValues(formula) ?? rangeValues(wb, ws, formula), cells: [] };
    entry.cells.push(at);
    lists.set(formula, entry);
  }
  return lists;
}

/** The values of a list kept in a range ("$M$1:$M$5", "Lists!$A$2:$A$9") — none when it cannot be read. */
function rangeValues(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, formula: string): string[] {
  const m = /^=?(?:'?([^'!]+)'?!)?([$A-Za-z0-9:]+)$/.exec(formula.trim());
  const range = m ? rangeAt(m[2].replace(/\$/g, "")) : null;
  const from = m?.[1] ? wb.getWorksheet(m[1]) : ws;
  if (!range || !from || (range.bottom - range.top + 1) * (range.right - range.left + 1) > 200) return [];
  const out: string[] = [];
  for (let r = range.top; r <= range.bottom; r++) for (let c = range.left; c <= range.right; c++) {
    const text = textOf(from.findCell(r, c)?.value ?? null);
    if (text) out.push(text);
  }
  return out;
}

/** A sheet of the workbook as a form: its cells over the rows asked for, and what dresses it. */
export async function readTemplate(f: TemplateFile, o: { sheet?: string; fromRow?: number; rows?: number } = {}): Promise<TemplateSheet | { error: string }> {
  const wb = await openWorkbook(f);
  if ("error" in wb) return wb;
  const ws = sheetOf(wb, f.name, o.sheet);
  if ("error" in ws) return ws;
  const first = o.fromRow ?? 1;
  const last = first + (o.rows ?? TEMPLATE_LIMITS.layoutRows) - 1;
  const cells: TemplateCell[] = [];
  // a formula filled down from a cell: the furthest cell that shares it
  const reach = new Map<string, CellAt>();
  // every row the sheet has in the part read — one of framed, empty cells alone is a place for answers
  for (let r = first; r <= Math.min(last, ws.rowCount); r++) {
    const row = ws.findRow(r);
    if (!row) continue;
    // the cells the row has, a dressed empty one too — none made, and no further than a form runs
    for (let c = 1; c <= Math.min(row.cellCount, TEMPLATE_LIMITS.layoutColumns); c++) {
      const cell = row.findCell(c);
      if (!cell || (cell.isMerged && cell.master !== cell)) continue;
      const formula = formulaOf(cell);
      if (formula?.sharedFormula) {
        const far = reach.get(formula.sharedFormula);
        if (!far || r > far.row || (r === far.row && c > far.col)) reach.set(formula.sharedFormula, { row: r, col: c });
        continue;
      }
      const text = formula ? "" : textOf(cell.value);
      const empty = !formula && text === "";
      const framed = empty && isFramed(cell);
      const date = isDateFormat(cell.numFmt);
      if (empty && !framed && !date) continue;
      cells.push({ row: r, col: c, text, ...(formula?.formula !== undefined && { formula: formula.formula }), ...(framed && { framed }), ...(date && { date }) });
      // a merged block framed for an answer is all of its cells
      if (framed && cell.isMerged) {
        const block = mergeOf(ws, r, c);
        for (let rr = block.top; rr <= block.bottom; rr++) for (let cc = block.left; cc <= block.right; cc++) if (rr !== r || cc !== c) cells.push({ row: rr, col: cc, text: "", framed: true });
      }
    }
  }
  for (const cell of cells) {
    const far = cell.formula !== undefined ? reach.get(cellRef(cell.row, cell.col)) : undefined;
    if (far) cell.filledTo = cellRef(far.row, far.col);
  }
  const filter = ws.autoFilter;
  const view = ws.views?.[0];
  return {
    sheets: wb.worksheets.map((w) => w.name),
    sheet: ws.name,
    rows: ws.rowCount,
    columns: ws.columnCount,
    cells,
    merged: merges(ws),
    lists: [...listsOf(wb, ws).values()].flatMap((l) => blocksOf(l.cells).map((b) => ({ cells: rangeRef(b), allowed: l.allowed.slice(0, 60) }))),
    ...(typeof filter === "string" && filter ? { filter } : {}),
    rules: ((ws as unknown as { conditionalFormattings?: { ref: string }[] }).conditionalFormattings ?? []).map((c) => c.ref),
    frozenRows: view?.state === "frozen" ? (view.ySplit ?? 0) : 0,
    lost: lostParts(f.data),
  };
}

export const merges = (ws: ExcelJS.Worksheet): string[] => (ws.model as unknown as { merges?: string[] }).merges ?? [];
/** The merged block a cell heads. */
function mergeOf(ws: ExcelJS.Worksheet, row: number, col: number): RangeAt {
  for (const m of merges(ws)) {
    const r = rangeAt(m);
    if (r && r.top === row && r.left === col) return r;
  }
  return { top: row, left: col, bottom: row, right: col };
}

/** One table of a filling, its rows in hand (the assistant's, or a query's). */
export interface FilledTable {
  range: string;
  sheet?: string;
  rows: readonly (readonly unknown[])[];
}

export interface FillReport {
  /** Single cells written, and each table with its rows against the room it has. */
  cells: number;
  tables: { sheet: string; range: string; rows: number; room: number }[];
  /** Cells that hold a formula: left as they are, whatever was given for them. */
  keptFormulas: string[];
  /** Values written into a cell with a drop-down list that does not offer them. */
  offList: string[];
  lost: string[];
}

/** The workbook with the cells and tables written into it — everything else
 *  as it was — or why not. A table's range is its body: its old values go,
 *  the rows go in from its top, and a formula in it stays. */
export async function fillTemplate(
  f: TemplateFile, fill: { sheet?: string; cells: readonly FillCell[]; tables: readonly FilledTable[] },
): Promise<{ data: Uint8Array<ArrayBuffer>; report: FillReport } | { error: string }> {
  const wb = await openWorkbook(f);
  if ("error" in wb) return wb;
  const report: FillReport = { cells: 0, tables: [], keptFormulas: [], offList: [], lost: lostParts(f.data) };
  const allowed = new Map<ExcelJS.Worksheet, Map<string, string[]>>();
  const listAt = (ws: ExcelJS.Worksheet, ref: string) => {
    if (!allowed.has(ws)) allowed.set(ws, new Map([...listsOf(wb, ws).values()].flatMap((l) => l.cells.map((c) => [cellRef(c.row, c.col), l.allowed] as const))));
    return allowed.get(ws)!.get(ref);
  };
  const named = (ws: ExcelJS.Worksheet, ref: string) => (wb.worksheets.length > 1 ? `${ws.name}!${ref}` : ref);
  /** One value into one cell, never over a formula. A cell named inside a
   *  merged block is the block's first cell; in a table's row only the
   *  block's first cell takes a value — the cells it covers hold none. */
  const write = (ws: ExcelJS.Worksheet, row: number, col: number, raw: unknown, inTable = false): boolean => {
    const at = ws.getCell(row, col);
    if (inTable && at.isMerged && at.master !== at) return false;
    const cell = at.isMerged ? at.master : at;
    if (formulaOf(cell)) {
      report.keptFormulas.push(named(ws, cell.address));
      return false;
    }
    const value = templateValue(raw, cell.numFmt);
    cell.value = value;
    // a day in a cell the form gave no date format would show as its serial number
    if (value instanceof Date && !isDateFormat(cell.numFmt)) cell.numFmt = "dd-mmm-yyyy";
    const list = typeof value === "string" || typeof value === "number" ? listAt(ws, cell.address) : undefined;
    if (list?.length && !list.some((a) => a.toLowerCase() === String(value).trim().toLowerCase())) report.offList.push(`${named(ws, cell.address)}: "${String(value)}" — its list offers ${list.join(", ")}`);
    return true;
  };

  for (const t of fill.tables) {
    const ws = sheetOf(wb, f.name, t.sheet ?? fill.sheet);
    if ("error" in ws) return ws;
    const range = rangeAt(t.range)!;
    const problem = rowsProblem(t.range, range, t.rows);
    if (problem) return { error: problem };
    // the body's old values go — only the cells the sheet has, a formula stays
    for (let r = range.top; r <= range.bottom; r++) {
      const row = ws.findRow(r);
      if (!row) continue;
      for (let c = range.left; c <= range.right; c++) {
        const cell = row.findCell(c);
        if (cell && !formulaOf(cell) && !(cell.isMerged && cell.master !== cell) && cell.value !== null) cell.value = null;
      }
    }
    t.rows.forEach((cells, i) => cells.forEach((v, j) => { if (v !== null && v !== undefined && v !== "") write(ws, range.top + i, range.left + j, v, true); }));
    report.tables.push({ sheet: ws.name, range: rangeRef(range), rows: t.rows.length, room: range.bottom - range.top + 1 });
  }
  for (const c of fill.cells) {
    const ws = sheetOf(wb, f.name, c.sheet ?? fill.sheet);
    if ("error" in ws) return ws;
    const at = cellAt(c.cell)!;
    if (write(ws, at.row, at.col, c.value)) report.cells++;
  }

  // the formulas' kept results are of the old values: they go, and Excel works every formula out as the file opens
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (cell) => {
      const v = formulaOf(cell);
      if (!v) return;
      cell.value = (v.sharedFormula !== undefined ? { sharedFormula: v.sharedFormula } : { formula: v.formula ?? "", ...(v.ref !== undefined && { ref: v.ref, shareType: v.shareType }) }) as ExcelJS.CellValue;
    }));
  }
  wb.calcProperties = { fullCalcOnLoad: true };
  const buffer = await wb.xlsx.writeBuffer();
  return { data: new Uint8Array(buffer as ArrayBuffer), report };
}

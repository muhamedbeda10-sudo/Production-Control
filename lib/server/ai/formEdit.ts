import "server-only";
import ExcelJS from "exceljs";
import { fileSizeText } from "@/lib/domain/aiFiles";
import { argbOf, columnAt, overlaps, shiftBand, shiftFormula, shiftIndex, shiftOf, shiftRange, shiftRef, type FormEdit, type FormStyleEdit, type Shift } from "@/lib/domain/formEdit";
import { TEMPLATE_LIMITS, cellAt, cellRef, rangeAt, rangeRef, templateValue, type RangeAt } from "@/lib/domain/sheetTemplate";
import { formulaOf, lostParts, merges as mergesOf, openWorkbook, sheetOf, type TemplateFile } from "@/lib/server/ai/template";

// A kept form rewritten (lib/domain/formEdit.ts): the workbook is opened
// whole, the change is made — rows or columns put in or taken out first, with
// everything that points at the cells after them moved along (merged blocks,
// formulas, lists, rules, the filter, pictures, row heights), then blocks
// merged and parted, cells written, ranges dressed, sizes set — and it is
// written back. Nothing is stored here: the caller keeps the earlier state.

type Validations = { model?: Record<string, { formulae?: unknown[] }> };
type Rules = { ref: string; rules?: { formulae?: unknown[] }[] }[];

/** A merged block parted, each of its cells keeping its own dress (the frame round a merged box lives on the cells inside it — parting alone would strip them). */
function part(ws: ExcelJS.Worksheet, b: RangeAt): void {
  const styles: { row: number; col: number; style: Partial<ExcelJS.Style> }[] = [];
  for (let row = b.top; row <= b.bottom; row++) for (let col = b.left; col <= b.right; col++) {
    const cell = ws.findCell(row, col);
    if (cell) styles.push({ row, col, style: { ...cell.style } });
  }
  ws.unMergeCells(rangeRef(b));
  for (const c of styles) ws.getCell(c.row, c.col).style = c.style;
}

/** Every formula filled down or across from another stands on its own, on
 *  every sheet: a cell can then be written, merged or moved without its
 *  copies still reading through it. An array formula stays one. */
function unshare(wb: ExcelJS.Workbook): void {
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (r) => r.eachCell({ includeEmpty: false }, (cell) => {
      const v = formulaOf(cell);
      if (v && (v.sharedFormula !== undefined || v.shareType === "shared")) cell.value = { formula: cell.formula, result: v.result } as ExcelJS.CellValue;
    }));
  }
}

/** Rows or columns put in or taken out of one sheet, with all that follows them. */
function shiftSheet(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, s: Shift): void {
  const row = s.axis === "row";
  // the merged blocks are parted, and joined again where they land
  const blocks = mergesOf(ws).map(rangeAt).filter((m): m is RangeAt => m !== null);
  // a block that stays but loses the row or column of its first cell: what that cell held goes to the block's new first cell
  const heads = blocks.flatMap((b) => {
    const to = shiftRange(b, s);
    const head = ws.findCell(b.top, b.left);
    return to && head && shiftIndex(row ? b.top : b.left, s) === null ? [{ row: to.top, col: to.left, value: head.value, style: { ...head.style } }] : [];
  });
  for (const b of blocks) part(ws, b);
  // what the splice does not move with a row's cells: its height, whether it shows, its group, and its cells' notes
  const last = ws.rowCount;
  const rowsBefore = row ? Array.from({ length: last }, (_, i) => { const r = ws.findRow(i + 1); return { height: r?.height, hidden: r?.hidden === true, level: r?.outlineLevel ?? 0 }; }) : [];
  const notes: { row: number; col: number; note: ExcelJS.Cell["note"] }[] = [];
  if (row) ws.eachRow({ includeEmpty: false }, (r, n) => { if (n >= s.at) r.eachCell({ includeEmpty: true }, (cell, c) => { if (cell.note) { notes.push({ row: n, col: c, note: cell.note }); (cell as unknown as { _comment?: unknown })._comment = undefined; } }); });
  const blank = (n: number) => Array.from({ length: n }, () => [] as unknown[]);
  if (row) {
    if (s.count > 0) ws.spliceRows(s.at, 0, ...blank(s.count));
    else {
      ws.spliceRows(s.at, -s.count);
      // rows taken out up to the sheet's end are left standing by the splice: emptied here
      for (let n = Math.max(s.at, last + s.count + 1); n <= last; n++) ws.findRow(n)?.eachCell({ includeEmpty: true }, (cell) => { cell.value = null; cell.style = {}; });
    }
    for (let n = 1; n <= Math.max(last, last + s.count); n++) {
      const r = ws.findRow(n);
      if (r) { r.height = undefined as unknown as number; r.hidden = false; r.outlineLevel = 0; }
    }
    rowsBefore.forEach((meta, i) => {
      const to = shiftIndex(i + 1, s);
      if (to === null || (meta.height === undefined && !meta.hidden && !meta.level)) return;
      const r = ws.getRow(to);
      if (meta.height !== undefined) r.height = meta.height;
      r.hidden = meta.hidden;
      r.outlineLevel = meta.level;
    });
    for (const n of notes) {
      const to = shiftIndex(n.row, s);
      if (to !== null) ws.getCell(to, n.col).note = n.note;
    }
  } else if (s.count > 0) ws.spliceColumns(s.at, 0, ...blank(s.count));
  else ws.spliceColumns(s.at, -s.count);

  // new rows and columns look like the one before them (the one after, at the sheet's edge)
  const model = s.at > 1 ? s.at - 1 : s.at + s.count;
  if (s.count > 0) {
    if (row) {
      const from = ws.findRow(model);
      for (let n = s.at; n < s.at + s.count; n++) {
        const to = ws.getRow(n);
        if (from?.height !== undefined) to.height = from.height;
        from?.eachCell({ includeEmpty: true }, (cell, c) => { to.getCell(c).style = { ...cell.style }; });
      }
    } else {
      const from = ws.getColumn(model);
      for (let n = s.at; n < s.at + s.count; n++) ws.getColumn(n).width = from.width;
      ws.eachRow({ includeEmpty: false }, (r) => {
        const cell = r.findCell(model);
        if (cell) for (let n = s.at; n < s.at + s.count; n++) r.getCell(n).style = { ...cell.style };
      });
    }
  }

  for (const b of blocks) {
    const to = shiftRange(b, s);
    if (to && (to.top !== to.bottom || to.left !== to.right)) ws.mergeCellsWithoutStyle(rangeRef(to));
  }
  for (const h of heads) {
    const cell = ws.getCell(h.row, h.col);
    cell.value = h.value;
    cell.style = h.style;
  }
  // every formula that reads this sheet's cells, on any sheet — an array formula's own range with it
  for (const sheet of wb.worksheets) {
    sheet.eachRow({ includeEmpty: false }, (r) => r.eachCell({ includeEmpty: false }, (cell) => {
      const v = formulaOf(cell);
      if (typeof v?.formula !== "string") return;
      const moved = shiftFormula(v.formula, s, { own: sheet === ws, sheet: ws.name });
      const ref = sheet === ws && typeof v.ref === "string" ? shiftRef(v.ref, s) ?? v.ref : v.ref;
      if (moved !== v.formula || ref !== v.ref) cell.value = { ...v, formula: moved, ...(ref !== undefined && { ref }) } as ExcelJS.CellValue;
    }));
  }
  const formula = (f: unknown) => (typeof f === "string" ? shiftFormula(f, s, { own: true, sheet: ws.name }) : f);
  // the drop-down lists, by the cell each is on — a new row or column takes the list of the one it is dressed like
  const lists = (ws as unknown as { dataValidations?: Validations }).dataValidations;
  if (lists?.model) {
    const moved: NonNullable<Validations["model"]> = {};
    for (const [address, dv] of Object.entries(lists.model)) {
      const to = shiftRef(address, s);
      if (to) moved[to] = dv.formulae ? { ...dv, formulae: dv.formulae.map(formula) } : dv;
    }
    if (s.count > 0) {
      for (const [address, dv] of Object.entries(moved)) {
        const at = cellAt(address);
        if (!at || (row ? at.row : at.col) !== model) continue;
        for (let n = s.at; n < s.at + s.count; n++) moved[row ? cellRef(n, at.col) : cellRef(at.row, n)] ??= dv;
      }
    }
    lists.model = moved;
  }
  // the rules that colour cells
  const rules = (ws as unknown as { conditionalFormattings?: Rules }).conditionalFormattings;
  if (rules) {
    const kept = rules.flatMap((cf) => {
      const ref = cf.ref.split(/\s+/).map((part) => shiftRef(part, s)).filter(Boolean).join(" ");
      return ref ? [{ ...cf, ref, rules: cf.rules?.map((rule) => (rule.formulae ? { ...rule, formulae: rule.formulae.map(formula) } : rule)) }] : [];
    });
    rules.splice(0, rules.length, ...kept);
  }
  if (typeof ws.autoFilter === "string" && ws.autoFilter) ws.autoFilter = shiftRef(ws.autoFilter, s) ?? (undefined as unknown as string);
  // what is printed: the area, and the rows and columns repeated on every page
  const page = ws.pageSetup as Partial<ExcelJS.PageSetup> | undefined;
  if (page) {
    if (typeof page.printArea === "string" && page.printArea) page.printArea = page.printArea.split("&&").map((part) => shiftRef(part, s)).filter(Boolean).join("&&") || undefined;
    page.printTitlesRow = shiftBand(page.printTitlesRow, s, "row");
    page.printTitlesColumn = shiftBand(page.printTitlesColumn, s, "col");
  }
  // the frozen head: the line under it (or beside it) moves with the rows put in or taken out above it
  for (const view of ws.views ?? []) {
    if (view.state !== "frozen") continue;
    const split = (row ? view.ySplit : view.xSplit) ?? 0;
    if (split < 1 || s.at > split) continue;
    const to = s.count > 0 ? split + s.count : split - (Math.min(split, s.at - s.count - 1) - s.at + 1);
    if (row) view.ySplit = to;
    else view.xSplit = to;
    view.topLeftCell = cellRef((view.ySplit ?? 0) + 1, (view.xSplit ?? 0) + 1);
  }
  // the pictures, by the cell each is pinned to
  for (const p of ws.getImages()) {
    for (const corner of [p.range.tl, p.range.br]) {
      if (!corner) continue;
      const at = (row ? corner.nativeRow : corner.nativeCol) + 1;
      const to = shiftIndex(at, s) ?? s.at;
      if (row) corner.nativeRow = to - 1;
      else corner.nativeCol = to - 1;
    }
  }
}

const LINE: Record<string, ExcelJS.BorderStyle> = { thin: "thin", medium: "medium", thick: "thick", dotted: "dotted", dashed: "dashed", double: "double" };

/** One cell dressed: only what the change gives, on a style of the cell's own (cells read from a file share theirs). */
function dress(cell: ExcelJS.Cell, s: FormStyleEdit, sides: readonly ("top" | "bottom" | "left" | "right")[]): void {
  const style: Partial<ExcelJS.Style> = { ...cell.style };
  if (s.fill !== undefined) style.fill = s.fill === null ? { type: "pattern", pattern: "none" } : { type: "pattern", pattern: "solid", fgColor: { argb: argbOf(s.fill)! } };
  if (s.color !== undefined || s.bold !== undefined || s.italic !== undefined || s.underline !== undefined || s.size !== undefined) {
    style.font = {
      ...style.font,
      ...(s.color !== undefined && { color: { argb: argbOf(s.color)! } }),
      ...(s.bold !== undefined && { bold: s.bold }),
      ...(s.italic !== undefined && { italic: s.italic }),
      ...(s.underline !== undefined && { underline: s.underline }),
      ...(s.size !== undefined && { size: s.size }),
    };
  }
  if (s.align !== undefined || s.valign !== undefined || s.wrap !== undefined) {
    style.alignment = { ...style.alignment, ...(s.align !== undefined && { horizontal: s.align }), ...(s.valign !== undefined && { vertical: s.valign }), ...(s.wrap !== undefined && { wrapText: s.wrap }) };
  }
  if (s.border !== undefined && sides.length > 0) {
    const border: Partial<ExcelJS.Borders> = { ...style.border };
    for (const side of sides) {
      if (s.border === "none") delete border[side];
      else border[side] = { style: LINE[s.border], ...(s.borderColor !== undefined && { color: { argb: argbOf(s.borderColor)! } }) };
    }
    style.border = border;
  }
  if (s.numFmt !== undefined) style.numFmt = s.numFmt;
  cell.style = style;
}

/** The sides of a cell a frame goes on, by where the cell sits in its range. */
function sidesOf(s: FormStyleEdit, r: RangeAt, row: number, col: number): ("top" | "bottom" | "left" | "right")[] {
  const edges = s.edges ?? "all";
  if (edges === "all") return ["top", "bottom", "left", "right"];
  const on = { top: row === r.top, bottom: row === r.bottom, left: col === r.left, right: col === r.right };
  const all = ["top", "bottom", "left", "right"] as const;
  return all.filter((side) => on[side] && (edges === "outline" || edges === side));
}

export interface FormEditReport {
  /** What was done, a line each — for the answer and the history. */
  done: string[];
  /** Formula cells a value was given for: the formula went, the value is in. */
  lost: string[];
  /** What the workbook held that a rewritten one cannot carry (charts, shapes, pivot tables …) — gone from the form as it is kept now. */
  notCarried: string[];
}

/** The workbook with the change made — or why not. */
export async function editWorkbook(f: TemplateFile, e: FormEdit): Promise<{ data: Uint8Array<ArrayBuffer>; report: FormEditReport } | { error: string }> {
  const wb = await openWorkbook(f);
  if ("error" in wb) return wb;
  unshare(wb);
  const done: string[] = [];
  const on = (name: string | undefined) => sheetOf(wb, f.name, name ?? e.sheet);

  const shift = shiftOf(e);
  if (shift) {
    const ws = on(undefined);
    if ("error" in ws) return ws;
    const what = shift.axis === "row" ? "row" : "column";
    const n = Math.abs(shift.count);
    if (shift.count < 0 && shift.axis === "row" && shift.at > ws.rowCount) return { error: `The sheet "${ws.name}" has ${ws.rowCount} rows — there is no row ${shift.at} to take out.` };
    shiftSheet(wb, ws, shift);
    const place = shift.axis === "row" ? String(shift.at) : (e.insertColumns?.before ?? e.deleteColumns?.from ?? "").toUpperCase();
    done.push(shift.count > 0 ? `put in ${n} ${what}${n === 1 ? "" : "s"} before ${what} ${place}` : `took out ${n} ${what}${n === 1 ? "" : "s"} from ${what} ${place}`);
  }

  if (e.unmerge?.length || e.merge?.length) {
    const ws = on(undefined);
    if ("error" in ws) return ws;
    // the sheet's merged blocks, read once and kept in step as blocks are parted and joined
    let blocks = mergesOf(ws).map(rangeAt).filter((m): m is RangeAt => m !== null);
    try {
      for (const r of e.unmerge ?? []) {
        const at = rangeAt(r)!;
        // a block is parted by any cell of it: every merged block the range touches
        const hit = blocks.filter((m) => overlaps(m, at));
        if (hit.length === 0) return { error: `${r} holds no merged cells on "${ws.name}".` };
        for (const m of hit) part(ws, m);
        blocks = blocks.filter((m) => !hit.includes(m));
      }
      if (e.unmerge?.length) done.push(`parted ${e.unmerge.length} merged block${e.unmerge.length === 1 ? "" : "s"}`);
      for (const r of e.merge ?? []) {
        const at = rangeAt(r)!;
        const clash = blocks.find((m) => overlaps(m, at));
        if (clash) return { error: `${r} overlaps the merged block ${rangeRef(clash)} — part that one first (unmerge), in this same call.` };
        ws.mergeCellsWithoutStyle(rangeRef(at));
        blocks.push(at);
      }
      if (e.merge?.length) done.push(`merged ${e.merge.length} block${e.merge.length === 1 ? "" : "s"}`);
    } catch (err) {
      return { error: `The cells could not be merged: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  const lost: string[] = [];
  for (const c of e.cells ?? []) {
    const ws = on(c.sheet);
    if ("error" in ws) return ws;
    const at = cellAt(c.cell)!;
    const here = ws.getCell(at.row, at.col);
    const cell = here.isMerged ? here.master : here;
    if (c.formula !== undefined) cell.value = { formula: c.formula.replace(/^=/, "").trim() } as ExcelJS.CellValue;
    else {
      if (formulaOf(cell) && c.value !== null) lost.push(cell.address);
      cell.value = templateValue(c.value, cell.numFmt);
    }
  }
  if (e.cells?.length) done.push(`wrote ${e.cells.length} cell${e.cells.length === 1 ? "" : "s"}`);

  for (const s of e.styles ?? []) {
    const ws = on(s.sheet);
    if ("error" in ws) return ws;
    const r = rangeAt(s.range)!;
    for (let row = r.top; row <= r.bottom; row++) for (let col = r.left; col <= r.right; col++) dress(ws.getCell(row, col), s, sidesOf(s, r, row, col));
  }
  if (e.styles?.length) done.push(`dressed ${e.styles.length} range${e.styles.length === 1 ? "" : "s"}`);

  for (const z of e.sizes ?? []) {
    const ws = on(z.sheet);
    if ("error" in ws) return ws;
    if (z.column !== undefined) {
      const col = ws.getColumn(columnAt(z.column)!);
      if (z.width !== undefined) col.width = z.width;
      if (z.hidden !== undefined) col.hidden = z.hidden;
    } else {
      const row = ws.getRow(z.row!);
      if (z.height !== undefined) row.height = z.height;
      if (z.hidden !== undefined) row.hidden = z.hidden;
    }
  }
  if (e.sizes?.length) done.push(`set ${e.sizes.length} size${e.sizes.length === 1 ? "" : "s"}`);

  // the formulas are worked out afresh when the file is opened in Excel
  wb.calcProperties = { fullCalcOnLoad: true };
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  } catch (err) {
    return { error: `The form could not be written with that change: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (data.length > TEMPLATE_LIMITS.bytes) return { error: `The form would be ${fileSizeText(data.length)} after the change — a form to keep is at most ${fileSizeText(TEMPLATE_LIMITS.bytes)}.` };
  return { data, report: { done, lost, notCarried: lostParts(f.data) } };
}

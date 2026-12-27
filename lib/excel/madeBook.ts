import ExcelJS from "exceljs";
import type { CellStyle, PlanCell, PlanSheet } from "@/lib/domain/assistant/madeBook";
import { SCALE, argb, markFormula } from "@/lib/domain/sheetStyle";
import { addNativeCharts, type SheetDrawing } from "./nativeCharts";

// The file the assistant made (#1384): the cells as lib/domain/assistant/madeBook.ts laid them out, written as Excel has
// them. A formula goes with its result, so that the file reads the same where nothing works it out again.

const side = (style: ExcelJS.BorderStyle, ink: string | undefined): Partial<ExcelJS.Border> => ({ style, color: { argb: argb(ink ?? "D3E2D9") } });
const BORDERS: Readonly<Record<NonNullable<CellStyle["line"]>, (ink?: string) => Partial<ExcelJS.Borders>>> = {
  bottom: (i) => ({ bottom: side("thin", i) }), top: (i) => ({ top: side("medium", i) }), head: (i) => ({ bottom: side("medium", i) }),
  box: (i) => ({ top: side("thin", i), bottom: side("thin", i), left: side("thin", i), right: side("thin", i) }),
};
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });

function write(cell: ExcelJS.Cell, { v, f, fmt, s, link }: PlanCell, font: string): void {
  cell.value = f ? { formula: f, result: v ?? "" } as ExcelJS.CellFormulaValue : link ? { text: String(v ?? ""), hyperlink: `#${link}` } : v;
  if (fmt && fmt !== "General") cell.numFmt = fmt;
  cell.font = { name: font, size: s.size ?? 10, ...(s.bold && { bold: true }), ...(s.italic && { italic: true }), ...(link && { underline: true }), color: { argb: argb(s.ink ?? "1F2937") } };
  if (s.fill) cell.fill = solid(s.fill);
  cell.alignment = { vertical: s.wrap && !s.line && !s.middle ? "top" : "middle", ...(s.align && { horizontal: s.align, ...(s.align !== "center" && { indent: 1 }) }), ...(s.wrap && { wrapText: true }), ...(/[\u0600-\u06ff]/.test(fmt ?? "") && { readingOrder: "rtl" as const }) }; // "18 أوردر" reads from the right
  if (s.line || s.part) cell.border = { ...(s.line && BORDERS[s.line](s.lineInk)), ...(s.part && { right: side("thick", "FFFFFF") }) };
}

export async function madeBookBytes(sheets: readonly PlanSheet[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook(), drawn = new Map<string, SheetDrawing>();
  wb.creator = "ATC Production Control";
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  for (const p of sheets) {
    const ws = wb.addWorksheet(p.name, {
      state: p.hidden ? "hidden" : "visible",
      views: [{ ...(p.freeze ? { state: "frozen" as const, xSplit: 0, ySplit: p.freeze } : { state: "normal" as const }), rightToLeft: p.rtl, showGridLines: p.grid }],
      pageSetup: { orientation: p.landscape ? "landscape" : "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: p.charts.length && Math.max(...[...p.cells.keys()].map((k) => Number(k.split(",")[0]))) <= 60 ? 1 : 0, ...(p.freeze && { printTitlesRow: `${p.freeze}:${p.freeze}` }), margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } },
      properties: { outlineLevelRow: p.outline.size ? 1 : 0 },
    });
    p.widths.forEach((w, i) => { if (w) ws.getColumn(i + 1).width = w; });
    for (const [r, h] of p.heights) ws.getRow(r).height = h;
    for (const [key, cell] of p.cells) { const [r, c] = key.split(",").map(Number); write(ws.getCell(r, c), cell, p.font); }
    for (const [r, c, r2, c2] of p.merges) ws.mergeCells(r, c, r2, c2);
    for (const r of p.outline) ws.getRow(r).outlineLevel = 1;
    if (p.filter) { const [r, c, r2, c2] = p.filter; ws.autoFilter = { from: { row: r, column: c }, to: { row: r2, column: c2 } }; }
    for (const l of p.lists) ws.getCell(l.at).dataValidation = { type: "list", allowBlank: true, formulae: [l.source], showErrorMessage: true, errorTitle: "Not in the list", error: "Choose one of the list." };
    p.rules.forEach(({ from, to, mark, scale, bar }, i) => {
      const ref = `${ws.getCell(...from).address}:${ws.getCell(...to).address}`, priority = i + 1;
      if (mark) ws.addConditionalFormatting({ ref, rules: [{ type: "expression", priority, formulae: [markFormula(mark, mark.ref)], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(mark.fill) } }, font: { color: { argb: argb(mark.ink) } } } }] });
      if (scale) { const [low, high] = scale === "higher" ? [SCALE.bad, SCALE.good] : [SCALE.good, SCALE.bad]; ws.addConditionalFormatting({ ref, rules: [{ type: "colorScale", priority, cfvo: [{ type: "min" }, { type: "percentile", value: 50 }, { type: "max" }], color: [{ argb: argb(low) }, { argb: argb(SCALE.mid) }, { argb: argb(high) }] }] }); }
      if (bar) ws.addConditionalFormatting({ ref, rules: [{ type: "dataBar", priority, gradient: false, cfvo: [{ type: "min" }, { type: "max" }], color: { argb: argb(bar) } } as ExcelJS.ConditionalFormattingRule] });
    });
    if (p.charts.length || p.sparks.length) drawn.set(p.name, { charts: p.charts, sparks: p.sparks });
  }
  return addNativeCharts(new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer), drawn);
}

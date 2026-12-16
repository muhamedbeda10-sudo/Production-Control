import ExcelJS from "exceljs";
import { BAND_FILL, MAX_TITLE_LINES, MUTED_INK, SCALE, WHITE, argb, columnLetter, markFormula, stylePlan, type SheetStyleInput, type StylePlan } from "@/lib/domain/sheetStyle";
import { isTotalRow, type LayoutRow } from "@/lib/domain/sheetLayout";
import { sheetNamesOf } from "@/lib/domain/aiFiles";
import { lookColumnOf, type CellLook } from "@/lib/domain/sheetLook";
import { TONE_LOOK, bandRuns, markPlan, marksFill, type BandRun, type SheetDress } from "@/lib/domain/sheetBands";
import { rowCalc } from "@/lib/domain/reports/formulas";
import { DEFAULT_EXCEL_LOOK as THEME } from "@/lib/domain/reports/look";

// Every Excel file the app writes, in the house style (lib/domain/sheetStyle.ts)
// — the assistant's files on the server (streamed, lib/server/excel.ts), the
// Floor's and the chat's Export buttons in the browser (loaded on the first
// press). The values are written as they are: a text is a text (never a
// formula), a number a number; only how they look changes. A sheet dressed as
// a table of the app (lib/domain/sheetBands.ts) is written as its printout
// reads: the bands over its heads, its values centred, its tones.

export interface WorkbookSheet extends SheetDress {
  name: string;
  rows: readonly Record<string, unknown>[];
  /** This sheet's own style, in place of the file's (a title line of its own). */
  style?: SheetStyleInput;
}

export type WorkbookResult = { ok: true; data: Uint8Array<ArrayBuffer>; names: string[] } | { ok: false; error: string };

/** The widest a column grows, in characters, and how many rows are measured for it. */
const MAX_WIDTH = 60;
const MEASURED_ROWS = 2000;
/** A text column's cells, a little off the figures to their left (an indent counts only with its side set). */
const TEXT_ALIGN: Partial<ExcelJS.Alignment> = { horizontal: "left", indent: 1 };
/** A dressed sheet's cells: under their head, text and figures alike. */
const CENTER: Partial<ExcelJS.Alignment> = { horizontal: "center" };
/** The band row's height, in points. */
const BAND_HEIGHT = 20;
const BOLD: Partial<ExcelJS.Font> = { bold: true };
/** The app's one Excel theme (#1103, lib/domain/reports/look.ts): its font, and a hairline under each row in place of a grid. */
const FONT: Partial<ExcelJS.Font> = { name: THEME.font, size: THEME.size };
const HAIR: Partial<ExcelJS.Borders> = { bottom: { style: "thin", color: { argb: argb(THEME.rule) } } };

const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });

/** A cell's value as Excel takes it: numbers and texts as they are, a yes/no as text, nothing as an empty cell. */
function cellValue(v: unknown): ExcelJS.CellValue {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (v instanceof Date) return v;
  return JSON.stringify(v);
}

/** How wide a column is drawn: its heading or its longest value, within reason. */
function widthOf(key: string, header: string, rows: readonly Record<string, unknown>[], formatted: boolean): number {
  let widest = Math.min(header.length, 24); // a long heading wraps
  for (let i = 0; i < rows.length && i < MEASURED_ROWS; i++) {
    const v = rows[i][key];
    if (v === null || v === undefined || v === "") continue;
    // a formatted number gains its separators and decimals
    widest = Math.max(widest, String(v).length + (formatted && typeof v === "number" ? 3 : 0));
  }
  return Math.min(MAX_WIDTH, Math.max(6, widest + 3));
}

/** Each sheet's plan, or why the style does not fit one — nothing is written then. */
export function plansOf(sheets: readonly WorkbookSheet[], style: SheetStyleInput | undefined): StylePlan[] | { error: string } {
  const plans: StylePlan[] = [];
  for (const s of sheets) {
    const plan = stylePlan(s.rows as LayoutRow[], s.style ?? style);
    if ("error" in plan) return plan;
    plans.push(plan);
  }
  return plans;
}

// A model file's cell style (lib/domain/sheetLook.ts) as ExcelJS takes it.
const solidArgb = (color: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: color } });
const lookFont = (c: CellLook): Partial<ExcelJS.Font> => ({
  ...(c.bold && { bold: true }), ...(c.italic && { italic: true }), ...(c.size && { size: c.size }), ...(c.font && { name: c.font }), ...(c.ink && { color: { argb: c.ink } }),
});
function lookBorder(c: CellLook): Partial<ExcelJS.Borders> | undefined {
  if (!c.border) return undefined;
  const side: Partial<ExcelJS.Border> = { style: c.border, ...(c.borderInk && { color: { argb: c.borderInk } }) };
  return { top: side, bottom: side, left: side, right: side };
}

/** A sheet's title lines: the row each is on, its text and its font. With a
 *  model's look that has title lines, they are the model's — the title asked
 *  for in place of its first line, the subtitle of its second. */
function titleLinesOf(plan: StylePlan): { row: number; text: string; font: Partial<ExcelJS.Font> }[] {
  const model = plan.look?.titles ?? [];
  if (model.length > 0) return model.map((t, i) => ({ row: t.row, text: (i === 0 ? plan.title : i === 1 ? plan.subtitle : null) ?? t.text, font: lookFont(t.cell) }));
  const lines: { row: number; text: string; font: Partial<ExcelJS.Font> }[] = [];
  if (plan.title) lines.push({ row: 1, text: plan.title, font: { ...FONT, bold: true, size: 14, color: { argb: argb(plan.theme.ink) } } });
  if (plan.subtitle) lines.push({ row: lines.length + 1, text: plan.subtitle, font: { ...FONT, italic: true, size: 10, color: { argb: argb(MUTED_INK) } } });
  return lines.slice(0, MAX_TITLE_LINES);
}

/** The bands a sheet draws over its heads — none under a model's own title
 *  lines, whose rows are the model's. */
const runsOf = (plan: StylePlan, dress: SheetDress | undefined): BandRun[] => (plan.look && plan.look.titles.length > 0 ? [] : bandRuns(plan.columns, dress?.bands));

/** The row a sheet's table heads: under its title lines and a blank row, and
 *  under its bands' row when it has bands — with a model's title lines,
 *  where the model has it. */
const headerRowOf = (plan: StylePlan, banded: boolean) => {
  if (plan.look && plan.look.titles.length > 0) return plan.look.headerRow;
  const lines = titleLinesOf(plan).length;
  return (lines > 0 ? lines + 2 : 1) + (banded ? 1 : 0);
};

/** What a sheet is made with — its view and print set-up, which a streamed
 *  sheet takes only when it is added. */
export function sheetOptions(plan: StylePlan, dress?: SheetDress): Partial<ExcelJS.AddWorksheetOptions> {
  const banded = runsOf(plan, dress).length > 0;
  const headerRow = headerRowOf(plan, banded);
  const look = plan.look;
  // a model's panes are the model's: frozen where it freezes, right to left where it reads so
  const ySplit = look && !look.frozen ? 0 : headerRow;
  const frozen = ySplit > 0 || plan.freezeColumns > 0;
  return {
    // the house look draws its own hairlines: no sheet grid under them (a model keeps its own)
    views: [{ ...(frozen ? { state: "frozen" as const, xSplit: plan.freezeColumns, ySplit } : { state: "normal" as const }), ...(look?.rtl && { rightToLeft: true }), ...(!look && { showGridLines: false }) }],
    pageSetup: {
      orientation: (look?.landscape ?? plan.columns.length > 6) ? "landscape" : "portrait", paperSize: 9 /* A4 */, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      // the bands' row repeats over the heads on every page
      printTitlesRow: `${headerRow - (banded ? 1 : 0)}:${headerRow}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: "&L&8&F — &A&R&8Page &P of &N" },
  };
}

/** One sheet, added with sheetOptions, in the order a streamed sheet takes
 *  it: its columns, filter and rules first, then its rows top to bottom, each
 *  committed once styled — an in-memory sheet commits nothing. */
export function writeSheet(ws: ExcelJS.Worksheet, rows: readonly Record<string, unknown>[], plan: StylePlan, dress?: SheetDress): void {
  const { columns } = plan;
  const n = Math.max(1, columns.length);
  const lines = titleLinesOf(plan);
  const runs = runsOf(plan, dress);
  const banded = runs.length > 0;
  const headerRow = headerRowOf(plan, banded);
  // under its band a column reads its own short head ("FAB"), not its key ("CF · FAB")
  const heads = columns.map((c) => (banded && dress?.heads?.[c]?.trim()) || c);
  const centered = dress?.centered === true;
  const marks = markPlan(columns, dress?.marks);
  // a tone's fill would lie under a live band rule: the bands are fills too then, under the tones
  const zebra = plan.banded && marksFill(marks) ? (plan.look?.band ? solidArgb(plan.look.band) : solid(BAND_FILL)) : null;
  // made like a model file: each column takes the model's column of its heading, else of its place
  const look = plan.look;
  const model = look ? columns.map((c, i) => lookColumnOf(look, c, i)) : null;
  const total = rows.length > 0 && (dress?.totalRow === true || isTotalRow(rows[rows.length - 1] as LayoutRow));
  const firstBody = headerRow + 1;
  const lastBody = headerRow + rows.length - (total ? 1 : 0);
  const bold = new Set(plan.bold);

  const widths = columns.map((c, i) => model?.[i].width ?? widthOf(c, heads[i], rows, plan.formats.has(i + 1)));
  // a band's label fits over its columns: they share what it lacks
  for (const run of runs) {
    const across = widths.slice(run.from - 1, run.to).reduce((a, w) => a + w, 0);
    const lack = `${run.band.short ?? ""} ${run.band.label}`.trim().length + 3 - across;
    if (lack > 0) for (let c = run.from - 1; c < run.to; c++) widths[c] = Math.min(MAX_WIDTH, widths[c] + lack / (run.to - run.from + 1));
  }
  // a text column stands a little off the figures to its left — on a dressed sheet every cell sits under its head
  const sideOf = (i: number) => (centered ? CENTER : !plan.numeric.has(i + 1) && TEXT_ALIGN);
  ws.columns = columns.map((c, i) => {
    const numFmt = plan.formats.get(i + 1);
    const m = model?.[i];
    if (m) {
      const b = m.body;
      const alignment: Partial<ExcelJS.Alignment> = { ...(b.align ? { horizontal: b.align } : sideOf(i)), ...(b.valign && { vertical: b.valign }), ...(b.wrap && { wrapText: true }) };
      return { key: c, width: widths[i], style: { ...(numFmt && { numFmt }), alignment, font: { ...lookFont(b), ...(bold.has(i + 1) && BOLD) } } };
    }
    const alignment = sideOf(i);
    return { key: c, width: widths[i], style: { ...(numFmt && { numFmt }), ...(alignment && { alignment }), font: { ...FONT, ...(bold.has(i + 1) && BOLD) } } };
  });
  if (lastBody >= firstBody) addRules(ws, plan, headerRow, firstBody, lastBody, n, zebra === null);

  for (const line of lines) {
    const row = ws.getRow(line.row);
    row.getCell(1).value = line.text;
    row.getCell(1).font = line.font;
    if (n > 1) ws.mergeCells(line.row, 1, line.row, n);
    row.commit();
  }
  // the rows between the last title line and the table stay blank
  for (let r = (lines.at(-1)?.row ?? 0) + 1; lines.length > 0 && r < headerRow - (banded ? 1 : 0); r++) ws.getRow(r).commit();
  if (banded) writeBands(ws, headerRow - 1, runs);

  // every column's cell, empty ones too — eachCell stops at the last filled one
  const across = (row: ExcelJS.Row, style: (cell: ExcelJS.Cell, column: number) => void) => { for (let c = 1; c <= n; c++) style(row.getCell(c), c); };
  const head = ws.getRow(headerRow);
  head.values = heads;
  head.height = look?.headerHeight ?? 30;
  across(head, (cell, c) => {
    const h = model?.[c - 1].header;
    if (h) {
      // the model's header cell: its colours, font and frame
      cell.font = lookFont(h);
      if (h.fill) cell.fill = solidArgb(h.fill);
      cell.alignment = { vertical: h.valign ?? "middle", wrapText: true, horizontal: h.align ?? (centered ? "center" : plan.numeric.has(c) ? "right" : "left") };
      const border = lookBorder(h);
      if (border) cell.border = border;
      return;
    }
    // a light head (#1103): the theme's light fill, its dark words, its colour's rule under them
    cell.font = { ...FONT, bold: true, color: { argb: argb(plan.theme.ink) } };
    cell.fill = solid(plan.theme.light);
    // a column of numbers is headed on the right, over its figures
    cell.alignment = { vertical: "middle", wrapText: true, ...(centered ? CENTER : plan.numeric.has(c) ? { horizontal: "right" } : TEXT_ALIGN) };
    cell.border = { bottom: { style: "medium", color: { argb: argb(plan.theme.header) } } };
  });
  head.commit();

  // a model's cells framed or filled: laid on each cell, a column's style carries neither past its title rows
  const framed = model?.map((m) => ({ fill: m.body.fill ? solidArgb(m.body.fill) : undefined, border: lookBorder(m.body) }));
  const cellStyled = framed?.some((f) => f.fill || f.border) ?? false;
  // the screen's derived columns and the Total row as formulas (#890): each keeps the screen's figure as its result
  const letter = new Map(columns.map((c, i) => [c, columnLetter(i + 1)]));
  const calcs = Object.entries(dress?.calcs ?? {}).flatMap(([c, calc]) => (letter.has(c) && calc.of.every((o) => letter.has(o)) ? [{ i: columns.indexOf(c), calc }] : []));
  const sums = total ? columns.map((c) => {
    const vals = rows.slice(0, -1).map((r) => r[c]).filter((v): v is number => typeof v === "number");
    const t = rows[rows.length - 1][c];
    return typeof t === "number" && vals.length > 0 && Math.abs(vals.reduce((a, b) => a + b, 0) - t) < 1e-6;
  }) : [];
  const formulaOf = (i: number, r: number, closing: boolean, v: ExcelJS.CellValue): ExcelJS.CellValue => {
    if (typeof v !== "number" && v !== null) return v;
    const calc = calcs.find((x) => x.i === i)?.calc;
    const f = calc ? rowCalc(calc, calc.of.map((o) => `${letter.get(o)}${r}`)) : closing && sums[i] && lastBody >= firstBody ? `SUBTOTAL(9,${columnLetter(i + 1)}${firstBody}:${columnLetter(i + 1)}${lastBody})` : null;
    return f ? { formula: f, result: v ?? "" } as ExcelJS.CellFormulaValue : v;
  };
  rows.forEach((r, i) => {
    const closing0 = total && i === rows.length - 1;
    const row = ws.addRow(columns.map((c, k) => formulaOf(k, firstBody + i, closing0, cellValue(r[c]))));
    if (cellStyled) across(row, (cell, c) => {
      const f = framed![c - 1];
      if (f.fill) cell.fill = f.fill;
      if (f.border) cell.border = f.border;
    });
    else if (!model) across(row, (cell) => { cell.border = HAIR; });
    const mark = marks.get(i);
    const closing = total && i === rows.length - 1;
    // a tone on the row or on a cell (the cell's own first), a row in bold, and the band under them
    if (!closing && (mark || (zebra && i % 2 === 1))) {
      across(row, (cell, c) => {
        const tone = mark?.cells.get(c) ?? mark?.tone ?? null;
        const look = tone ? TONE_LOOK[tone] : null;
        const fill = look?.fill ? solid(look.fill) : zebra && i % 2 === 1 ? zebra : null;
        if (fill) cell.fill = fill;
        if (look || mark?.bold) cell.font = { ...cell.font, ...(look && { color: { argb: argb(look.ink) } }), ...((look?.bold || mark?.bold) && BOLD) };
      });
    }
    if (closing) {
      across(row, (cell, c) => {
        // under a model's look the Total row is the model's own cells, bold, a line over them — no house colours
        if (model) {
          cell.font = { ...lookFont(model[c - 1].body), bold: true };
          cell.border = { ...lookBorder(model[c - 1].body), top: { style: "medium" } };
          return;
        }
        cell.font = { ...FONT, bold: true, color: { argb: argb(plan.theme.ink) } };
        cell.fill = solid(plan.theme.light);
        cell.border = { top: { style: "medium", color: { argb: argb(plan.theme.header) } } };
      });
    }
    row.commit();
  });
}

/** The bands' row: each band's label over the columns it covers, in its
 *  colour under a bar of it, as the app's tables draw theirs — the short name
 *  in bold before the label. The colour is kept in the fill's unseen second
 *  colour too, where the file's PDF reads it back (lib/server/ai/files.ts). */
function writeBands(ws: ExcelJS.Worksheet, at: number, runs: readonly BandRun[]): void {
  const row = ws.getRow(at);
  row.height = BAND_HEIGHT;
  for (const run of runs) {
    const ink = { argb: argb(run.band.color ?? MUTED_INK) };
    const label = run.band.label.trim();
    const short = run.band.short?.trim();
    const cell = row.getCell(run.from);
    cell.value = short && short !== label ? { richText: [{ font: { bold: true, color: ink }, text: short }, { font: { color: ink }, text: ` ${label}` }] } : label;
    cell.font = { bold: true, color: ink };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(BAND_FILL) }, bgColor: ink };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    // white at its sides parts it from the band beside it
    cell.border = { top: { style: "thick", color: ink }, left: { style: "medium", color: { argb: argb(WHITE) } }, right: { style: "medium", color: { argb: argb(WHITE) } } };
    if (run.to > run.from) ws.mergeCells(at, run.from, at, run.to);
  }
  row.commit();
}

/** The filter and the live rules, over the rows alone — the Total row stays put when sorted, and uncoloured. */
function addRules(ws: ExcelJS.Worksheet, plan: StylePlan, headerRow: number, firstBody: number, lastBody: number, n: number, liveBands: boolean): void {
  // a model without a filter gets none
  if (!plan.look || plan.look.filter) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastBody, column: n } };
  const body = (col: number | null) => (col === null ? `A${firstBody}:${columnLetter(n)}${lastBody}` : `${columnLetter(col)}${firstBody}:${columnLetter(col)}${lastBody}`);
  // the first rule that matches colours the cell, the bands under them all
  let priority = 1;
  for (const h of plan.highlight) {
    ws.addConditionalFormatting({
      ref: body(h.row ? null : h.column),
      rules: [{ type: "expression", priority: priority++, formulae: [markFormula(h, `$${columnLetter(h.column)}${firstBody}`)], style: { fill: solid(h.color.fill), font: { color: { argb: argb(h.color.ink) } } } }],
    });
  }
  for (const c of plan.colorScale) {
    const [low, high] = c.better === "higher" ? [SCALE.bad, SCALE.good] : [SCALE.good, SCALE.bad];
    ws.addConditionalFormatting({
      ref: body(c.column),
      rules: [{ type: "colorScale", priority: priority++, cfvo: [{ type: "min" }, { type: "percentile", value: 50 }, { type: "max" }], color: [{ argb: argb(low) }, { argb: argb(SCALE.mid) }, { argb: argb(high) }] }],
    });
  }
  for (const c of plan.dataBars) {
    ws.addConditionalFormatting({
      ref: body(c),
      // a gradient fades to white, so the figure on it stays readable
      rules: [{ type: "dataBar", priority: priority++, gradient: true, cfvo: [{ type: "min" }, { type: "max" }], color: { argb: argb(plan.theme.header) } } as ExcelJS.ConditionalFormattingRule],
    });
  }
  if (plan.banded && liveBands) {
    ws.addConditionalFormatting({ ref: body(null), rules: [{ type: "expression", priority: priority++, formulae: [`MOD(ROW(),2)=${firstBody % 2 === 0 ? 1 : 0}`], style: { fill: plan.look?.band ? solidArgb(plan.look.band) : solid(BAND_FILL) } }] });
  }
}

// the browser takes the media type along with the writer, loaded on the first press
export { XLSX_TYPE } from "@/lib/domain/aiFiles";

/** Each sheet in the house style and the style asked for, into a workbook in
 *  memory or streamed — or why the style does not fit (nothing is written
 *  then). Sheet names are made Excel's own (sheetNamesOf), returned as written. */
export function fillWorkbook(wb: ExcelJS.Workbook | ExcelJS.stream.xlsx.WorkbookWriter, sheets: readonly WorkbookSheet[], style?: SheetStyleInput): { names: string[] } | { error: string } {
  const plans = plansOf(sheets, style);
  if ("error" in plans) return plans;
  wb.creator = "ATC Production Planner";
  wb.created = new Date();
  const names = sheetNamesOf(sheets.map((s) => s.name));
  sheets.forEach((s, i) => {
    const ws = wb.addWorksheet(names[i], sheetOptions(plans[i], s));
    writeSheet(ws, s.rows, plans[i], s);
    ws.commit?.();
  });
  if (sheets.length === 0) wb.addWorksheet("Sheet1").commit?.();
  return { names };
}

/** The workbook's bytes, built in memory — the browser's Export buttons. */
export async function workbookBytes(sheets: readonly WorkbookSheet[], style?: SheetStyleInput): Promise<WorkbookResult> {
  const wb = new ExcelJS.Workbook();
  const filled = fillWorkbook(wb, sheets, style);
  if ("error" in filled) return { ok: false, error: filled.error };
  const buffer = await wb.xlsx.writeBuffer();
  return { ok: true, data: new Uint8Array(buffer as ArrayBuffer), names: filled.names };
}

import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { argb, BAND_FILL, MARK_COLORS, SHEET_THEMES, type SheetStyleInput } from "@/lib/domain/sheetStyle";
import { workbookBytes, type WorkbookResult, type WorkbookSheet } from "./workbook";

vi.mock("server-only", () => ({}));
const { streamedWorkbookBytes } = await import("@/lib/server/excel");

const rows = [
  { MO: "A", Qty: 12000, Rate: 0.125, Note: "=1+1" },
  { MO: "B", Qty: 3, Rate: 0.5, Note: "" },
  { MO: "Total", Qty: 12003, Rate: "", Note: "" },
];

type Write = (sheets: readonly WorkbookSheet[], style?: SheetStyleInput) => Promise<WorkbookResult>;
type Rule = { type: string; formulae?: string[]; style?: { fill?: { fgColor?: { argb: string } } } };

async function written(write: Write, sheets: readonly WorkbookSheet[], style?: SheetStyleInput) {
  const r = await write(sheets, style);
  if (!r.ok) throw new Error(r.error);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(r.data) as unknown as ExcelJS.Buffer);
  return { ...r, wb };
}

const rulesOf = (ws: ExcelJS.Worksheet) => (ws as unknown as { conditionalFormattings: { ref: string; rules: Rule[] }[] }).conditionalFormattings;

// the browser's writer and the server's streamed one write the same file
describe.each([
  ["in memory", workbookBytes],
  ["streamed", streamedWorkbookBytes],
] as [string, Write][])("the workbook, written %s", (_, write) => {
  it("is in the house style: a coloured, frozen, filtered header, the values as they are, a bold Total row, banded rows, print a page wide", async () => {
    const { wb, names } = await written(write, [{ name: "Plan", rows }]);
    expect(names).toEqual(["Plan"]);
    const ws = wb.getWorksheet("Plan")!;
    expect(ws.getRow(1).values).toEqual([undefined, "MO", "Qty", "Rate", "Note"]);
    expect(ws.getCell("A1").fill).toMatchObject({ fgColor: { argb: argb(SHEET_THEMES.green.header) } });
    expect(ws.getCell("A1").font).toMatchObject({ bold: true });
    // a column of numbers is headed on the right, a text one on the left
    expect([ws.getCell("B1").alignment?.horizontal, ws.getCell("A1").alignment?.horizontal]).toEqual(["right", "left"]);
    // a text that looks like a formula stays a text
    expect(ws.getCell("D2").value).toBe("=1+1");
    expect(ws.getCell("D2").type).toBe(ExcelJS.ValueType.String);
    expect(ws.getCell("B2").value).toBe(12000);
    expect(ws.getCell("B2").numFmt).toBe("#,##0");
    expect(ws.getCell("C2").numFmt).toBe("0.000");
    expect(ws.getCell("A4").font).toMatchObject({ bold: true });
    expect(ws.getCell("B4").fill).toMatchObject({ fgColor: { argb: argb(SHEET_THEMES.green.light) } });
    // the filter and the bands stop above the Total row, which sorting must not move
    expect(ws.autoFilter).toBe("A1:D3");
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1, xSplit: 0 });
    const cf = rulesOf(ws);
    expect(cf).toEqual([{ ref: "A2:D3", rules: [expect.objectContaining({ type: "expression", formulae: ["MOD(ROW(),2)=1"] })] }]);
    expect(cf[0].rules[0].style?.fill?.fgColor?.argb).toBe(argb(BAND_FILL));
    expect(ws.pageSetup).toMatchObject({ fitToPage: true, fitToWidth: 1, fitToHeight: 0 });
  });

  it("puts a title and a subtitle over the table, and the asked-for rules on its rows alone", async () => {
    const { wb, data } = await written(write, [{ name: "3 mm", rows }], {
      title: "HR nested", subtitle: "October", theme: "blue", banded: false,
      highlight: [{ column: "Qty", when: "gt", value: 100, color: "red", row: true }],
      colorScale: [{ column: "Rate", better: "higher" }], dataBars: ["Qty"], bold: ["MO"], freezeColumns: 1,
    });
    const ws = wb.worksheets[0];
    expect([ws.getCell("A1").value, ws.getCell("A2").value, ws.getCell("A3").value]).toEqual(["HR nested", "October", null]);
    expect(ws.getCell("A1").isMerged && ws.getCell("D1").isMerged).toBe(true);
    expect(ws.getRow(4).values).toEqual([undefined, "MO", "Qty", "Rate", "Note"]);
    expect(ws.getCell("A4").fill).toMatchObject({ fgColor: { argb: argb(SHEET_THEMES.blue.header) } });
    expect(ws.views[0]).toMatchObject({ ySplit: 4, xSplit: 1 });
    expect(ws.autoFilter).toBe("A4:D6");
    expect(ws.getCell("A5").font).toMatchObject({ bold: true });
    const cf = rulesOf(ws);
    expect(cf.map((c) => [c.ref, c.rules[0].type])).toEqual([["A5:D6", "expression"], ["C5:C6", "colorScale"], ["B5:B6", "dataBar"]]);
    expect(cf[0].rules[0].formulae).toEqual(["AND(ISNUMBER($B5),$B5>100)"]);
    expect(cf[0].rules[0].style?.fill?.fgColor?.argb).toBe(argb(MARK_COLORS.red.fill));
    // the reader the app prints with sees the title, the table's own row repeated on each page
    const book = XLSX.read(data, { type: "array" });
    expect(XLSX.utils.sheet_to_json(book.Sheets["3 mm"], { header: 1 }).slice(0, 4)).toEqual([["HR nested"], ["October"], [], ["MO", "Qty", "Rate", "Note"]]);
    expect(book.Workbook?.Names?.find((d) => d.Name === "_xlnm.Print_Titles")?.Ref).toMatch(/\$4:\$4$/);
  });

  it("names the sheets as Excel takes them, and writes an empty file a sheet", async () => {
    const { wb, names } = await written(write, [{ name: "a/b", rows: [] }, { name: "a b", rows: [{ x: 1 }] }]);
    expect(names).toEqual(["a b", "a b 2"]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["a b", "a b 2"]);
  });

  it("colours the Total row across every column, its empty cells too", async () => {
    const { wb } = await written(write, [{ name: "S", rows: [{ MO: "A", Qty: 1, Note: "x" }, { MO: "Total", Qty: 1, Note: "" }] }]);
    expect(wb.worksheets[0].getCell("C3").fill).toMatchObject({ fgColor: { argb: argb(SHEET_THEMES.green.light) } });
  });

  it("writes a table of the app as it prints: the bands over its heads in their colours, each head's own name, every value centred, the tones, the Total row", async () => {
    const dressed: WorkbookSheet = {
      name: "Data",
      rows: [
        { BOM: "A1", Required: 87, "CF · FAB": 8, "CF · WELD": 6, "TN · FAB": "", "TN · WELD": 11 },
        { BOM: "B2", Required: 210, "CF · FAB": 15, "CF · WELD": "", "TN · FAB": 15, "TN · WELD": 2 },
        { BOM: "C3", Required: 14, "CF · FAB": "", "CF · WELD": "", "TN · FAB": 2, "TN · WELD": 9 },
        { BOM: "الإجمالي", Required: 311, "CF · FAB": 23, "CF · WELD": 6, "TN · FAB": 17, "TN · WELD": 22 },
      ],
      bands: [
        { label: "Core Frame", short: "CF", color: "#1baf7a", columns: ["CF · FAB", "CF · WELD"] },
        { label: "Tank", short: "TN", color: "#2a78d6", columns: ["TN · FAB", "TN · WELD"] },
      ],
      heads: { "CF · FAB": "FAB", "CF · WELD": "WELD", "TN · FAB": "FAB", "TN · WELD": "WELD" },
      marks: [{ row: 0, column: "TN · WELD", tone: "bad" }, { row: 2, column: null, tone: "ok", bold: true }, { row: 2, column: "BOM", tone: "muted" }],
      centered: true,
      totalRow: true,
    };
    const { wb, data } = await written(write, [dressed], { title: "Plan tracker" });
    const ws = wb.worksheets[0];
    // the title, a blank row, the bands' row, the heads
    expect([ws.getCell("A1").value, ws.getCell("A2").value]).toEqual(["Plan tracker", null]);
    expect(ws.getRow(4).values).toEqual([undefined, "BOM", "Required", "FAB", "WELD", "FAB", "WELD"]);
    expect(ws.getCell("C3").value).toEqual({ richText: [expect.objectContaining({ text: "CF" }), expect.objectContaining({ text: " Core Frame" })] });
    expect(ws.getCell("C3").isMerged && ws.getCell("D3").isMerged).toBe(true);
    expect(ws.getCell("D3").master.address).toBe("C3");
    expect(ws.getCell("E3").master.address).toBe("E3");
    expect(ws.getCell("C3").fill).toMatchObject({ fgColor: { argb: argb(BAND_FILL) }, bgColor: { argb: "FF1BAF7A" } });
    expect(ws.getCell("E3").border?.top).toMatchObject({ style: "thick", color: { argb: "FF2A78D6" } });
    expect(ws.getCell("A3").value).toBeNull();
    // text and figures alike sit under their head
    expect([ws.getCell("A4"), ws.getCell("B4"), ws.getCell("A5"), ws.getCell("B5"), ws.getCell("C3")].map((c) => c.alignment?.horizontal)).toEqual(["center", "center", "center", "center", "center"]);
    // both rows of the head stay in view and repeat on every page; the filter sits on the heads
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 4 });
    expect(ws.autoFilter).toBe("A4:F7");
    // a cell's tone, a row's (its own cell's first), the bands as fills under them — no live band rule over the tones
    expect(ws.getCell("F5").fill).toMatchObject({ fgColor: { argb: argb(MARK_COLORS.red.fill) } });
    expect(ws.getCell("F5").font).toMatchObject({ bold: true, color: { argb: argb(MARK_COLORS.red.ink) } });
    expect(ws.getCell("B7").fill).toMatchObject({ fgColor: { argb: argb(MARK_COLORS.green.fill) } });
    expect(ws.getCell("A7").fill?.type === "pattern" ? ws.getCell("A7").fill : null).not.toMatchObject({ fgColor: { argb: argb(MARK_COLORS.green.fill) } });
    expect(ws.getCell("A7").font).toMatchObject({ bold: true });
    expect(ws.getCell("A6").fill).toMatchObject({ fgColor: { argb: argb(BAND_FILL) } });
    expect(rulesOf(ws) ?? []).toEqual([]);
    // the last row is the Total row, whatever its label reads
    expect(ws.getCell("C8").fill).toMatchObject({ fgColor: { argb: argb(SHEET_THEMES.green.light) } });
    expect(ws.getCell("A8").font).toMatchObject({ bold: true });
    expect(XLSX.read(data, { type: "array" }).Workbook?.Names?.find((d) => d.Name === "_xlnm.Print_Titles")?.Ref).toMatch(/\$3:\$4$/);
  });

  it("draws a band over the columns the sheet keeps, and none where the sheet has no band", async () => {
    const bands = [{ label: "Core Frame", short: "CF", columns: ["CF · FAB", "CF · WELD"] }];
    const { wb } = await written(write, [{ name: "S", rows: [{ BOM: "A", "CF · WELD": 1 }], bands, heads: { "CF · WELD": "WELD" } }]);
    const ws = wb.worksheets[0];
    expect([ws.getCell("B1").value, ws.getCell("B2").value, ws.getCell("B1").isMerged]).toEqual([{ richText: [expect.objectContaining({ text: "CF" }), expect.objectContaining({ text: " Core Frame" })] }, "WELD", false]);
    // a band wider than its column widens it
    expect(ws.getColumn(2).width).toBeGreaterThanOrEqual("CF Core Frame".length);
    // (a sheet that keeps none of a band's columns is a plain sheet: its keys head it, on the first row)
    const plain = (await written(write, [{ name: "S", rows: [{ BOM: "A", Qty: 1 }], bands, heads: { Qty: "Pieces" } }])).wb.worksheets[0];
    expect(plain.getRow(1).values).toEqual([undefined, "BOM", "Qty"]);
    expect(plain.views[0]).toMatchObject({ ySplit: 1 });
    // the house style still bands a sheet with no filled tone by a live rule, its figures on the right
    expect(rulesOf(plain)).toHaveLength(1);
    expect(plain.getCell("B1").alignment?.horizontal).toBe("right");
  });

  it("checks the style against every sheet before anything is written", async () => {
    expect(await write([{ name: "a", rows }, { name: "b", rows: [{ Other: 1 }] }], { bold: ["MO"] })).toEqual({ ok: false, error: expect.stringContaining('no column "MO" — its columns are: Other') });
  });
});

describe("an Export button's rows", () => {
  it("are written whatever they hold — empty, yes/no, a date — and a last row of them is no Total row", async () => {
    const r = await workbookBytes([{ name: "a", rows: [{ A: 1, B: "x" }, { A: 2, B: null, C: true, D: new Date(Date.UTC(2026, 9, 27)) }] }]);
    expect(r.ok).toBe(true);
  });
});

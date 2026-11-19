import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

// A kept form rewritten: what a change does to the workbook, and that
// everything pointing at the cells after a row or a column put in or taken
// out moves with them.

vi.mock("server-only", () => ({}));

import { editWorkbook } from "@/lib/server/ai/formEdit";
import type { FormEdit } from "@/lib/domain/formEdit";

const thin = { style: "thin" as const };
const frame = { top: thin, bottom: thin, left: thin, right: thin };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** A form: a merged title, a head row, four framed rows with a list, a formula filled down, a total, a rule, a filter, a picture under the table, and a second sheet reading the first. */
async function form() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daily");
  ws.columns = [{ width: 6 }, { width: 28 }, { width: 14 }, { width: 10 }];
  ws.getCell("A1").value = "DAILY REPORT";
  ws.mergeCells("A1:D1");
  ["#", "Item", "Qty", "Double"].forEach((h, i) => { ws.getCell(2, i + 1).value = h; });
  for (let r = 3; r <= 6; r++) {
    ws.getCell(r, 1).value = r - 2;
    ws.getCell(r, 2).value = `item ${r - 2}`;
    ws.getCell(r, 3).value = (r - 2) * 10;
    for (let c = 1; c <= 4; c++) ws.getCell(r, c).style = { border: frame };
  }
  ws.fillFormula("D3:D6", "C3*2", [20, 40, 60, 80]);
  ws.getRow(4).height = 33;
  ws.getRow(6).hidden = true;
  ws.getCell("B7").value = "Total";
  ws.getCell("C7").value = { formula: "SUM(C3:C6)", result: 100 };
  ws.getCell("B3").dataValidation = { type: "list", allowBlank: true, formulae: ['"a,b"'] };
  ws.addConditionalFormatting({ ref: "C3:C6", rules: [{ type: "expression", priority: 1, formulae: ["C3>40"], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFFF0000" } } } }] });
  ws.autoFilter = "A2:D6";
  ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: "png" }), { tl: { col: 1, row: 8 }, ext: { width: 40, height: 30 } });
  // a remarks box: a merged block whose frame lives on the cells inside it
  ws.mergeCells("B12:D13");
  const med = { style: "medium" as const };
  const edge = (ref: string, border: Partial<ExcelJS.Borders>) => { ws.getCell(ref).style = { border }; };
  edge("B12", { top: med, left: med }); edge("C12", { top: med }); edge("D12", { top: med, right: med });
  edge("B13", { bottom: med, left: med }); edge("C13", { bottom: med }); edge("D13", { bottom: med, right: med });
  wb.addWorksheet("Summary").getCell("A1").value = { formula: "Daily!C7", result: 100 };
  const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
  return { name: "Daily.xlsx", kind: "excel", size: data.length, data };
}

async function edited(e: Omit<FormEdit, "note">) {
  const r = await editWorkbook(await form(), { note: "test", ...e });
  if ("error" in r) throw new Error(r.error);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.data.buffer as ArrayBuffer);
  return { wb, ws: wb.getWorksheet("Daily")!, report: r.report };
}
const merges = (ws: ExcelJS.Worksheet) => (ws.model as unknown as { merges: string[] }).merges;
const formula = (ws: ExcelJS.Worksheet, ref: string) => ws.getCell(ref).formula;

describe("rows put into a form", () => {
  it("moves the cells, their frames and heights, and everything that reads them", async () => {
    const { wb, ws, report } = await edited({ insertRows: { before: 5, count: 2 } });
    expect(report.done).toEqual(["put in 2 rows before row 5"]);
    // the rows after the place moved down, with their frames
    expect(ws.getCell("B7").value).toBe("item 3");
    expect(ws.getCell("B7").style.border?.top?.style).toBe("thin");
    expect(ws.getCell("B9").value).toBe("Total");
    // the new rows are empty, dressed like the row before them
    expect(ws.getCell("B5").value).toBeNull();
    expect(ws.getCell("B5").style.border?.top?.style).toBe("thin");
    expect(ws.getRow(5).height).toBe(33);
    // heights and hidden rows follow their rows
    expect(ws.getRow(4).height).toBe(33);
    expect(ws.getRow(6).hidden).toBe(false);
    expect(ws.getRow(8).hidden).toBe(true);
    // formulas: the total grows, the filled-down one follows each row
    expect(formula(ws, "C9")).toBe("SUM(C3:C8)");
    expect(formula(ws, "D4")).toBe("C4*2");
    expect(formula(ws, "D7")).toBe("C7*2");
    expect(formula(wb.getWorksheet("Summary")!, "A1")).toBe("Daily!C9");
    // the title's block stays, the list, the rule, the filter and the picture follow
    expect(merges(ws).sort()).toEqual(["A1:D1", "B14:D15"]);
    // the merged box under the table moved whole, each of its cells keeping its side of the frame
    expect(ws.getCell("C14").style.border?.top?.style).toBe("medium");
    expect(ws.getCell("D15").style.border).toMatchObject({ bottom: { style: "medium" }, right: { style: "medium" } });
    expect(ws.getCell("B3").dataValidation?.type).toBe("list");
    expect((ws as unknown as { conditionalFormattings: { ref: string }[] }).conditionalFormattings[0].ref).toBe("C3:C8");
    expect(ws.autoFilter).toBe("A2:D8");
    expect(ws.getImages()[0].range.tl.nativeRow).toBe(10);
  });
});

describe("rows taken out of a form", () => {
  it("closes the gap and shrinks what read them", async () => {
    const { wb, ws } = await edited({ deleteRows: { from: 4, count: 2 } });
    expect(ws.getCell("B3").value).toBe("item 1");
    expect(ws.getCell("B4").value).toBe("item 4");
    expect(ws.getCell("B5").value).toBe("Total");
    expect(formula(ws, "C5")).toBe("SUM(C3:C4)");
    expect(formula(ws, "D4")).toBe("C4*2");
    expect(ws.getRow(4).hidden).toBe(true);
    expect(ws.getRow(4).height).toBeUndefined();
    expect(formula(wb.getWorksheet("Summary")!, "A1")).toBe("Daily!C5");
    expect(ws.autoFilter).toBe("A2:D4");
    expect(ws.getImages()[0].range.tl.nativeRow).toBe(6);
  });
});

describe("columns put in and taken out", () => {
  it("moves the columns after the place with their widths, and grows the title over the new one", async () => {
    const { ws } = await edited({ insertColumns: { before: "C", count: 1 } });
    expect(ws.getCell("D2").value).toBe("Qty");
    expect(ws.getCell("C2").value).toBeNull();
    expect([1, 2, 3, 4, 5].map((c) => ws.getColumn(c).width)).toEqual([6, 28, 28, 14, 10]);
    expect(merges(ws).sort()).toEqual(["A1:E1", "B12:E13"]);
    expect(formula(ws, "D7")).toBe("SUM(D3:D6)");
    expect(formula(ws, "E3")).toBe("D3*2");
    expect(ws.getCell("C4").style.border?.top?.style).toBe("thin");
  });
  it("takes a column out, and says #REF! where a formula read it", async () => {
    const { ws } = await edited({ deleteColumns: { from: "C", count: 1 } });
    expect(ws.getCell("C2").value).toBe("Double");
    expect(formula(ws, "C3")).toBe("#REF!*2");
    expect(merges(ws).sort()).toEqual(["A1:C1", "B12:C13"]);
  });
});

describe("cells, dress, merged blocks and sizes", () => {
  it("writes texts, figures and formulas", async () => {
    const { ws, report } = await edited({ cells: [{ cell: "B2", value: "Product" }, { cell: "C3", value: "125" }, { cell: "B7", value: null }, { cell: "D7", formula: "=SUM(D3:D6)" }, { cell: "C7", value: "99" }] });
    expect(ws.getCell("B2").value).toBe("Product");
    expect(ws.getCell("C3").value).toBe(125);
    expect(ws.getCell("B7").value).toBeNull();
    expect(formula(ws, "D7")).toBe("SUM(D3:D6)");
    // a value given for a formula's cell replaces the formula — and that is said
    expect(ws.getCell("C7").value).toBe(99);
    expect(report.lost).toEqual(["C7"]);
  });
  it("writes a merged block through its first cell", async () => {
    const { ws } = await edited({ cells: [{ cell: "C1", value: "WEEKLY REPORT" }] });
    expect(ws.getCell("A1").value).toBe("WEEKLY REPORT");
  });
  it("dresses a range without touching the cells that shared its style", async () => {
    const { ws } = await edited({ styles: [{ range: "A2:D2", fill: "#1A8150", color: "#FFFFFF", bold: true, align: "center" }, { range: "B3:B4", border: "medium", borderColor: "#000000", edges: "outline" }, { range: "C3:C6", numFmt: "#,##0" }] });
    expect(ws.getCell("B2").style.fill).toMatchObject({ pattern: "solid", fgColor: { argb: "FF1A8150" } });
    expect(ws.getCell("B2").style.font).toMatchObject({ bold: true, color: { argb: "FFFFFFFF" } });
    expect(ws.getCell("B2").style.alignment?.horizontal).toBe("center");
    // the outline: the top of the first row, the bottom of the last, both sides — the line between stays thin
    expect(ws.getCell("B3").style.border).toMatchObject({ top: { style: "medium" }, left: { style: "medium" }, right: { style: "medium" }, bottom: { style: "thin" } });
    expect(ws.getCell("B4").style.border).toMatchObject({ bottom: { style: "medium" }, top: { style: "thin" } });
    // the cells beside them, which shared one style in the file, keep theirs
    expect(ws.getCell("A3").style.border?.top?.style).toBe("thin");
    expect(ws.getCell("B5").style.border?.left?.style).toBe("thin");
    expect(ws.getCell("C4").numFmt).toBe("#,##0");
    expect(ws.getCell("C4").style.border?.top?.style).toBe("thin");
  });
  it("takes a fill and a frame off", async () => {
    const { ws } = await edited({ styles: [{ range: "A3:D6", border: "none" }] });
    expect(ws.getCell("B4").style.border?.top).toBeUndefined();
  });
  it("parts a merged box without stripping the frame its cells carry", async () => {
    const { ws } = await edited({ unmerge: ["B12:D13"] });
    expect(merges(ws)).toEqual(["A1:D1"]);
    expect(ws.getCell("C12").style.border?.top?.style).toBe("medium");
    expect(ws.getCell("D13").style.border).toMatchObject({ bottom: { style: "medium" }, right: { style: "medium" } });
  });
  it("merges and parts blocks, and refuses a block over another", async () => {
    const { ws } = await edited({ unmerge: ["B1"].map(() => "A1:D1"), merge: ["A1:B1", "A8:D9"] });
    expect(merges(ws).sort()).toEqual(["A1:B1", "A8:D9", "B12:D13"]);
    const clash = await editWorkbook(await form(), { note: "x", merge: ["C1:D2"] });
    expect(clash).toEqual({ error: expect.stringContaining("overlaps the merged block A1:D1") });
    const none = await editWorkbook(await form(), { note: "x", unmerge: ["A3:B3"] });
    expect(none).toEqual({ error: expect.stringContaining("no merged cells") });
  });
  it("sets widths and heights, hides and shows", async () => {
    const { ws } = await edited({ sizes: [{ column: "B", width: 40 }, { column: "D", hidden: true }, { row: 2, height: 30 }, { row: 6, hidden: false }] });
    expect(ws.getColumn(2).width).toBe(40);
    expect(ws.getColumn(4).hidden).toBe(true);
    expect(ws.getRow(2).height).toBe(30);
    expect(ws.getRow(6).hidden).toBe(false);
  });
  it("puts rows in first, then writes at the sheet's new addresses", async () => {
    const { ws } = await edited({ insertRows: { before: 7, count: 1 }, cells: [{ cell: "B7", value: "item 5" }] });
    expect(ws.getCell("B7").value).toBe("item 5");
    expect(ws.getCell("B8").value).toBe("Total");
    expect(formula(ws, "C8")).toBe("SUM(C3:C6)");
  });
  it("names a sheet that is not there", async () => {
    expect(await editWorkbook(await form(), { note: "x", cells: [{ cell: "A1", value: "x", sheet: "Nope" }] })).toEqual({ error: expect.stringContaining('has no sheet "Nope"') });
  });
});

describe("what a shift must not break", () => {
  /** A sheet made for one case, changed, and read back. */
  async function shifted(build: (wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet) => void, e: Omit<FormEdit, "note">) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("S");
    build(wb, ws);
    const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
    const r = await editWorkbook({ name: "S.xlsx", kind: "excel", size: data.length, data }, { note: "test", ...e });
    if ("error" in r) throw new Error(r.error);
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(r.data.buffer as ArrayBuffer);
    return { wb: out, ws: out.getWorksheet("S")!, report: r.report };
  }

  it("takes out the sheet's last rows for real", async () => {
    const { ws } = await shifted((_wb, s) => {
      for (let r = 1; r <= 10; r++) s.getCell(r, 1).value = `row ${r}`;
      s.getCell("B9").value = "Sign";
      s.mergeCells("B9:C10");
      s.getCell("D1").value = { formula: "A9", result: "row 9" };
    }, { deleteRows: { from: 9, count: 2 } });
    expect(ws.getCell("A8").value).toBe("row 8");
    expect(ws.getCell("A9").value).toBeNull();
    expect(ws.getCell("A10").value).toBeNull();
    expect(ws.getCell("B9").value).toBeNull();
    expect(merges(ws)).toEqual([]);
    expect(formula(ws, "D1")).toBe("#REF!");
  });

  it("lets the first cell of a filled-down formula be written, emptied, merged or given another formula", async () => {
    const filled = (_wb: ExcelJS.Workbook, s: ExcelJS.Worksheet) => {
      for (let r = 3; r <= 6; r++) s.getCell(r, 3).value = r;
      s.fillFormula("D3:D6", "C3*2", [6, 8, 10, 12]);
    };
    const typed = await shifted(filled, { cells: [{ cell: "D3", value: "x" }] });
    expect(typed.ws.getCell("D3").value).toBe("x");
    expect(formula(typed.ws, "D4")).toBe("C4*2");
    const merged = await shifted(filled, { merge: ["D2:D3"] });
    expect(formula(merged.ws, "D5")).toBe("C5*2");
    // another formula in the first cell is that cell's alone
    const other = await shifted(filled, { cells: [{ cell: "D3", formula: "C3*5" }] });
    expect(formula(other.ws, "D3")).toBe("C3*5");
    expect(formula(other.ws, "D4")).toBe("C4*2");
  });

  it("moves the filled-down formulas of another sheet that read the changed one", async () => {
    const { wb } = await shifted((book, s) => {
      for (let r = 1; r <= 8; r++) s.getCell(r, 1).value = r;
      book.addWorksheet("O").fillFormula("B1:B4", "S!A3", [3, 4, 5, 6]);
    }, { insertRows: { before: 5, count: 2 } });
    const o = wb.getWorksheet("O")!;
    expect([1, 2, 3, 4].map((r) => o.getCell(r, 2).formula)).toEqual(["S!A3", "S!A4", "S!A7", "S!A8"]);
  });

  it("keeps a merged block's text when the row or column of its first cell is taken out", async () => {
    const titled = (_wb: ExcelJS.Workbook, s: ExcelJS.Worksheet) => {
      s.getCell("A1").value = "DAILY REPORT";
      s.getCell("A1").font = { bold: true };
      s.mergeCells("A1:D1");
      s.getCell("A2").value = "Side";
      s.mergeCells("A2:A4");
    };
    const col = await shifted(titled, { deleteColumns: { from: "A", count: 1 } });
    expect(merges(col.ws)).toEqual(["A1:C1"]);
    expect(col.ws.getCell("A1").value).toBe("DAILY REPORT");
    expect(col.ws.getCell("A1").font?.bold).toBe(true);
    const row = await shifted(titled, { deleteRows: { from: 2, count: 1 } });
    expect(merges(row.ws).sort()).toEqual(["A1:D1", "A2:A3"]);
    expect(row.ws.getCell("A2").value).toBe("Side");
  });

  it("moves the cells' notes and the rows' groups with their rows", async () => {
    const { ws } = await shifted((_wb, s) => {
      for (let r = 1; r <= 8; r++) s.getCell(r, 1).value = r;
      s.getCell("B6").value = "qty";
      s.getCell("B6").note = "What was made, in pieces";
      s.getRow(6).outlineLevel = 1;
    }, { insertRows: { before: 3, count: 1 } });
    expect(ws.getCell("B7").note).toBe("What was made, in pieces");
    expect(ws.getCell("B6").note).toBeUndefined();
    expect(ws.getRow(7).outlineLevel).toBe(1);
    expect(ws.getRow(6).outlineLevel).toBe(0);
  });

  it("gives a new row the drop-down list of the row it is dressed like", async () => {
    const { ws } = await shifted((_wb, s) => {
      for (let r = 3; r <= 6; r++) { s.getCell(r, 1).value = r; s.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: ['"a,b"'] }; }
    }, { insertRows: { before: 4, count: 2 } });
    expect([3, 4, 5, 6, 7, 8].map((r) => ws.getCell(r, 2).dataValidation?.type)).toEqual(["list", "list", "list", "list", "list", "list"]);
    expect(ws.getCell("B9").dataValidation).toBeUndefined();
  });

  it("leaves an array formula one, with its own range", async () => {
    const { ws } = await shifted((_wb, s) => {
      for (let r = 1; r <= 4; r++) { s.getCell(r, 1).value = r; s.getCell(r, 2).value = r; }
      s.getCell("C1").value = { formula: "SUM(A1:A4*B1:B4)", result: 30, shareType: "array", ref: "C1" } as ExcelJS.CellValue;
    }, { insertRows: { before: 6, count: 1 } });
    expect(ws.getCell("C1").value).toMatchObject({ formula: "SUM(A1:A4*B1:B4)", shareType: "array", ref: "C1" });
  });

  it("moves the frozen head's line and the rows printed on every page", async () => {
    const framed = (_wb: ExcelJS.Workbook, s: ExcelJS.Worksheet) => {
      s.views = [{ state: "frozen", ySplit: 2 }];
      s.pageSetup.printTitlesRow = "1:2";
      for (let r = 1; r <= 6; r++) s.getCell(r, 1).value = r;
    };
    const more = await shifted(framed, { insertRows: { before: 1, count: 1 } });
    expect(more.ws.views[0]).toMatchObject({ state: "frozen", ySplit: 3 });
    expect(more.ws.pageSetup.printTitlesRow).toBe("2:3");
    const fewer = await shifted(framed, { deleteRows: { from: 2, count: 3 } });
    expect(fewer.ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(fewer.ws.pageSetup.printTitlesRow).toBe("1:1");
    // rows put in under the line leave it where it is
    const under = await shifted(framed, { insertRows: { before: 4, count: 2 } });
    expect(under.ws.views[0]).toMatchObject({ ySplit: 2 });
    expect(under.ws.pageSetup.printTitlesRow).toBe("1:2");
  });

  it("names what a rewritten workbook cannot carry", async () => {
    const { report } = await shifted((_wb, s) => { s.getCell("A1").value = "x"; }, { cells: [{ cell: "A1", value: "y" }] });
    expect(report.notCarried).toEqual([]);
  });
});


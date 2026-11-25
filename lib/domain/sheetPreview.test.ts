import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  PREVIEW_ROW_H, decodeAddr, previewBook, previewBoxes, previewCover, previewFind, previewSheet, previewSheetIndex, previewText, previewWindow, type RawSheet,
} from "./sheetPreview";

/** A workbook as the browser reads the uploaded file: written, then read back. */
function book(sheets: Record<string, { rows: unknown[][]; merges?: string[] }>, hidden: string[] = []) {
  const wb = XLSX.utils.book_new();
  for (const [name, s] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    if (s.merges) ws["!merges"] = s.merges.map((m) => XLSX.utils.decode_range(m));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ name: n, Hidden: hidden.includes(n) ? 1 : 0 })) };
  const data = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return XLSX.read(new Uint8Array(data), { sheetRows: 5000, dateNF: "dd/mm/yyyy", cellFormula: false, cellHTML: false });
}

describe("the uploaded sheet, as Excel shows it", () => {
  const wb = book({
    "Transformers (TR)": {
      rows: [
        ["Daily Production Report — 23 Nov 2026"],
        [],
        ["SOI", "MO NO.", "CF Core Frame", null, "TC Top Cover"],
        [null, null, "FAB", "WELD", "FAB"],
        ["S01", "PF01/MO/1", 3, 2.5, "-"],
        ["S02", "PF01/MO/2", null, 1200, true],
      ],
      merges: ["A1:E1", "C3:D3", "A3:A4"],
    },
    Attendance: { rows: [["Department", "Present"], ["Fabrication", 36]] },
    Empty: { rows: [] },
  }, ["Attendance"]);
  const sheets = previewBook(wb);
  const tr = sheets[0];

  it("every sheet in its tabs' order, a hidden one marked", () => {
    expect(sheets.map((s) => [s.name, s.hidden, s.rows, s.cols])).toEqual([["Transformers (TR)", false, 6, 5], ["Attendance", true, 2, 2], ["Empty", false, 0, 0]]);
  });

  it("the cells' texts where Excel puts them, numbers apart from words", () => {
    expect(tr.cells[4][1]).toEqual({ t: "PF01/MO/1" });
    expect(tr.cells[4][2]).toEqual({ t: "3", n: true });
    expect(tr.cells[4][3]).toEqual({ t: "2.5", n: true });
    expect(tr.cells[5][3]).toEqual({ t: "1200", n: true });
    expect(tr.cells[5][4]).toEqual({ t: "TRUE" });
    expect(tr.cells[5][2]).toBeUndefined();
    expect(tr.cells[1]).toBeUndefined();
  });

  it("the merged headings, each once at its full size", () => {
    expect(tr.merges).toEqual([{ r: 0, c: 0, rows: 1, cols: 5 }, { r: 2, c: 2, rows: 1, cols: 2 }, { r: 2, c: 0, rows: 2, cols: 1 }]);
    const boxes = previewBoxes(tr, previewCover(tr), { r0: 0, r1: tr.rows, c0: 0, c1: tr.cols });
    // 6 × 5 cells, less the 4 + 1 + 1 cells the three merged ranges cover beyond their first
    expect(boxes).toHaveLength(30 - 6);
    const title = boxes.find((b) => b.r === 0 && b.c === 0)!;
    expect(title).toMatchObject({ left: 0, top: 0, width: tr.starts[5], height: PREVIEW_ROW_H, cell: { t: "Daily Production Report — 23 Nov 2026" } });
    expect(boxes.find((b) => b.r === 2 && b.c === 0)).toMatchObject({ height: 2 * PREVIEW_ROW_H, width: tr.widths[0] });
    expect(boxes.some((b) => b.r === 3 && b.c === 0)).toBe(false);
    expect(new Set(boxes.map((b) => b.key)).size).toBe(boxes.length);
  });

  it("a merged range reaching into the view is drawn though it starts above it", () => {
    const boxes = previewBoxes(tr, previewCover(tr), { r0: 3, r1: 5, c0: 0, c1: 2 });
    expect(boxes.find((b) => b.key.startsWith("m"))).toMatchObject({ r: 2, c: 0, top: 2 * PREVIEW_ROW_H });
  });

  it("a column is as wide as its longest text, a title across the sheet aside", () => {
    expect(tr.widths[1]).toBeGreaterThan(tr.widths[2]);
    expect(tr.widths[0]).toBeLessThan(80);
    expect(tr.starts).toHaveLength(tr.cols + 1);
    expect(tr.starts[tr.cols]).toBe(tr.widths.reduce((a, b) => a + b, 0));
  });

  it("finds the words typed, whatever their case", () => {
    expect(previewFind(tr, "pf01/mo")).toEqual([{ r: 4, c: 1 }, { r: 5, c: 1 }]);
    expect(previewFind(tr, "  ")).toEqual([]);
    expect(previewFind(tr, "o", 2)).toHaveLength(2);
  });

  it("a line's sheet by its name, spaces and case aside", () => {
    expect(previewSheetIndex(sheets, "Attendance")).toBe(1);
    expect(previewSheetIndex(sheets, " transformers  (tr) ")).toBe(0);
    expect(previewSheetIndex(sheets, "Sheet9")).toBe(-1);
    expect(previewSheetIndex(sheets, "")).toBe(-1);
  });
});

describe("a long sheet", () => {
  it("is drawn up to the limits, and says it holds more", () => {
    const ws: RawSheet = { "!ref": "A1:C3", "!fullref": "A1:C900", A1: { t: "s", v: "x" }, C3: { t: "n", v: 5 }, D1: { t: "s", v: "beyond" }, A4: { t: "s", v: "below" } };
    const s = previewSheet("Big", ws, false, 3, 3);
    expect([s.rows, s.cols, s.cut]).toEqual([3, 3, true]);
    expect(previewSheet("Small", { A1: { t: "s", v: "x" } }).cut).toBe(false);
    // a range that runs on empty (formatting to the sheet's foot) is not "more"
    expect(previewSheet("Formatted", { "!fullref": "A1:C99999", A1: { t: "s", v: "x" } }).cut).toBe(false);
  });

  it("only the rows and columns in view are drawn", () => {
    const s = { rows: 4000, cols: 60, starts: Array.from({ length: 61 }, (_, i) => i * 80) };
    const w = previewWindow(s, 2600, 800, 520, 640, 4);
    expect(w).toEqual({ r0: 96, r1: 124, c0: 8, c1: 20 });
    expect(previewWindow(s, 0, 0, 0, 0, 0)).toMatchObject({ r0: 0, c0: 0 });
    const end = previewWindow(s, 4000 * PREVIEW_ROW_H, 60 * 80, 520, 640);
    expect(end.r1).toBe(4000);
    expect(end.c1).toBe(60);
  });
});

describe("cells and addresses", () => {
  it("reads an address", () => {
    expect(decodeAddr("A1")).toEqual({ r: 0, c: 0 });
    expect(decodeAddr("AB12")).toEqual({ r: 11, c: 27 });
    expect(decodeAddr("!ref")).toBeNull();
    expect(decodeAddr("A0")).toBeNull();
    expect(decodeAddr("12")).toBeNull();
  });
  it("shows the file's own formatted text, else the value", () => {
    expect(previewText({ t: "n", v: 0.1 + 0.2 })).toEqual({ t: "0.3", n: true });
    expect(previewText({ t: "n", v: 46350, w: "24/11/2026" })).toEqual({ t: "24/11/2026", n: true });
    expect(previewText({ t: "s", v: "two\nlines " })).toEqual({ t: "two lines" });
    expect(previewText({ t: "s", v: "  " })).toBeUndefined();
    expect(previewText({ t: "z" })).toBeUndefined();
    expect(previewText({ t: "e", v: 7, w: "#DIV/0!" })).toEqual({ t: "#DIV/0!" });
  });
});

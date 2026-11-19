import { describe, expect, it } from "vitest";
import { argbOf, columnAt, formEditProblem, overlaps, shiftBand, shiftFormula, shiftIndex, shiftOf, shiftRange, shiftRef, type FormEdit, type Shift } from "./formEdit";

const rows = (at: number, count: number): Shift => ({ axis: "row", at, count });
const cols = (at: number, count: number): Shift => ({ axis: "col", at, count });
const edit = (e: Partial<FormEdit>): FormEdit => ({ note: "a change", ...e });

describe("a colour and a column as they are named", () => {
  it("reads #RRGGBB as the workbook keeps it, and nothing else", () => {
    expect(argbOf("#1a8150")).toBe("FF1A8150");
    expect(argbOf("1A8150")).toBeNull();
    expect(argbOf("red")).toBeNull();
    expect(argbOf(null)).toBeNull();
  });
  it("reads a column's letters as its place", () => {
    expect(columnAt("C")).toBe(3);
    expect(columnAt("ab")).toBe(28);
    expect(columnAt("C3")).toBeNull();
    expect(columnAt(3)).toBeNull();
  });
});

describe("what a change may hold", () => {
  it("takes cells, styles, merges, sizes and one put-in or take-out", () => {
    expect(formEditProblem(edit({ cells: [{ cell: "B4", value: "Date" }, { cell: "C14", formula: "=SUM(C8:C13)" }] }))).toBeNull();
    expect(formEditProblem(edit({ styles: [{ range: "A7:G7", fill: "#1A8150", color: "#FFFFFF", bold: true, border: "thin", edges: "outline" }] }))).toBeNull();
    expect(formEditProblem(edit({ merge: ["A1:D1"], unmerge: ["A3:B3"], sizes: [{ column: "B", width: 30 }, { row: 2, height: 24, hidden: false }] }))).toBeNull();
    expect(formEditProblem(edit({ insertRows: { before: 9, count: 2 } }))).toBeNull();
    expect(shiftOf(edit({ deleteColumns: { from: "C", count: 2 } }))).toEqual({ axis: "col", at: 3, count: -2 });
    expect(shiftOf(edit({ insertRows: { before: 9, count: 2 } }))).toEqual({ axis: "row", at: 9, count: 2 });
    expect(shiftOf(edit({ cells: [{ cell: "A1", value: "x" }] }))).toBeNull();
  });
  it("refuses a change with nothing in it, or two shifts at once", () => {
    expect(formEditProblem(edit({}))).toMatch(/at least one change/);
    expect(formEditProblem(edit({ insertRows: { before: 2, count: 1 }, deleteColumns: { from: "B", count: 1 } }))).toMatch(/once/);
    expect(formEditProblem(edit({ insertColumns: { before: "3", count: 1 } }))).toMatch(/letter/);
  });
  it("refuses what is not a cell, a range or a colour", () => {
    expect(formEditProblem(edit({ cells: [{ cell: "4B", value: "x" }] }))).toMatch(/not a cell/);
    expect(formEditProblem(edit({ cells: [{ cell: "B4" }] }))).toMatch(/one of them/);
    expect(formEditProblem(edit({ cells: [{ cell: "B4", value: "x", formula: "A1" }] }))).toMatch(/one of them/);
    expect(formEditProblem(edit({ merge: ["A1"] }))).toMatch(/one cell/);
    expect(formEditProblem(edit({ merge: ["A1:C2", "B2:D3"] }))).toMatch(/overlap/);
    expect(formEditProblem(edit({ styles: [{ range: "A1:B2", fill: "green" }] }))).toMatch(/#RRGGBB/);
    expect(formEditProblem(edit({ styles: [{ range: "A1:B2" }] }))).toMatch(/what changes/);
    expect(formEditProblem(edit({ styles: [{ range: "A1:B2", edges: "outline" }] }))).toMatch(/border/);
    expect(formEditProblem(edit({ styles: [{ range: "A1:ZZ9000", bold: true }] }))).toMatch(/more than/);
    expect(formEditProblem(edit({ sizes: [{ column: "B", height: 20 }] }))).toMatch(/width/);
    expect(formEditProblem(edit({ sizes: [{ row: 2 }] }))).toMatch(/width or height/);
    expect(formEditProblem(edit({ sizes: [{ column: "B", row: 2, hidden: true }] }))).toMatch(/one of them/);
  });
});

describe("a row or a column after a shift", () => {
  it("moves on when rows are put in before it", () => {
    expect(shiftIndex(8, rows(9, 2))).toBe(8);
    expect(shiftIndex(9, rows(9, 2))).toBe(11);
  });
  it("moves back when rows before it are taken out, and goes with its own", () => {
    expect(shiftIndex(8, rows(9, -2))).toBe(8);
    expect(shiftIndex(9, rows(9, -2))).toBeNull();
    expect(shiftIndex(10, rows(9, -2))).toBeNull();
    expect(shiftIndex(11, rows(9, -2))).toBe(9);
  });
});

describe("a block of cells after a shift", () => {
  const block = { top: 8, bottom: 13, left: 2, right: 5 };
  it("moves, grows or stays as rows are put in", () => {
    expect(shiftRange(block, rows(3, 2))).toEqual({ ...block, top: 10, bottom: 15 });
    expect(shiftRange(block, rows(10, 2))).toEqual({ ...block, bottom: 15 });
    expect(shiftRange(block, rows(14, 2))).toEqual(block);
    expect(shiftRange(block, cols(3, 1))).toEqual({ ...block, right: 6 });
  });
  it("moves, shrinks or goes as rows are taken out", () => {
    expect(shiftRange(block, rows(2, -3))).toEqual({ ...block, top: 5, bottom: 10 });
    expect(shiftRange(block, rows(10, -2))).toEqual({ ...block, bottom: 11 });
    expect(shiftRange(block, rows(6, -4))).toEqual({ ...block, top: 6, bottom: 9 });
    expect(shiftRange(block, rows(12, -5))).toEqual({ ...block, bottom: 11 });
    expect(shiftRange(block, rows(8, -6))).toBeNull();
    expect(shiftRange(block, rows(20, -3))).toEqual(block);
    expect(shiftRange(block, cols(1, -1))).toEqual({ ...block, left: 1, right: 4 });
  });
  it("knows two blocks that share a cell from two that only touch", () => {
    expect(overlaps(block, { top: 13, bottom: 20, left: 5, right: 9 })).toBe(true);
    expect(overlaps(block, { top: 14, bottom: 20, left: 2, right: 5 })).toBe(false);
    expect(overlaps(block, { top: 8, bottom: 13, left: 6, right: 9 })).toBe(false);
  });
  it("moves a band of whole rows or columns — a sheet's print titles", () => {
    expect(shiftBand("1:2", rows(1, 1), "row")).toBe("2:3");
    expect(shiftBand("$1:$2", rows(2, -3), "row")).toBe("1:1");
    expect(shiftBand("1:2", rows(1, -2), "row")).toBeUndefined();
    expect(shiftBand("A:B", cols(1, 1), "col")).toBe("B:C");
    // a shift along the other axis, and what is no band, are left as they are
    expect(shiftBand("1:2", cols(1, 1), "row")).toBe("1:2");
    expect(shiftBand("Titles", rows(1, 1), "row")).toBe("Titles");
    expect(shiftBand(undefined, rows(1, 1), "row")).toBeUndefined();
  });
  it("renames a range as it is named", () => {
    expect(shiftRef("C3:C6", rows(4, 2))).toBe("C3:C8");
    expect(shiftRef("B3", rows(2, 1))).toBe("B4");
    expect(shiftRef("$A$2:$D$6", cols(1, 1))).toBe("B2:E6");
    expect(shiftRef("B3", rows(3, -1))).toBeNull();
  });
});

describe("a formula after a shift", () => {
  const own = { own: true, sheet: "Daily" };
  it("moves the cells it reads, keeping what is fixed fixed", () => {
    expect(shiftFormula("SUM(C8:C13)", rows(10, 2), own)).toBe("SUM(C8:C15)");
    expect(shiftFormula("D8-C8", rows(3, 1), own)).toBe("D9-C9");
    expect(shiftFormula("IF($C$8=0,0,D8/$C$8)", rows(8, 1), own)).toBe("IF($C$9=0,0,D9/$C$9)");
    expect(shiftFormula("C8*2", cols(3, 2), own)).toBe("E8*2");
    expect(shiftFormula("SUM(C:C)+SUM(3:5)", cols(2, 1), own)).toBe("SUM(D:D)+SUM(3:5)");
    expect(shiftFormula("SUM(C:C)+SUM(3:5)", rows(4, 2), own)).toBe("SUM(C:C)+SUM(3:7)");
  });
  it("reads #REF! where its cells were taken out", () => {
    expect(shiftFormula("C8+C9", rows(8, -1), own)).toBe("#REF!+C8");
    expect(shiftFormula("SUM(C8:C13)", rows(8, -6), own)).toBe("SUM(#REF!)");
    expect(shiftFormula("SUM(C8:C13)", rows(9, -2), own)).toBe("SUM(C8:C11)");
  });
  it("leaves texts, function names and other sheets' cells alone", () => {
    expect(shiftFormula('IF(A9="B9","C9",LOG10(D9))', rows(1, 1), own)).toBe('IF(A10="B9","C9",LOG10(D10))');
    expect(shiftFormula("Lists!A9+A9", rows(1, 1), own)).toBe("Lists!A9+A10");
    expect(shiftFormula("ROUND(Total1,2)+Rate_2019", rows(1, 1), own)).toBe("ROUND(Total1,2)+Rate_2019");
  });
  it("follows the sheet by name from another sheet, and never that sheet's own plain cells", () => {
    const other = { own: false, sheet: "Daily" };
    expect(shiftFormula("Daily!C8+C8", rows(1, 1), other)).toBe("Daily!C9+C8");
    expect(shiftFormula("'daily'!C8:C9", rows(9, 1), other)).toBe("'daily'!C8:C10");
    expect(shiftFormula("'My Daily'!C8", rows(1, 1), { own: false, sheet: "My Daily" })).toBe("'My Daily'!C9");
  });
});

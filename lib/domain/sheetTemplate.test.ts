import { describe, expect, it } from "vitest";
import { TEMPLATE_LIMITS, blocksOf, cellAt, cellRef, fillProblem, isDateFormat, listValues, rangeAt, rangeRef, rowsProblem, templateLayout, templateValue, type TemplateSheet } from "./sheetTemplate";

// A person's own workbook filled in: where a cell is, what a value is written
// as, whether a filling fits the form, and the layout as the assistant reads it.

describe("cell references", () => {
  it("reads a cell and a range as the sheet names them", () => {
    expect(cellAt("B12")).toEqual({ row: 12, col: 2 });
    expect(cellAt(" $ab$3 ")).toEqual({ row: 3, col: 28 });
    expect(cellRef(3, 28)).toBe("AB3");
    expect(rangeAt("E28:A9")).toEqual({ top: 9, left: 1, bottom: 28, right: 5 });
    expect(rangeAt("C4")).toEqual({ top: 4, left: 3, bottom: 4, right: 3 });
    expect(rangeRef(rangeAt("a9:e28")!)).toBe("A9:E28");
    expect(rangeRef(rangeAt("C4")!)).toBe("C4");
  });

  it("refuses what is not one", () => {
    for (const bad of ["", "12", "B", "B0", "XFE1", "A1048577", "A1:B2:C3", "Sheet1!A1", "A1:"]) expect([bad, cellAt(bad), bad.includes(":") ? rangeAt(bad) : null]).toEqual([bad, null, null]);
  });
});

describe("templateValue", () => {
  it("writes a figure as a number, a day as a date, a share as its fraction where the cell is in per cent", () => {
    expect(templateValue("1,250")).toBe(1250);
    expect(templateValue("-12.5")).toBe(-12.5);
    expect(templateValue(7)).toBe(7);
    expect(templateValue("2026-11-17")).toEqual(new Date(Date.UTC(2026, 10, 17)));
    expect(templateValue("2026-11-17T00:00:00.000Z")).toEqual(new Date(Date.UTC(2026, 10, 17)));
    expect(templateValue("85%", "0%")).toBe(0.85);
    expect(templateValue("85%")).toBe("85%");
    expect(templateValue(true)).toBe(true);
  });

  it("keeps a code a text, and a text never a formula", () => {
    expect(templateValue("00123")).toBe("00123");
    expect(templateValue("100234567890123456")).toBe("100234567890123456");
    expect(templateValue("1250", "@")).toBe("1250");
    expect(templateValue("=1+1")).toBe("=1+1");
    expect(templateValue("2026-02-30")).toBe("2026-02-30");
    expect(templateValue("  SO-1001  ")).toBe("SO-1001");
    expect(templateValue("x".repeat(TEMPLATE_LIMITS.text + 50))).toHaveLength(TEMPLATE_LIMITS.text);
  });

  it("reads nothing as an empty cell", () => {
    for (const v of [null, undefined, "", "   ", Number.NaN]) expect(templateValue(v)).toBeNull();
  });
});

describe("isDateFormat", () => {
  it("tells a date's or a time's format from a figure's", () => {
    for (const f of ["dd-mmm-yy", "[$-409]d-mmm-yy;@", "h:mm", "yyyy/mm/dd"]) expect([f, isDateFormat(f)]).toEqual([f, true]);
    for (const f of [undefined, "General", "0%", "#,##0.00", "@", '0.0 "days"', "Standard"]) expect([f, isDateFormat(f)]).toEqual([f, false]);
  });
});

describe("fillProblem", () => {
  const rows = [["a", "1"], ["b", null]];

  it("takes cells, tables, or both", () => {
    expect(fillProblem([{ cell: "B2", value: "x" }], undefined)).toBeNull();
    expect(fillProblem(undefined, [{ range: "A9:B28", rows }])).toBeNull();
    expect(fillProblem([{ cell: "B2", value: null }], [{ range: "A9:B28", sql: "SELECT 1" }])).toBeNull();
    // the same address on another sheet is another cell
    expect(fillProblem([{ cell: "B2", value: "x" }, { cell: "B2", value: "y", sheet: "Night" }], undefined)).toBeNull();
  });

  it("says what is wrong before the workbook is opened", () => {
    expect(fillProblem(undefined, undefined)).toContain("Say what to fill");
    expect(fillProblem([{ cell: "2B", value: "x" }], undefined)).toContain("not a cell");
    expect(fillProblem([{ cell: "B2", value: "x" }, { cell: "$b$2", value: "y" }], undefined)).toContain("given twice");
    expect(fillProblem(undefined, [{ range: "A9-B28", rows }])).toContain("not a range");
    expect(fillProblem(undefined, [{ range: "A9:B28" }])).toContain("one of them");
    expect(fillProblem(undefined, [{ range: "A9:B28", rows, sql: "SELECT 1" }])).toContain("one of them");
    expect(fillProblem(undefined, [{ range: `A1:A${TEMPLATE_LIMITS.rows + 1}`, sql: "SELECT 1" }])).toContain("at most");
    expect(fillProblem([{ cell: "B10", value: "x" }], [{ range: "A9:B28", rows }])).toContain("inside the table");
    // a cell of that address on another sheet is not in the table
    expect(fillProblem([{ cell: "B10", value: "x", sheet: "Night" }], [{ range: "A9:B28", rows }])).toBeNull();
  });

  it("never lets rows past a table's range", () => {
    expect(fillProblem(undefined, [{ range: "A9:B9", rows }])).toContain("holds 1 rows; 2 are given");
    expect(fillProblem(undefined, [{ range: "A9:A28", rows }])).toContain("Row 1 of the table A9:A28 has 2 cells; the range is 1 columns wide");
    expect(rowsProblem("A9:B10", rangeAt("A9:B10")!, rows)).toBeNull();
  });
});

describe("listValues", () => {
  it("reads a drop-down list written into the cell, not one kept in a range", () => {
    expect(listValues('"New Production,Rectification, Rework"')).toEqual(["New Production", "Rectification", "Rework"]);
    expect(listValues("$M$1:$M$5")).toBeNull();
    expect(listValues(undefined)).toBeNull();
    expect(listValues('""')).toBeNull();
  });
});

describe("blocksOf", () => {
  const at = (ref: string) => cellAt(ref)!;
  const grid = (range: string) => {
    const r = rangeAt(range)!;
    const out = [];
    for (let row = r.top; row <= r.bottom; row++) for (let col = r.left; col <= r.right; col++) out.push({ row, col });
    return out;
  };

  it("joins neighbouring cells into the fewest blocks", () => {
    expect(blocksOf([...grid("A9:E28"), ...grid("H9:H28"), at("B2"), at("E2"), ...grid("K3:K4"), ...grid("K6:K8")]).map(rangeRef)).toEqual(["B2", "E2", "K3:K4", "K6:K8", "A9:E28", "H9:H28"]);
  });

  it("keeps a block apart from one of another width under it", () => {
    expect(blocksOf([at("A1"), at("B1"), at("A2"), at("A2")]).map(rangeRef)).toEqual(["A1:B1", "A2"]);
    expect(blocksOf([])).toEqual([]);
  });
});

describe("templateLayout", () => {
  const sheet: TemplateSheet = {
    sheets: ["Daily Output", "Lists"], sheet: "Daily Output", rows: 36, columns: 11,
    cells: [
      { row: 1, col: 1, text: "DAILY PRODUCTION REPORT" },
      { row: 2, col: 1, text: "Date" },
      { row: 2, col: 2, text: "", framed: true, date: true },
      { row: 5, col: 1, text: "", formula: "SUM(D9:D28)" },
      { row: 9, col: 1, text: "", framed: true },
      { row: 9, col: 2, text: "", framed: true },
      { row: 9, col: 6, text: "", formula: "IFERROR(D9/E9,0)", filledTo: "F28" },
      { row: 10, col: 1, text: "", framed: true },
      { row: 10, col: 2, text: "", framed: true },
      { row: 31, col: 1, text: "COMMENTS" },
    ],
    merged: ["A1:H1"], lists: [{ cells: "C9:C28", allowed: ["New Production", "Rework"] }], filter: "A8:H28", rules: ["G9:G28"], frozenRows: 8, lost: ["charts"],
  };

  it("gives each row's cells by their letter, a formula with its =, and the blank blocks the form frames", () => {
    expect(templateLayout(sheet)).toEqual({
      sheets: ["Daily Output", "Lists"], sheet: "Daily Output", size: "36 rows × 11 columns (to K36)",
      rows: { 1: { A: "DAILY PRODUCTION REPORT" }, 2: { A: "Date" }, 5: { A: "=SUM(D9:D28)" }, 9: { F: "=IFERROR(D9/E9,0) (filled to F28)" }, 31: { A: "COMMENTS" } },
      blank: ["B2", "A9:B10"], blankNote: expect.stringContaining("where its answers go"),
      dateCells: ["B2"], merged: ["A1:H1"], lists: [{ cells: "C9:C28", allowed: ["New Production", "Rework"] }], filter: "A8:H28", coloredByRule: ["G9:G28"], frozenRows: 8,
      notCarried: expect.stringContaining("charts"),
    });
  });

  it("reads a long sheet in parts, saying where to read on", () => {
    const part = templateLayout(sheet, 1, 5);
    expect(part.shown).toBe("rows 1–5 — read on from row 6");
    expect(Object.keys(part.rows as object)).toEqual(["1", "2", "5"]);
    expect(part.blank).toEqual(["B2"]);
    expect(templateLayout(sheet, 6, 200).shown).toBe("rows 6–36");
  });
});

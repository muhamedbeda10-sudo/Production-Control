import { describe, expect, it } from "vitest";
import { parseCsv, tableSheetRows, tidyTable, writtenTableProblem, writtenTableSheet } from "./tableExport";

describe("tidyTable", () => {
  it("names every column, tells twins apart and leaves out an unnamed empty one", () => {
    const t = tidyTable({
      columns: ["MO", "", "Done", "done", ""],
      rows: [
        ["101", "", "3", "4", "x"],
        ["102", "", "1", "2", ""],
      ],
    });
    expect(t.columns).toEqual(["MO", "Done", "done (2)", "Column 4"]);
    expect(tidyTable({ columns: ["Done", "Done", "Done (2)"], rows: [["1", "2", "3"]] }).columns).toEqual(["Done", "Done (2)", "Done (2) (2)"]);
    expect(t.rows).toEqual([["101", "3", "4", "x"], ["102", "1", "2", ""]]);
  });

  it("keeps a named column with nothing in it, drops empty rows and folds white space", () => {
    const t = tidyTable({ columns: ["MO", "Note"], rows: [["  101 \n A ", ""], ["", ""], ["102"]] });
    expect(t).toEqual({ columns: ["MO", "Note"], rows: [["101 A", ""], ["102", ""]] });
  });
});

describe("parseCsv", () => {
  it("reads commas, quotes, line breaks and Arabic, and skips a byte-order mark", () => {
    const csv = '\ufeffMO,"Note, long",عميل\r\n007,"He said ""go""","شركة\nالنور"\r\n"1,234"," padded ",\r\n';
    expect(parseCsv(csv)).toEqual([["MO", "Note, long", "عميل"], ["007", 'He said "go"', "شركة\nالنور"], ["1,234", " padded ", ""]]);
  });

  it("reads a file with no final line break, and LF-only lines", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("tableSheetRows", () => {
  it("makes plain figures numbers, but never a code or a figure with a leading zero", () => {
    const r = tableSheetRows([
      ["MO", "BOM", "Qty", "Weight kg", "Ref", "Status", "Item"],
      ["12345", "00123", "1,234", "12.5", "007", "Late", "100234567890123456"],
    ]);
    expect(r).toEqual({
      columns: ["MO", "BOM", "Qty", "Weight kg", "Ref", "Status", "Item"],
      rows: [{ MO: "12345", BOM: "00123", Qty: 1234, "Weight kg": 12.5, Ref: "007", Status: "Late", Item: "100234567890123456" }],
    });
  });

  it("refuses a file with no header", () => {
    expect(tableSheetRows([])).toEqual({ error: expect.stringContaining("header") });
    expect(tableSheetRows([["", ""], ["1", "2"]])).toEqual({ error: expect.stringContaining("header") });
  });
});

describe("writtenTableProblem", () => {
  it("takes a table with its heads and rows, a short row and an empty cell included", () => {
    expect(writtenTableProblem(["BOM", "TC FAB", "TN WELD"], [["12003E15M14", "—", "14"], ["12007E17M15", null], []])).toBeNull();
  });

  it("asks for the heads and the rows, and refuses a row past the heads", () => {
    expect(writtenTableProblem(undefined, [["1"]])).toContain("headers");
    expect(writtenTableProblem(["BOM"], [])).toContain("rows");
    expect(writtenTableProblem(["Line", "Achieved"], [["Transformers", "19"], ["USS", "0", "10"]])).toContain("Row 2 has 3 cells for 2");
  });

  it("goes on the sheet as the answer writes it: figures as numbers, a dash and a share as text", () => {
    const r = tableSheetRows([["Line", "Achieved", "Target", "ACHV %"], ["Transformers", "19", "25", "76%"], ["USS", "—", "10", "0%"]]);
    expect(r).toEqual({
      columns: ["Line", "Achieved", "Target", "ACHV %"],
      rows: [
        { Line: "Transformers", Achieved: 19, Target: 25, "ACHV %": "76%" },
        { Line: "USS", Achieved: "—", Target: 10, "ACHV %": "0%" },
      ],
    });
  });
});

describe("a table block's sheet", () => {
  const headers = ["BOM", "Required", "FAB", "WELD", "FAB", "WELD"];
  const groups = [{ span: 2 }, { span: 2, label: "Core Frame", short: "CF", color: "CF" }, { span: 2, label: "Tank", color: "bad" }];
  const rows = [["A1", "10", "4", "4", "2", "—"], ["", "", "", "", "", ""], ["B2", "6", "6", "6", "6", "6"]];

  it("wants the groups over every head, one of them a band, and the tones inside the table", () => {
    expect(writtenTableProblem(headers, rows, groups, [{ row: 3, column: 6, tone: "bad" }])).toBeNull();
    expect(writtenTableProblem(headers, rows, [{ span: 2 }, { span: 2, label: "Core Frame" }])).toContain("cover 4 column heads for 6");
    expect(writtenTableProblem(headers, rows, [{ span: 6 }])).toContain("No group has a label");
    expect(writtenTableProblem(headers, rows, undefined, [{ row: 4, tone: "ok" }])).toContain("row 4");
    expect(writtenTableProblem(headers, rows, undefined, [{ row: 1, column: 7, tone: "ok" }])).toContain("column 7");
  });

  it("keys a head under its band, names the bands' colours, and follows the tones past an empty row", () => {
    const sheet = writtenTableSheet(headers, rows, groups, [{ row: 1, column: 6, tone: "bad" }, { row: 3, tone: "ok" }, { row: 2, column: 1, tone: "warn" }]);
    expect(sheet).toEqual({
      columns: ["BOM", "Required", "CF · FAB", "CF · WELD", "Tank · FAB", "Tank · WELD"],
      rows: [
        { BOM: "A1", Required: 10, "CF · FAB": 4, "CF · WELD": 4, "Tank · FAB": 2, "Tank · WELD": "—" },
        { BOM: "B2", Required: 6, "CF · FAB": 6, "CF · WELD": 6, "Tank · FAB": 6, "Tank · WELD": 6 },
      ],
      bands: [
        { label: "Core Frame", short: "CF", color: "#1baf7a", columns: ["CF · FAB", "CF · WELD"] },
        { label: "Tank", short: null, color: "#9c2006", columns: ["Tank · FAB", "Tank · WELD"] },
      ],
      heads: { BOM: "BOM", Required: "Required", "CF · FAB": "FAB", "CF · WELD": "WELD", "Tank · FAB": "FAB", "Tank · WELD": "WELD" },
      // the tone on the empty row goes with it; the third row is the sheet's second
      marks: [{ row: 0, column: "Tank · WELD", tone: "bad" }, { row: 1, column: null, tone: "ok" }],
      centered: true,
    });
  });

  it("is a plain sheet without groups or tones", () => {
    expect(writtenTableSheet(["A", "B"], [["x", "1"]])).toEqual({ columns: ["A", "B"], rows: [{ A: "x", B: 1 }] });
    expect(writtenTableSheet(["", ""], [["1", "2"]])).toEqual({ error: expect.stringContaining("header") });
  });
});

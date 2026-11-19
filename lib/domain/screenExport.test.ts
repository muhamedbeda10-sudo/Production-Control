import { describe, expect, it } from "vitest";
import { exportFileName, screenGrid, screenSheet } from "./screenExport";
import { tableSheetRows } from "./tableExport";

describe("screenGrid", () => {
  it("names each column from the head's rows and spans", () => {
    const head = [
      [{ text: "MO", rowSpan: 2 }, { text: "Tank", colSpan: 2 }],
      [{ text: "Cut" }, { text: "Weld" }],
    ];
    const body = [[{ text: "A1" }, { text: "3" }, { text: " 1,000 " }]];
    expect(screenGrid(head, body)).toEqual([["MO", "Tank · Cut", "Tank · Weld"], ["A1", "3", "1,000"]]);
  });

  it("leaves out a column the chooser hid, and reads a dash as nothing", () => {
    const head = [[{ text: "MO" }, { text: "Qty", hidden: true }, { text: "Note" }]];
    const body = [[{ text: "A1" }, { text: "5", hidden: true }, { text: "—" }]];
    expect(screenGrid(head, body)).toEqual([["MO", "Note"], ["A1", ""]]);
  });

  it("keeps a column whose band is hidden only in part", () => {
    const head = [[{ text: "Tank", colSpan: 2, hidden: true }], [{ text: "Cut", hidden: true }, { text: "Weld" }]];
    const body = [[{ text: "1", hidden: true }, { text: "2" }]];
    expect(screenGrid(head, body)).toEqual([["Tank · Weld"], ["2"]]);
  });

  it("gives a spanning body cell to its first column only", () => {
    const grid = screenGrid([[{ text: "A" }, { text: "B" }]], [[{ text: "Total", colSpan: 2 }], [{ text: "x" }, { text: "2" }]]);
    expect(grid).toEqual([["A", "B"], ["Total", ""], ["x", "2"]]);
  });

  it("names the columns of a table with no head", () => {
    expect(screenGrid([], [[{ text: "a" }, { text: "b" }]])).toEqual([["Column 1", "Column 2"], ["a", "b"]]);
  });

  it("goes on a sheet with figures as numbers and codes as text", () => {
    const grid = screenGrid([[{ text: "MO" }, { text: "Qty" }, { text: "" }]], [[{ text: "00123" }, { text: "1,250" }, { text: "" }], [{ text: "" }, { text: "" }, { text: "" }]]);
    expect(tableSheetRows(grid)).toEqual({ columns: ["MO", "Qty"], rows: [{ MO: "00123", Qty: 1250 }] });
  });
});

describe("screenSheet", () => {
  const head = [
    [{ text: "MO", rowSpan: 2 }, { text: "", rowSpan: 2 }, { text: "TN Tank", colSpan: 2 }, { text: "Stages", colSpan: 2 }, { text: "Status", rowSpan: 2 }],
    [{ text: "Cut" }, { text: "Weld" }, { text: "Cut" }, { text: "Weld", hidden: true }],
  ];
  const body = [[{ text: "A1" }, { text: "" }, { text: "3" }, { text: "1" }, { text: "2" }, { text: "9", hidden: true }, { text: "Open" }]];

  it("puts a head's bands over the columns the sheet keeps, each column's own name under its band, centred", () => {
    expect(screenSheet(head, body)).toEqual({
      rows: [{ MO: "A1", "TN Tank · Cut": 3, "TN Tank · Weld": 1, "Stages · Cut": 2, Status: "Open" }],
      bands: [
        // a component's code before its name is the band's short name, in the component's colour
        { label: "Tank", short: "TN", color: "#2a78d6", columns: ["TN Tank · Cut", "TN Tank · Weld"] },
        { label: "Stages", short: null, color: null, columns: ["Stages · Cut"] },
      ],
      heads: { "TN Tank · Cut": "Cut", "TN Tank · Weld": "Weld", "Stages · Cut": "Cut" },
      centered: true,
    });
  });

  it("colours a band named by a component's code or a product alone, and keeps two bands of one name apart", () => {
    const twice = [[{ text: "TC", colSpan: 2 }, { text: "Top Cover", colSpan: 2 }, { text: "TC", colSpan: 2 }], [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }, { text: "e" }, { text: "f" }]];
    const sheet = screenSheet(twice, [[{ text: "1" }, { text: "2" }, { text: "3" }, { text: "4" }, { text: "5" }, { text: "6" }]]);
    expect("bands" in sheet && sheet.bands?.map((b) => [b.label, b.short, b.color, b.columns])).toEqual([
      ["TC", null, "#eb6834", ["TC · a", "TC · b"]],
      ["Top Cover", null, "#eb6834", ["Top Cover · c", "Top Cover · d"]],
      ["TC", null, "#eb6834", ["TC · e", "TC · f"]],
    ]);
  });

  it("is a plain sheet for a head of one row, or one whose spanning cell has no name", () => {
    expect(screenSheet([[{ text: "MO" }, { text: "Qty" }]], [[{ text: "A" }, { text: "1" }]])).toEqual({ rows: [{ MO: "A", Qty: 1 }] });
    expect(screenSheet([[{ text: "", colSpan: 2 }], [{ text: "MO" }, { text: "Qty" }]], [[{ text: "A" }, { text: "1" }]])).toEqual({ rows: [{ MO: "A", Qty: 1 }] });
    expect(screenSheet([], [])).toEqual({ error: expect.stringContaining("header") });
  });
});

describe("exportFileName", () => {
  it("makes a safe name with the day", () => {
    expect(exportFileName("Plan / Tracker", "2026-11-09", "xlsx")).toBe("Plan Tracker 2026-11-09.xlsx");
    expect(exportFileName("", "2026-11-09", "xlsx")).toBe("table 2026-11-09.xlsx");
  });
});

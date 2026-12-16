import { describe, expect, it } from "vitest";
import { exportFileName, screenSheet } from "./screenExport";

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

describe("#890 a screen column's calc", () => {
  it("names a head's calc by the sheet's columns, from the heads' keys", () => {
    const head = [[{ text: "Machine" }, { text: "Pieces", col: "pieces" }, { text: "Days", col: "days" }, { text: "A day", col: "aDay", calc: JSON.stringify({ op: "div", of: ["pieces", "days"] }) }]];
    const body = [[{ text: "Laser" }, { text: "100" }, { text: "3" }, { text: "33" }]];
    const s = screenSheet(head, body);
    expect("error" in s ? null : s.calcs).toEqual({ "A day": { op: "div", of: ["Pieces", "Days"] } });
  });
});

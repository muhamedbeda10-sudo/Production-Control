import { describe, expect, it } from "vitest";
import { PREVIEW_COLS, PREVIEW_ROWS, columnName, previewOf } from "./sheetPreview";

describe("a sheet paper's preview", () => {
  it("drops trailing empty rows and columns and pads short rows", () => {
    const p = previewOf("S", [["a", "", ""], ["b", "c"], ["", " "], ["", ""]]);
    expect(p.rows).toEqual([["a", ""], ["b", "c"]]);
    expect([p.moreRows, p.moreCols]).toEqual([0, 0]);
  });
  it("cuts a big sheet and says how much more there is", () => {
    const grid = Array.from({ length: PREVIEW_ROWS + 7 }, () => Array.from({ length: PREVIEW_COLS + 3 }, () => "x"));
    const p = previewOf("Big", grid);
    expect(p.rows).toHaveLength(PREVIEW_ROWS);
    expect(p.rows[0]).toHaveLength(PREVIEW_COLS);
    expect([p.moreRows, p.moreCols]).toEqual([7, 3]);
  });
  it("names columns as Excel does", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
});

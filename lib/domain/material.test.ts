import { describe, it, expect } from "vitest";
import { parseSheetNumber, sheetNumberOr, round3 } from "./material";
import { monthLabelFromInput, monthInputFromLabel, monthLabelSortKey } from "./dates";

describe("parseSheetNumber", () => {
  it("reads numbers and refuses everything else", () => {
    expect(parseSheetNumber(0.429)).toBe(0.429);
    expect(parseSheetNumber("1.287")).toBe(1.287);
    expect(parseSheetNumber("1,220")).toBe(1220);
    expect(parseSheetNumber("")).toBeNull();
    expect(parseSheetNumber(" ")).toBeNull();
    expect(parseSheetNumber("#VALUE!")).toBeNull();
    expect(parseSheetNumber(NaN)).toBeNull();
  });
});

describe("sheetNumberOr", () => {
  it("is parseSheetNumber where that reads a number", () => {
    expect(sheetNumberOr(0.429)).toBe(0.429);
    expect(sheetNumberOr("1,220")).toBe(1220);
    expect(sheetNumberOr(" 7 ")).toBe(7);
    expect(sheetNumberOr(0, 5)).toBe(0); // a real zero is not the fallback
  });
  it("reads a figure with a note beside it as the number it starts with", () => {
    expect(sheetNumberOr("60 (urgent)")).toBe(60);
    expect(sheetNumberOr("1,200 pcs")).toBe(1200);
    expect(sheetNumberOr("5 (rework)", NaN)).toBe(5);
  });
  it("is the fallback for blanks, text and Excel errors — 0 unless told otherwise", () => {
    for (const v of [null, undefined, "", " ", "-", "#VALUE!", "abc", NaN, Infinity, "Infinity"]) {
      expect(sheetNumberOr(v)).toBe(0);
      expect(sheetNumberOr(v, NaN)).toBeNaN();
      expect(sheetNumberOr(v, -1)).toBe(-1);
    }
  });
});

describe("the sheet's formula columns", () => {
  it("round3 keeps three decimals", () => {
    expect(round3(1.6919999999999997)).toBe(1.692);
  });
});

describe("month labels", () => {
  it("round-trips the monthly plan's label format", () => {
    expect(monthLabelFromInput("2026-07")).toBe("July 2026");
    expect(monthInputFromLabel("July 2026")).toBe("2026-07");
    expect(monthLabelFromInput("2026-13")).toBeNull();
    expect(monthInputFromLabel("Q3 2026")).toBeNull();
  });
  it("sorts labels as dates and files non-months last", () => {
    expect(monthLabelSortKey("August 2026")).toBeGreaterThan(monthLabelSortKey("July 2026"));
    expect(monthLabelSortKey("January 2027")).toBeGreaterThan(monthLabelSortKey("December 2026"));
    expect(monthLabelSortKey("")).toBe(-1);
  });
});

import { describe, expect, it } from "vitest";
import { cellNumber, isTotalRow } from "./sheetLayout";

describe("isTotalRow", () => {
  it("reads Total in the first filled cell that is not a number — never a Total further along", () => {
    expect(isTotalRow({ Line: "", Department: "Total", Booked: 16 })).toBe(true);
    expect(isTotalRow({ Qty: 5, Name: "Total" })).toBe(true);
    expect(isTotalRow(["", "12", "Total"])).toBe(true);
    expect(isTotalRow({ MO: "A", Status: "Total" })).toBe(false);
    expect(isTotalRow({ MO: "Totals" })).toBe(false);
    expect(isTotalRow(undefined)).toBe(false);
    // what an Export button hands over may hold anything
    expect(isTotalRow({ A: 1, B: null, C: true, D: new Date(0) })).toBe(false);
    expect(isTotalRow({ A: null, B: "Total" })).toBe(true);
  });
});

describe("cellNumber", () => {
  it("reads numbers and the text of one, nothing else", () => {
    expect([cellNumber(3), cellNumber(" -2.5 "), cellNumber("1,234"), cellNumber(".5"), cellNumber("12,345,678.9"), cellNumber("3,4"), cellNumber("1,23"), cellNumber("3 mm"), cellNumber(""), cellNumber(undefined), cellNumber(Number.NaN)]).toEqual([3, -2.5, 1234, 0.5, 12345678.9, null, null, null, null, null, null]);
  });
});

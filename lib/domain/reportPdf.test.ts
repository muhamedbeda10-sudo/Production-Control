import { describe, expect, it } from "vitest";
import { fitColumns, hasRtl, isNumberText, pdfNameOf, visualPieces, wrapText } from "./reportPdf";

/** A character is one unit wide. */
const chars = (s: string) => s.length;

describe("visualPieces", () => {
  it("leaves a line with no Arabic as it is written", () => {
    expect(visualPieces("WH/MO/100 (Tank)")).toEqual({ pieces: [{ text: "WH/MO/100 (Tank)", arabic: false }], rtl: false });
    expect(visualPieces("")).toEqual({ pieces: [], rtl: false });
    expect(hasRtl("Tank 5")).toBe(false);
  });
  it("lays an Arabic line out from the right, word by word", () => {
    expect(visualPieces("مستني خامات")).toEqual({
      pieces: [{ text: "خامات", arabic: true }, { text: " ", arabic: false }, { text: "مستني", arabic: true }],
      rtl: true,
    });
  });
  it("keeps a code and a figure reading left to right inside Arabic, and mirrors the brackets", () => {
    const { pieces, rtl } = visualPieces("خزان (لحام) WH/MO/12");
    expect(rtl).toBe(true);
    expect(pieces.map((p) => p.text)).toEqual(["WH/MO/12", " (", "لحام", ") ", "خزان"]);
    expect(pieces.filter((p) => p.arabic).map((p) => p.text)).toEqual(["لحام", "خزان"]);
  });
  it("keeps an English line in its order around an Arabic word", () => {
    expect(visualPieces("Tank (خزان) 5")).toEqual({
      pieces: [{ text: "Tank (", arabic: false }, { text: "خزان", arabic: true }, { text: ") 5", arabic: false }],
      rtl: false,
    });
  });
});

describe("wrapText", () => {
  it("keeps a text that fits on one line, and nothing for an empty cell", () => {
    expect(wrapText("Top Cover", 20, chars)).toEqual(["Top Cover"]);
    expect(wrapText("  ", 20, chars)).toEqual([]);
  });
  it("breaks at the words, and cuts a word wider than the cell", () => {
    expect(wrapText("waiting for the cutting", 11, chars)).toEqual(["waiting for", "the cutting"]);
    expect(wrapText("WH/MO/123456 ok", 5, chars)).toEqual(["WH/MO", "/1234", "56 ok"]);
    expect(wrapText("one\ntwo", 20, chars)).toEqual(["one", "two"]);
  });
  it("ends on an ellipsis past the lines a cell may take", () => {
    expect(wrapText("aa bb cc dd ee", 2, chars, 3)).toEqual(["aa", "bb", "c…"]);
  });
});

describe("fitColumns", () => {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  it("shares spare room out in proportion, filling the page", () => {
    expect(fitColumns([50, 150], 400, 20)).toEqual([100, 300]);
    expect(fitColumns([], 400, 20)).toEqual([]);
  });
  it("narrows the widest columns first when the page is too narrow", () => {
    const w = fitColumns([40, 60, 300, 300], 400, 20);
    expect(w).toEqual([40, 60, 150, 150]);
    expect(sum(w)).toBe(400);
  });
  it("never goes under the narrowest a column may be, until nothing else fits", () => {
    expect(fitColumns([5, 500], 100, 20)).toEqual([20, 80]);
    expect(fitColumns([90, 90, 90, 90], 40, 20)).toEqual([10, 10, 10, 10]);
  });
});

describe("the PDF's name and its figures", () => {
  it("names the PDF after the sheet", () => {
    expect(pdfNameOf("welding-waiting-items.xlsx")).toBe("welding-waiting-items.pdf");
    expect(pdfNameOf("stock.CSV")).toBe("stock.pdf");
    expect(pdfNameOf(".xlsx")).toBe("report.pdf");
  });
  it("tells a figure from a text", () => {
    for (const s of ["12", "-3", "1,234.50", "45%"]) expect(isNumberText(s)).toBe(true);
    for (const s of ["", "MO-12", "12 Nov", "1.2.3"]) expect(isNumberText(s)).toBe(false);
  });
});

describe("a cell too long to read whole", () => {
  it("is cut with an ellipsis even where the cut text fits its lines", () => {
    const long = "x".repeat(900);
    expect(wrapText(long, 1000, chars)).toEqual(["x".repeat(400) + "…"]);
  });
});

describe("the side a line reads from", () => {
  it("is its first letter's — a mark, an emoji or a figure before it decides nothing", () => {
    expect(visualPieces("🧱 مستني خامات").rtl).toBe(true);
    expect(visualPieces("12 - خزان").rtl).toBe(true);
    expect(visualPieces("Tank خزان").rtl).toBe(false);
  });
});

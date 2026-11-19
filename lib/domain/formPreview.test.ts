import { describe, expect, it } from "vitest";
import { columnPx, excelColor, layoutSheet, previewBorder, previewRows, previewText, rowPx, shownValue, themeColors, type PreviewBorder, type RawCell } from "./formPreview";

const thin: PreviewBorder = { w: 1, line: "solid", ink: "#000000" };
/** A sheet from a map of "row,col" → cell. */
const sheet = (cells: Record<string, RawCell>, o: Partial<Parameters<typeof layoutSheet>[0]> = {}) =>
  layoutSheet({ rows: 4, cols: 4, rtl: false, grid: true, merges: [], widths: [60, 60, 60, 60], at: (r, c) => cells[`${r},${c}`], ...o });

describe("a workbook colour on a screen", () => {
  it("reads a plain colour, whatever its alpha", () => {
    expect(excelColor({ argb: "FF1a8150" })).toBe("#1A8150");
    expect(excelColor({ argb: "001A8150" })).toBe("#1A8150");
  });
  it("reads a theme colour with its tint, off the workbook's own theme", () => {
    expect(excelColor({ theme: 1 })).toBe("#000000");
    expect(excelColor({ theme: 0, tint: -0.5 })).toBe("#808080");
    const theme = themeColors('<a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="aa0000"/></a:accent1></a:clrScheme>');
    expect(excelColor({ theme: 1 }, theme)).toBe("#111111");
    expect(excelColor({ theme: 4 }, theme)).toBe("#AA0000");
    // a part the theme does not give is Office's own
    expect(excelColor({ theme: 5 }, theme)).toBe("#ED7D31");
    expect(themeColors(undefined)[4]).toBe("4472C4");
  });
  it("reads the old palette, and leaves the automatic colour to the cell", () => {
    expect(excelColor({ indexed: 10 })).toBe("#FF0000");
    expect(excelColor({ indexed: 64 })).toBeUndefined();
    expect(excelColor(undefined)).toBeUndefined();
    expect(excelColor({ argb: "red" })).toBeUndefined();
  });
});

describe("a border on a screen", () => {
  it("keeps its weight and its line", () => {
    expect(previewBorder("thin", "#112233")).toEqual({ w: 1, line: "solid", ink: "#112233" });
    expect(previewBorder("medium", undefined)).toEqual({ w: 2, line: "solid", ink: "#000000" });
    expect(previewBorder("thick", undefined)?.w).toBe(3);
    expect(previewBorder("double", undefined)).toMatchObject({ w: 3, line: "double" });
    expect(previewBorder("dotted", undefined)?.line).toBe("dotted");
    expect(previewBorder("mediumDashDot", undefined)).toMatchObject({ w: 2, line: "dashed" });
    expect(previewBorder(undefined, "#000000")).toBeUndefined();
    expect(previewBorder("none", "#000000")).toBeUndefined();
  });
});

describe("sizes in pixels", () => {
  it("turns a width in characters and a height in points into pixels, the sheet's default where there is none", () => {
    expect(columnPx(8.43)).toBe(64);
    expect(columnPx(undefined)).toBe(64);
    expect(columnPx(undefined, 12)).toBe(89);
    expect(rowPx(15)).toBe(20);
    expect(rowPx(undefined)).toBe(20);
    expect(rowPx(30)).toBe(40);
  });
});

describe("what a cell holds, whatever shape the workbook keeps it in", () => {
  it("passes a plain value through", () => {
    expect(shownValue("Date")).toBe("Date");
    expect(shownValue(12)).toBe(12);
    expect(shownValue(null)).toBeNull();
    const day = new Date("2026-11-19T00:00:00Z");
    expect(shownValue(day)).toBe(day);
  });
  it("reads a formula's kept result, and nothing where it keeps none", () => {
    expect(shownValue({ formula: "A1+B1", result: 7 })).toBe(7);
    expect(shownValue({ sharedFormula: "C8", result: "ok" })).toBe("ok");
    expect(shownValue({ formula: "A1/B1", result: { error: "#DIV/0!" } })).toBe("#DIV/0!");
    expect(previewText(shownValue({ formula: "A1+B1" }))).toBe("");
  });
  it("reads a rich text's and a link's words, and an error's name", () => {
    expect(shownValue({ richText: [{ text: "Daily " }, { text: "report" }] })).toBe("Daily report");
    expect(shownValue({ text: "ATC", hyperlink: "https://example.com" })).toBe("ATC");
    expect(shownValue({ text: { richText: [{ text: "A" }, { text: "TC" }] }, hyperlink: "https://example.com" })).toBe("ATC");
    expect(shownValue({ error: "#N/A" })).toBe("#N/A");
  });
});

describe("a value as its cell shows it", () => {
  it("shows a text, a tick and nothing as they are", () => {
    expect(previewText("Date")).toBe("Date");
    expect(previewText(true)).toBe("TRUE");
    expect(previewText(null)).toBe("");
  });
  it("shows a figure in its format", () => {
    expect(previewText(0.851, "0.0%")).toBe("85.1%");
    expect(previewText(1234.5, "#,##0.00")).toBe("1,234.50");
    expect(previewText(1234.5, "0")).toBe("1235");
    expect(previewText(0.1 + 0.2)).toBe("0.3");
    expect(previewText(12, "General")).toBe("12");
  });
  it("keeps the unit or the currency a format writes round a figure", () => {
    expect(previewText(12.5, '0.0" kg"')).toBe("12.5 kg");
    expect(previewText(1250, '"EGP" #,##0')).toBe("EGP 1,250");
    expect(previewText(1250, "$#,##0.00")).toBe("$1,250.00");
    expect(previewText(1250, "[$€-407] #,##0")).toBe("€ 1,250");
    // an accounting format's padding and its negative section add nothing
    expect(previewText(1250, "#,##0.00_);(#,##0.00)")).toBe("1,250.00");
  });
  it("shows a day as a day, a time as a time", () => {
    expect(previewText(new Date("2026-11-19T00:00:00Z"), "dd-mmm-yy")).toBe("19 Nov 2026");
    expect(previewText(new Date("1899-12-30T07:30:00Z"), "h:mm")).toBe("07:30");
    expect(previewText(new Date("2026-11-19T07:30:00Z"), "dd/mm/yyyy hh:mm")).toBe("19 Nov 2026 07:30");
  });
});

describe("a sheet laid out", () => {
  it("lists only the cells that hold or draw something", () => {
    const { cells, styles } = sheet({ "1,1": { text: "Date" } });
    expect(cells).toEqual([{ row: 1, col: 1, text: "Date" }]);
    expect(styles).toEqual([]);
  });

  it("draws an edge once, by the cell before it, from either cell's frame", () => {
    const { cells, styles } = sheet({ "1,1": { text: "", top: thin, right: thin, bottom: thin, left: thin } });
    const styleAt = (r: number, c: number) => { const cell = cells.find((x) => x.row === r && x.col === c); return cell?.style === undefined ? undefined : styles[cell.style]; };
    // the cell draws its end and its bottom; the cells before and above draw its start and its top
    expect(styleAt(1, 1)).toEqual({ end: thin, bottom: thin });
    expect(styleAt(1, 0)).toEqual({ end: thin });
    expect(styleAt(0, 1)).toEqual({ bottom: thin });
  });

  it("draws the sheet's outer edges on the first row and column", () => {
    const { cells, styles } = sheet({ "0,0": { text: "A", top: thin, left: thin } });
    expect(styles[cells[0].style!]).toEqual({ top: thin, start: thin });
  });

  it("leaves the grid out round a filled cell, and everywhere on a sheet that shows none", () => {
    const filled = sheet({ "1,1": { text: "", fill: "#FFF2CC" } });
    const at = (r: number, c: number) => { const cell = filled.cells.find((x) => x.row === r && x.col === c); return cell?.style === undefined ? undefined : filled.styles[cell.style]; };
    expect(at(1, 1)).toEqual({ fill: "#FFF2CC", end: null, bottom: null });
    expect(at(1, 0)).toEqual({ end: null });
    expect(at(0, 1)).toEqual({ bottom: null });
    const bare = sheet({ "1,1": { text: "x" } }, { grid: false, rows: 2, cols: 2, widths: [60, 60] });
    expect(bare.cells).toHaveLength(4);
    expect(bare.styles).toContainEqual({ end: null, bottom: null });
  });

  it("draws a merged block as one cell, framed by its own corners", () => {
    const { cells, styles } = sheet(
      { "0,0": { text: "Title", bold: true, align: "center" }, "0,2": { text: "", right: thin }, "1,0": { text: "", bottom: thin } },
      { merges: [{ top: 0, left: 0, bottom: 1, right: 2 }] },
    );
    const block = cells.find((c) => c.row === 0 && c.col === 0)!;
    expect(block).toMatchObject({ text: "Title", rowSpan: 2, colSpan: 3 });
    expect(styles[block.style!]).toMatchObject({ bold: true, align: "center", end: thin, bottom: thin });
    // the cells it covers are not drawn again
    expect(cells.some((c) => c.row === 1 && c.col === 1)).toBe(false);
  });

  it("runs a long text over the empty cells after it, and stops at a cell that holds something", () => {
    const long = "Prepared by the planning department";
    const free = sheet({ "0,0": { text: long } });
    expect(free.cells[0]).toMatchObject({ col: 0, colSpan: 4 });
    const stopped = sheet({ "0,0": { text: long }, "0,2": { text: "Shift" } });
    expect(stopped.cells[0]).toMatchObject({ col: 0, colSpan: 2 });
    // over cells on the same fill (a form filled white to hide its grid), never onto another fill
    const white = sheet({ "0,0": { text: long, fill: "#FFFFFF" }, "0,1": { text: "", fill: "#FFFFFF" }, "0,2": { text: "", fill: "#FFF2CC" } });
    expect(white.cells[0]).toMatchObject({ col: 0, colSpan: 2 });
    expect(sheet({ "0,0": { text: long }, "0,1": { text: "", fill: "#FFFFFF" } }).cells[0].colSpan).toBeUndefined();
    // a wrapped text, a figure and a text aligned away stay in their cell
    expect(sheet({ "0,0": { text: long, wrap: true } }).cells[0].colSpan).toBeUndefined();
    expect(sheet({ "0,0": { text: "123456789012345", figure: true } }).cells[0].colSpan).toBeUndefined();
    expect(sheet({ "0,0": { text: long, align: "center" } }).cells[0].colSpan).toBeUndefined();
  });

  it("puts a figure at the far side unless the cell aligns it", () => {
    const { cells, styles } = sheet({ "0,0": { text: "12", figure: true }, "0,1": { text: "12", figure: true, align: "center" } });
    expect(styles[cells[0].style!]).toEqual({ align: "right" });
    expect(styles[cells[1].style!]).toEqual({ align: "center" });
  });

  it("reads a right-to-left sheet from its right: a cell's end is its left side", () => {
    const { cells, styles } = sheet({ "0,0": { text: "م", left: thin, right: { ...thin, w: 2 } } }, { rtl: true });
    expect(styles[cells[0].style!]).toEqual({ end: thin, start: { ...thin, w: 2 } });
  });

  it("keeps one copy of a style many cells share", () => {
    const framed: RawCell = { text: "", top: thin, right: thin, bottom: thin, left: thin };
    const { cells, styles } = sheet({ "1,1": framed, "1,2": framed, "2,1": framed, "2,2": framed });
    expect(cells.filter((c) => c.style !== undefined && styles[c.style].end && styles[c.style].bottom)).toHaveLength(4);
    expect(styles.length).toBeLessThan(cells.length);
  });
});

describe("a sheet's rows as they are written", () => {
  it("gives every place a cell or an empty one, and none where a block covers it", () => {
    const rows = previewRows({ widths: [60, 60, 60], heights: [20, 20], cells: [{ row: 0, col: 0, text: "Title", rowSpan: 2, colSpan: 2 }, { row: 1, col: 2, text: "x" }] });
    expect(rows[0].map((s) => s.col)).toEqual([0, 2]);
    expect(rows[0][0].cell?.text).toBe("Title");
    expect(rows[0][1].cell).toBeUndefined();
    expect(rows[1]).toEqual([{ col: 2, cell: { row: 1, col: 2, text: "x" } }]);
  });
});

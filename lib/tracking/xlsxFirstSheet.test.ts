import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { withSheet } from "./xlsxFirstSheet";

// A plain table put first in the sheet's own file (#628 phase 3; the production report's KPIs sheet left it 15-12, #792):
// the file keeps every tab, name and chart; the new sheet is the first and the one it opens on.
describe("a sheet put first in an existing file", async () => {
  const template = readFileSync(new URL("../../data/tracking/report-template.xlsx", import.meta.url));
  const before = await JSZip.loadAsync(template);
  const bytes = await withSheet(template, {
    name: "KPIs", title: "Production KPIs", subtitle: "Week and month", columns: ["Period", "Line", "Units made", "Output vs target", "Per 100 MH"],
    rows: [["Week", "Transformers", 120, 0.8, 3.25], ["Week", "LV panels", null, null, null], ["Week", "Machine stops", "Laser 2 h", null, null]],
    formats: { "Units made": "integer", "Output vs target": "percent", "Per 100 MH": "decimal1" }, freezeColumns: 2,
  }, "first");
  const zip = await JSZip.loadAsync(bytes), wb = await zip.file("xl/workbook.xml")!.async("string");

  it("is the first sheet, and the sheet-scoped names still point at their own tabs", async () => {
    const names = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
    const old = await before.file("xl/workbook.xml")!.async("string");
    expect(names[0]).toBe("KPIs");
    expect(names.slice(1)).toEqual([...old.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]));
    const scoped = (x: string, list: string[]) => [...x.matchAll(/localSheetId="(\d+)"[^>]*>([^<]*)</g)].map((m) => `${list[Number(m[1])]}:${m[2]}`);
    expect(scoped(wb, names)).toEqual(scoped(old, names.slice(1)));
  });

  it("opens with its numbers and formats, the rest of the book unchanged", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as unknown as ArrayBuffer);
    const s = book.worksheets[0];
    expect(s.name).toBe("KPIs");
    expect(s.getCell("A1").value).toBe("Production KPIs");
    expect(s.getCell("C4").value).toBe(120);
    expect(s.getCell("C4").numFmt).toBe("#,##0");
    expect(s.getCell("D4").numFmt).toBe("0%");
    expect(s.getCell("E4").numFmt).toBe("0.0");
    expect(s.getCell("C6").value).toBe("Laser 2 h");
    expect(book.worksheets.length).toBe(Object.keys(before.files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).length + 1);
    expect(Object.keys(zip.files).filter((p) => p.startsWith("xl/charts/")).sort()).toEqual(Object.keys(before.files).filter((p) => p.startsWith("xl/charts/")).sort());
  });

  it("refuses a second sheet of the same name", async () => {
    await expect(withSheet(bytes, { name: "KPIs", title: "", subtitle: "", columns: [], rows: [], formats: {} }, "first")).rejects.toThrow(/already/);
  });
});

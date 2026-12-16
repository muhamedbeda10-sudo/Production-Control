import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { fixSheetPr, sheetPrInOrder } from "./sheetPr";

describe("sheet properties in the file format's order (Excel's repair, 16-12)", () => {
  it("puts outlinePr before pageSetUpPr", () => {
    expect(sheetPrInOrder('<x><sheetPr><tabColor rgb="FF9CA3AF"/><pageSetUpPr fitToPage="1"/><outlinePr summaryBelow="0" summaryRight="0"/></sheetPr></x>'))
      .toBe('<x><sheetPr><tabColor rgb="FF9CA3AF"/><outlinePr summaryBelow="0" summaryRight="0"/><pageSetUpPr fitToPage="1"/></sheetPr></x>');
  });

  it("fixes an outlined, fit-to-page sheet ExcelJS writes", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("A", { properties: { tabColor: { argb: "FF9CA3AF" } }, pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
    ws.getCell("A1").value = 1;
    ws.getRow(2).outlineLevel = 1;
    const out = await fixSheetPr(new Uint8Array(await wb.xlsx.writeBuffer()));
    const xml = await (await JSZip.loadAsync(out)).file("xl/worksheets/sheet1.xml")!.async("string");
    const pr = xml.match(/<sheetPr>([\s\S]*?)<\/sheetPr>/)![1];
    expect(pr.indexOf("<outlinePr")).toBeGreaterThan(pr.indexOf("<tabColor"));
    expect(pr.indexOf("<pageSetUpPr")).toBeGreaterThan(pr.indexOf("<outlinePr"));
  });
});

import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { addNativeCharts, type NativeChart } from "./nativeCharts";

// ADR 0107 (#802, Beda 15-12): a report's charts are Excel's own, added to the file ExcelJS wrote, reading the cells
// beside them.

async function book(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daily Report");
  ws.addRows([["Day", "Made", "Target"], ["1 Dec", 4, 5], ["2 Dec", 6, 5]]);
  wb.addWorksheet("Other's");
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const bar: NativeChart = {
  form: "combo", title: "Made a day", catCol: "A", from: 2, to: 3, labels: true,
  series: [{ col: "B", nameRow: 1, kind: "bar", color: "1F7A4D" }, { col: "C", nameRow: 1, kind: "line", color: "374151", dashed: true }],
  at: { col: 4, row: 0, cols: 8, rows: 14 },
};

describe("ADR 0107: Excel's own charts", () => {
  it("adds the chart, its drawing on the sheet and their parts; the file opens again", async () => {
    const out = await addNativeCharts(await book(), new Map([["Daily Report", [bar, { ...bar, form: "pie", series: [bar.series[0]] }]], ["Other's", []]]));
    const zip = await JSZip.loadAsync(out);
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet).toMatch(/<drawing r:id="[^"]+"\/><\/worksheet>|<drawing r:id="[^"]+"\/>/);
    expect(await zip.file("xl/worksheets/_rels/sheet1.xml.rels")!.async("string")).toMatch(/drawings\/drawing1\.xml/);
    const chart = await zip.file("xl/charts/chart1.xml")!.async("string");
    expect(chart).toContain("<c:barChart>");
    expect(chart).toContain("<c:lineChart>");
    expect(chart).toContain("'Daily Report'!$B$2:$B$3");
    expect(await zip.file("xl/charts/chart2.xml")!.async("string")).toContain("<c:pieChart>");
    expect(await zip.file("[Content_Types].xml")!.async("string")).toMatch(/chart2\.xml.*drawingml\.chart\+xml/);
    expect(zip.file("xl/worksheets/_rels/sheet2.xml.rels")).toBeNull(); // a sheet with no chart is left alone
    const again = new ExcelJS.Workbook();
    await again.xlsx.load(out as unknown as ArrayBuffer);
    expect(again.getWorksheet("Daily Report")!.getCell("B3").value).toBe(6);
  });
});

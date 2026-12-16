import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { blockViews, tableView } from "@/lib/domain/reports/run";

// #883: the report's Excel file keeps its totals and derived figures as formulas, so a figure changed in the file carries.

vi.mock("server-only", () => ({}));
const { reportWorkbookOf } = await import("./excel");

const ctx = { day: "2026-12-14", from: "2026-12-14", to: "2026-12-14", shift: "full", shiftLabel: "", month: "", trackerMonth: "", today: "2026-12-15", line: "", slug: "production", page: "main" };
const rows = [
  { line: "TR", lineName: "Transformers", madeOnDay: 18, target: 30, outputVsTarget: 0.6, diff: -12 },
  { line: "LV", lineName: "LV panels", madeOnDay: 12, target: 10, outputVsTarget: 1.2, diff: 2 },
  { line: "MB", lineName: "Meter boxes", madeOnDay: null, target: null, outputVsTarget: null, diff: null },
];

async function sheetOf(v: ReturnType<typeof tableView>) {
  const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null, pages: [{ id: "main", title: "Summary", sections: [{ views: [v], failed: [] }] }] });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  const book = await (await JSZip.loadAsync(bytes)).file("xl/workbook.xml")!.async("string");
  return Object.assign(wb, { recalcs: /<calcPr[^>]*fullCalcOnLoad="1"/.test(book) });
}
const cells = (ws: ExcelJS.Worksheet) => {
  const out: { a: string; f?: string; v: unknown }[] = [];
  ws.eachRow((r) => r.eachCell((c) => { const f = (c.value as { formula?: string } | null)?.formula; out.push({ a: c.address, ...(f ? { f } : {}), v: f ? (c.value as { result?: unknown }).result : c.value }); }));
  return out;
};

describe("#883 the report's Excel figures as formulas", () => {
  it("writes a source's derived column over its row's cells and the Total row as SUBTOTAL, keeping the app's figures", async () => {
    const v = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }, { field: "target" }, { field: "outputVsTarget" }, { field: "diff" }], total: ["madeOnDay", "target", "diff"] }, rows, ctx, "t");
    const wb = await sheetOf(v);
    expect(wb.recalcs).toBe(true);
    const all = cells(wb.worksheets[0]);
    const head = all.find((c) => c.v === "Output vs target")!.a;
    const r0 = Number(head.slice(1)) + 1;
    const at = (a: string) => all.find((c) => c.a === a);
    expect(at(`D${r0}`)).toEqual({ a: `D${r0}`, f: `IF(OR(B${r0}="",N(C${r0})=0),"",B${r0}/C${r0})`, v: 0.6 });
    expect(at(`E${r0 + 1}`)).toEqual({ a: `E${r0 + 1}`, f: `IF(OR(B${r0 + 1}="",C${r0 + 1}=""),"",B${r0 + 1}-C${r0 + 1})`, v: 2 });
    const t = r0 + 3;
    expect(at(`A${t}`)?.v).toBe("Total");
    expect(at(`B${t}`)).toEqual({ a: `B${t}`, f: `SUBTOTAL(9,B${r0}:B${r0 + 2})`, v: 30 });
    expect(at(`C${t}`)).toEqual({ a: `C${t}`, f: `SUBTOTAL(9,C${r0}:C${r0 + 2})`, v: 40 });
    // the Total row's derived column: its calc over the Total row (made − target of the totals), not a sum of the rows
    expect(at(`E${t}`)).toEqual({ a: `E${t}`, f: `IF(OR(B${t}="",C${t}=""),"",B${t}-C${t})`, v: -10 });
  });

  it("writes no formula when an operand is not a column of the table, and a group's subtotal as SUBTOTAL over its rows", async () => {
    const v = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }, { field: "outputVsTarget" }], groupRows: { by: "line", total: true }, total: ["madeOnDay"] }, rows, ctx, "t");
    const all = cells((await sheetOf(v)).worksheets[0]);
    expect(all.filter((c) => c.f?.startsWith("IF("))).toEqual([]);
    const groups = all.filter((c) => c.f?.startsWith("SUBTOTAL") && c.a.startsWith("B"));
    expect(groups.map((c) => c.v ?? 0)).toEqual([18, 12, 0, 30]); // TR's, LV's, MB's, then the Total
    const tr = Number(groups[0].a.slice(1));
    expect(groups[0].f).toBe(`SUBTOTAL(9,B${tr + 1}:B${tr + 1})`);
  });

  it("keeps a linked derived figure's link and shows its formula's figure", async () => {
    const v = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }, { field: "target" }, { field: "diff", link: { screen: "tracker", line: "{line}" } }] }, rows, ctx, "t");
    const all = cells((await sheetOf(v)).worksheets[0]);
    const r0 = Number(all.find((c) => c.v === "Vs target")!.a.slice(1)) + 1;
    expect(all.find((c) => c.a === `D${r0}`)).toEqual({ a: `D${r0}`, f: `HYPERLINK("https://atc.test/tracker?line=TR",IF(OR(B${r0}="",C${r0}=""),"",B${r0}-C${r0}))`, v: -12 });
  });
});

describe("#999 drawing in the Excel file", () => {
  it("writes a column's own look, a top rule, a pivot's Trend sparklines and a drawing's shapes with their texts and link", async () => {
    const t = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName", xl: { fill: "#FFEEAA", bold: true, align: "center", border: "medium", borderColor: "brand" } },
      { field: "madeOnDay", rules: [{ kind: "top", n: 1, accent: "ok" }] }, { field: "target" }] }, rows, ctx, "t");
    const p = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "line" }], pivot: { rows: ["line"], cols: "lineName", value: "madeOnDay", spark: { kind: "column", color: "#123456" } } }, rows, ctx, "p");
    const [d] = blockViews({ kind: "drawing", query: { source: "lines" }, rows: 4, items: [
      { shape: "roundRect", at: { col: 0, row: 0, cols: 3, rows: 3 }, text: "{lineName}\n{madeOnDay} made", fill: "ok", shadow: true, go: "main" },
      { shape: "textBox", at: { col: 3, row: 0, cols: 4, rows: 1 }, text: "Note", color: "#9C2006" }] }, () => rows, ctx, "d");
    expect(d).toMatchObject({ kind: "drawing", items: [{ text: "Transformers\n18 made" }, { text: "Note" }] });
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
      pages: [{ id: "main", title: "Summary", sections: [{ views: [d, t, p], failed: [] }] }] });
    const zip = await JSZip.loadAsync(bytes);
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet).toContain('type="top10"');
    expect(sheet).toMatch(/<x14:sparklineGroup type="column"[^>]*><x14:colorSeries rgb="FF123456"\/>/);
    expect(sheet.indexOf("<drawing ")).toBeLessThan(sheet.indexOf("<extLst>"));
    const drawing = await zip.file("xl/drawings/drawing1.xml")!.async("string");
    expect(drawing).toContain("<a:t>Transformers</a:t>");
    expect(drawing).toContain('txBox="1"');
    expect(await zip.file("xl/drawings/_rels/drawing1.xml.rels")!.async("string")).toContain("Target=\"#'Summary'!A1\"");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const all = cells(wb.worksheets[0]);
    const tr = all.find((c) => c.v === "Transformers")!;
    const x = wb.worksheets[0].getCell(tr.a);
    expect((x.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFFEEAA");
    expect(x.border.top?.style).toBe("medium");
    expect(all.some((c) => c.v === "Trend")).toBe(true);
  });
});

describe("#1103 the app's one Excel theme", () => {
  it("frames a table with a hairline under each row, light heads, a light green Total row and – for a zero", async () => {
    const v = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }, { field: "target" }], total: ["madeOnDay"] }, rows, ctx, "t");
    const ws = (await sheetOf(v)).worksheets[0];
    let head = 0;
    ws.eachRow((r, n) => { if (r.getCell(1).value === "Line" || r.getCell(2).value === "Made on the day" || (typeof r.getCell(2).value === "string" && /made/i.test(r.getCell(2).value as string))) head = head || n; });
    expect(head).toBeGreaterThan(0);
    const h = ws.getCell(head, 2), b = ws.getCell(head + 1, 2), t = ws.getCell(head + 4, 2);
    expect(h.fill).toMatchObject({ fgColor: { argb: "FFE8F3EC" } });
    expect(h.font).toMatchObject({ bold: true, color: { argb: "FF093F2E" }, name: "Poppins" });
    expect(h.border?.bottom).toMatchObject({ style: "medium", color: { argb: "FF1A8150" } });
    expect(b.border).toEqual({ bottom: { style: "thin", color: { argb: "FFD3E2D9" } } });
    expect(b.numFmt).toBe('#,##0;-#,##0;"–"');
    expect(t.fill).toMatchObject({ fgColor: { argb: "FFE8F3EC" } });
    expect(t.border?.top).toMatchObject({ style: "medium" });
  });
});

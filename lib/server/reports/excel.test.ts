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
    expect(all.find((c) => c.a === `D${r0}`)).toEqual({ a: `D${r0}`, f: `HYPERLINK("https://atc.test/orders?line=TR",IF(OR(B${r0}="",C${r0}=""),"",B${r0}-C${r0}))`, v: -12 });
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

describe("#1146 a figure's link inside the file picks its rows by the report's slicers", () => {
  it("lands on the rows whose fields hold the link's Part and Stage, not the whole table", async () => {
    const made = [
      { line: "TR", lineName: "Transformers", component: "Cable Box", stage: "Cutting", mo: "A", today: 8 },
      { line: "TR", lineName: "Transformers", component: "Core", stage: "Cutting", mo: "B", today: 30 },
      { line: "TR", lineName: "Transformers", component: "Core", stage: "Cutting", mo: "C", today: 24 },
      { line: "TR", lineName: "Transformers", component: "Core", stage: "Welding", mo: "B", today: 5 },
    ];
    const behind = tableView({ kind: "table", query: { source: "moStages" }, columns: [{ field: "lineName" }, { field: "component" }, { field: "stage" }, { field: "mo" }, { field: "today" }] }, made, ctx, "u", ctx);
    const fig = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }] }, rows.slice(0, 1), ctx, "t");
    fig.rows[0].cells[1].h = "/reports/production?page=rec&mPart=Core&mStage=Cutting";
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
      slicers: [{ param: "mPart", field: "component" }, { param: "mStage", field: "stage" }],
      pages: [{ id: "main", title: "Summary", sections: [{ views: [fig], failed: [] }] }, { id: "rec", title: "Sources", sections: [{ views: [behind], failed: [] }] }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const link = cells(wb.getWorksheet("Summary")!).find((c) => c.f?.startsWith("HYPERLINK"))!.f!;
    const src = cells(wb.getWorksheet("Sources")!), rowOf = (mo: string, stage: string) => Number(src.find((c) => c.v === mo && src.some((x) => x.a === `C${c.a.slice(1)}` && x.v === stage))!.a.slice(1));
    expect(link).toBe(`HYPERLINK("#'Sources'!A${rowOf("B", "Cutting")}:E${rowOf("C", "Cutting")}",18)`);
  });
});

describe("#1225 a pieces-only figure's link lands on its pieces rows; a pcs cell's colour is Excel's own format", () => {
  it("tries the page's next table that holds the figure's words when its own table has none", async () => {
    const units = tableView({ kind: "table", query: { source: "moStages" }, columns: [{ field: "lineName" }, { field: "component" }, { field: "stage" }, { field: "mo" }, { field: "today" }] },
      [{ line: "MB", lineName: "Meter boxes", component: "M. D.", stage: "Cutting", mo: "A", today: 4 }], ctx, "units-mos", ctx);
    const pieces = tableView({ kind: "table", query: { source: "bomParts" }, columns: [{ field: "lineName" }, { field: "bom" }, { field: "component" }, { field: "stage" }, { field: "pcs" }] },
      [{ line: "MB", lineName: "Meter boxes", bom: "DMB-1", component: "M. D.", stage: "Cutting", pcs: 3 }, { line: "MB", lineName: "Meter boxes", bom: "DMB-1", component: "BODY", stage: "Cutting", pcs: 488 }], ctx, "loose-parts", ctx);
    const fig = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }] }, rows.slice(0, 1), ctx, "t");
    fig.rows[0].cells[1].h = "/reports/production?page=rec&mPart=BODY&mStage=Cutting";
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
      slicers: [{ param: "mPart", field: "component" }, { param: "mStage", field: "stage" }],
      pages: [{ id: "main", title: "Summary", sections: [{ views: [fig], failed: [] }] }, { id: "rec", title: "Sources", sections: [{ views: [units, pieces], failed: [] }] }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const link = cells(wb.getWorksheet("Summary")!).find((c) => c.f?.startsWith("HYPERLINK"))!.f!;
    const body = cells(wb.getWorksheet("Sources")!).find((c) => c.v === 488)!.a.slice(1);
    expect(link).toBe(`HYPERLINK("#'Sources'!A${body}:E${body}",18)`);
  });

  it("writes a when-contains rule over the cell's own value as a conditional format, not paint", async () => {
    const v = tableView({ kind: "table", query: { source: "departments" }, columns: [{ field: "dept" }, { field: "shown", rules: [{ kind: "when", op: "contains", value: "pcs", accent: "warn" }] }] },
      [{ dept: "Cutting", shown: "12 units + 4 pcs" }, { dept: "Bending", shown: 7 }], ctx, "d");
    const ws = (await sheetOf(v)).worksheets[0];
    const cf = (ws as unknown as { conditionalFormattings: { ref: string; rules: { type: string; formulae?: string[] }[] }[] }).conditionalFormattings;
    const at = cells(ws).find((c) => c.v === "12 units + 4 pcs")!.a;
    expect(cf.some((x) => x.rules.some((r) => r.type === "expression" && r.formulae?.[0] === `NOT(ISERROR(SEARCH("pcs",${x.ref.split(/[ :]/)[0]})))`))).toBe(true);
    expect(ws.getCell(at).font?.bold).not.toBe(true);
  });
});

describe("#1146 a table whose first column names several rows follows the Shift cell row by row", () => {
  it("matches each row to the same row of the other shifts by its words, never another row's", async () => {
    const all = [
      { line: "TR", lineName: "Transformers", component: "Cable Box", mo: "A", today: 8 },
      { line: "TR", lineName: "Transformers", component: "Core", mo: "B", today: 30 },
    ];
    const view = (r: typeof all) => [{ views: [tableView({ kind: "table", query: { source: "moStages" }, columns: [{ field: "lineName" }, { field: "component" }, { field: "mo" }, { field: "today" }] }, r, ctx, "u")], failed: [] }];
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
      pages: [{ id: "rec", title: "Sources", sections: view(all), picks: { days: null, shifts: true, own: { day: "", shift: "full" }, views: { "|full": view(all), "|day": view([{ ...all[1], today: 12 }]), "|night": view([all[0], { ...all[1], today: 18 }]) } } }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const got = cells(wb.getWorksheet("Sources")!);
    // a row keeps its own words in every shift it is in, and is empty in a shift it is not in
    expect(got.filter((c) => /^[BC]/.test(c.a) && c.f && c.a !== "C3").map((c) => c.f!.replace(/^CHOOSE\(\$C\$3,/, ""))).toEqual(['"Cable Box","","Cable Box")', '"A","","A")']);
    expect(got.filter((c) => c.a.startsWith("D") && c.f).map((c) => c.f!.replace(/^CHOOSE\(\$C\$3,/, ""))).toEqual(['8,"",8)', "30,12,18)"]);
  });
});

describe("#1269: actual against plan in the file", () => {
  it("keeps the table and its formulas, and draws Excel's own bars over the share, the plan an outline", async () => {
    const v = tableView({ kind: "table", query: { source: "lines" }, columns: [{ field: "lineName" }, { field: "madeOnDay" }, { field: "target" }, { field: "outputVsTarget" }], against: { actual: "madeOnDay", plan: "target", share: "outputVsTarget" } }, rows, ctx, "t");
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null, pages: [{ id: "main", title: "Summary", sections: [{ views: [v], failed: [] }] }] });
    const zip = await JSZip.loadAsync(bytes), chart = await zip.file("xl/charts/chart1.xml")!.async("string");
    expect(chart).toContain("LV panels met the target; Transformers did not");
    expect(chart).toMatch(/<c:barDir val="bar"\/>/);
    expect(chart).toMatch(/<c:overlap val="100"\/>/);
    expect(chart).toMatch(/<a:noFill\/><a:ln w="15875">/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const all = cells(wb.worksheets[0]), r = Number(all.find((c) => c.v === "Output vs target")!.a.slice(1)) + 1;
    expect(all.find((c) => c.a === `D${r}`)?.f).toContain(`B${r}/C${r}`);
    expect(all.find((c) => c.a === `E${r}`)).toEqual({ a: `E${r}`, f: `IF(N(C${r})>0,1,"")`, v: 1 });
    expect(all.find((c) => c.a === `E${r + 2}`)?.v ?? "").toBe("");
  });
});

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { blockViews } from "@/lib/domain/reports/run";
import type { Block, ExcelNav, Query, SheetSpec } from "@/lib/domain/reports/spec";
import type { Row } from "@/lib/domain/reports/template";

// #948 (Beda 16-12): the Excel file walked, printed and handed out in its own way: sheets named, ordered, coloured,
// frozen, merged; an index with links and back links; the print; period cells the figures follow; protection.

vi.mock("server-only", () => ({}));
const { reportWorkbookOf, headerFooterOf } = await import("./excel");

const ctx = { day: "2026-12-15", from: "2026-12-14", to: "2026-12-15", shift: "full", shiftLabel: "", month: "", trackerMonth: "", today: "2026-12-16", line: "", slug: "production", page: "a", addr: "" };
const ROWS: Record<string, Row[]> = {
  papers: [{ day: "2026-12-14", line: "TR", stage: "Cutting", qty: 5 }, { day: "2026-12-15", line: "TR", stage: "Cutting", qty: 7 }, { day: "2026-12-15", line: "LV", stage: "Welding", qty: 4 }],
};
const tile: Block = { kind: "tiles", items: [{ label: "Pieces", query: { source: "papers", measures: [{ id: "pcs", agg: "sum", field: "qty" }] }, value: "pcs" }] };
const table: Block = { kind: "table", query: { source: "papers" }, columns: [{ field: "day" }, { field: "stage" }, { field: "qty" }] };

async function book(nav: ExcelNav, sheets: Record<string, SheetSpec> = {}) {
  const data = new Map<Query, Row[]>();
  const rowsOf = (q: Query) => { const r = ROWS[q.source] ?? []; data.set(q, r); return r; };
  const page = (id: string, title: string, b: Block) => ({ id, title, ...(sheets[id] ? { sheet: sheets[id] } : {}), sections: [{ title: `${title} part`, views: blockViews(b, rowsOf, { ...ctx, page: id }, id, true), failed: [], data }] });
  return reportWorkbookOf({ title: "Production", slug: "production", scope: "14-15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
    nav, period: { from: "2026-12-14", to: "2026-12-15" },
    pages: [page("a", "A", tile), page("b", "B", table), page("c", "C", table)] });
}
const load = async (bytes: Uint8Array) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer); return wb; };

describe("#948 the Excel file's own navigation, print and protection", () => {
  it("names, orders, merges, colours and freezes the sheets; an index links them and each links back", async () => {
    const wb = await load(await book({ index: "Index", period: true, protect: { edit: ["data", "period"] }, print: { paper: "A3" } }, {
      b: { order: 1, name: "B sheet", color: "C00000", freeze: { rows: 4, cols: 1 }, print: { orientation: "portrait", header: "{title} | {date}" } },
      c: { into: "a" },
    }));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Index", "B sheet", "A", "Data"]);
    const b = wb.getWorksheet("B sheet")!, a = wb.getWorksheet("A")!, index = wb.getWorksheet("Index")!;
    expect(b.views[0]).toMatchObject({ state: "frozen", ySplit: 4, xSplit: 1 });
    expect(b.properties.tabColor).toEqual({ argb: "FFC00000" });
    expect(b.pageSetup).toMatchObject({ paperSize: 8, orientation: "portrait" });
    expect(a.pageSetup).toMatchObject({ paperSize: 8, orientation: "landscape" });
    expect(b.headerFooter.oddHeader).toBe("&L&8Production · B sheet — 14-15 Dec&R&8&D");
    // C written on A's sheet, under its own heading
    const words = (ws: ExcelJS.Worksheet) => { const t: string[] = []; ws.eachRow((r) => r.eachCell((c) => { if (typeof c.value === "string") t.push(c.value); })); return t; };
    expect(words(a)).toContain("C");
    expect(words(a)).toContain("C PART"); // a section's heading on its dark band (the theme's default, #1103)
    // the index: a link per sheet; each sheet a link back
    const links: string[] = [];
    index.eachRow((r) => r.eachCell((c) => { const v = c.value as { formula?: string }; if (v?.formula?.startsWith("HYPERLINK")) links.push(v.formula); }));
    expect(links).toEqual([`HYPERLINK("#'B sheet'!A1","B sheet")`, `HYPERLINK("#'A'!A1","A")`]);
    const back: string[] = [];
    a.getRow(2).eachCell((c) => { const v = c.value as { formula?: string }; if (v?.formula) back.push(v.formula); });
    expect(back).toEqual([`HYPERLINK("#'Index'!A1","◂ Index")`]);
    // locked, with the period cells and the Data sheet's values open
    expect((a as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet).toBe(true);
    expect(index.getCell("B4").protection?.locked).toBe(false);
    expect(a.getCell("A1").protection?.locked).not.toBe(false);
    const open: string[] = [];
    wb.getWorksheet("Data")!.eachRow((r) => r.eachCell((c) => { if (c.protection?.locked === false) open.push(String(c.value)); }));
    expect(open).toEqual(expect.arrayContaining(["2026-12-14", "Cutting", "5"]));
  });

  it("writes a header / footer's parts and codes", () => {
    expect(headerFooterOf("Factory & Co | {title} | Page {page} of {pages}", "R&D")).toBe("&L&8Factory && Co&C&8R&&D&R&8Page &P of &N");
    expect(headerFooterOf("{sheet}", "x")).toBe("&C&8&A");
  });

  it("recalculates the period's figures from the index's From / To cells (LibreOffice here)", async (t) => {
    if (!existsSync("/usr/bin/soffice")) return t.skip();
    const dir = mkdtempSync(join(tmpdir(), "rep948-"));
    const wb = await load(await book({ period: true }));
    // the tile's figure: the sum over both days, then over the 15th only
    const tileCell = () => { let at = ""; wb.getWorksheet("A")!.eachRow((r) => r.eachCell((c) => { const v = c.value as { formula?: string; result?: unknown }; if (!at && v?.formula?.includes("SUMPRODUCT") && v.result === 16) at = c.address; })); return at; };
    const at = tileCell();
    expect(at).not.toBe("");
    wb.getWorksheet("Index")!.getCell("B4").value = new Date("2026-12-15T00:00:00Z");
    writeFileSync(join(dir, "r.xlsx"), Buffer.from(await wb.xlsx.writeBuffer()));
    const user = join(dir, "lo", "user");
    mkdirSync(user, { recursive: true });
    writeFileSync(join(user, "registrymodifications.xcu"), `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>`);
    execFileSync("soffice", [`-env:UserInstallation=file://${join(dir, "lo")}`, "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", join(dir, "out"), join(dir, "r.xlsx")], { stdio: "ignore", timeout: 120_000 });
    const after = await load(readFileSync(join(dir, "out", "r.xlsx")));
    const v = after.getWorksheet("A")!.getCell(at).value as { result?: unknown };
    expect(v.result).toBe(11);
  }, 180_000);
});

describe("#1099 a Shift cell the sheet's tables follow", () => {
  it("writes the cell with its three choices and each figure that differs by shift as one formula over it", async () => {
    const by: Record<string, Row[]> = {
      full: [{ dept: "Cutting", made: "3 units + 2 pcs", qty: 5 }, { dept: "Welding", made: 4, qty: 4 }],
      day: [{ dept: "Cutting", made: 2, qty: 3 }, { dept: "Welding", made: 4, qty: 4 }],
      night: [{ dept: "Cutting", made: "1 units + 2 pcs", qty: 2 }],
    };
    const b: Block = { kind: "table", query: { source: "papers" }, columns: [{ field: "dept" }, { field: "made" }, { field: "qty" }] };
    const views = (s: string) => [{ views: blockViews(b, () => by[s], ctx, "d", false), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
      pages: [{ id: "daily", title: "Daily", sections: views("full"), picks: { days: null, shifts: true, own: { day: "", shift: "full" }, views: { "|full": views("full"), "|day": views("day"), "|night": views("night") } } }] }));
    const ws = wb.getWorksheet("Daily")!;
    expect(ws.getCell("B2").value).toBe("Day + Night");
    expect(ws.getCell("B2").dataValidation?.formulae).toEqual(['"Day + Night,Day,Night"']);
    expect(ws.views[0]).toMatchObject({ ySplit: 2 });
    const f: string[] = [];
    ws.eachRow((r) => r.eachCell((c) => { const v = c.value as { formula?: string }; if (v?.formula?.startsWith("CHOOSE")) f.push(v.formula); }));
    // the pick's number stands once, unseen, beside the cell
    expect((ws.getCell("C2").value as { formula?: string }).formula).toBe('MATCH($B$2,{"Day + Night","Day","Night"},0)');
    const pick = "CHOOSE($C$2";
    // Cutting's made and qty differ by shift; Welding made nothing at night (empty), its figures the same day and full
    expect(f).toEqual([`${pick},"3 units + 2 pcs",2,"1 units + 2 pcs")`, `${pick},5,3,2)`, `${pick},4,4,"")`, `${pick},4,4,"")`]);
  });
});

describe("#1212 a Day cell beside the Shift cell: the sheet's tables follow both", () => {
  const by: Record<string, Row[]> = {
    "|full": [{ dept: "Cutting", made: "5 units + 2 pcs", qty: 9 }, { dept: "Welding", made: 7, qty: 7 }],
    "|day": [{ dept: "Cutting", made: 3, qty: 6 }, { dept: "Welding", made: 7, qty: 7 }],
    "|night": [{ dept: "Cutting", made: "2 units + 2 pcs", qty: 3 }],
    "2026-12-14|full": [{ dept: "Cutting", made: 2, qty: 4 }],
    "2026-12-14|day": [{ dept: "Cutting", made: 2, qty: 4 }],
    "2026-12-14|night": [],
    "2026-12-15|full": [{ dept: "Cutting", made: "3 units + 2 pcs", qty: 5 }, { dept: "Welding", made: 7, qty: 7 }],
    "2026-12-15|day": [{ dept: "Cutting", made: 1, qty: 2 }, { dept: "Welding", made: 7, qty: 7 }],
    "2026-12-15|night": [{ dept: "Cutting", made: "2 units + 2 pcs", qty: 3 }],
  };
  const b: Block = { kind: "table", query: { source: "papers" }, columns: [{ field: "dept" }, { field: "made" }, { field: "qty" }] };
  const views = (k: string) => [{ views: blockViews(b, () => by[k], ctx, "d", false), failed: [] }];
  const file = () => reportWorkbookOf({ title: "Production", slug: "production", scope: "14-15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
    pages: [{ id: "daily", title: "Daily", sections: views("|full"), picks: { days: ["2026-12-14", "2026-12-15"], shifts: true, own: { day: "", shift: "full" }, views: Object.fromEntries(Object.keys(by).map((k) => [k, views(k)])) } }] });

  it("lists All days and each day on a hidden sheet, and picks each figure by day x shift", async () => {
    const wb = await load(await file());
    const ws = wb.getWorksheet("Daily")!;
    expect([ws.getCell("A2").value, ws.getCell("B2").value, ws.getCell("C2").value, ws.getCell("D2").value]).toEqual(["Day", "All days", "Shift", "Day + Night"]);
    expect(ws.getCell("B2").dataValidation?.formulae).toEqual(["'Lists'!$A$1:$A$3"]);
    const lists = wb.getWorksheet("Lists")!;
    expect(lists.state).toBe("hidden");
    expect([1, 2, 3].map((r) => lists.getCell(r, 1).value)).toEqual(["All days", "Mon 14-12", "Tue 15-12"]);
    const f: string[] = [];
    ws.eachRow((r) => r.eachCell((c) => { const v = c.value as { formula?: string }; if (v?.formula?.startsWith("CHOOSE") && c.address !== "E2") f.push(v.formula); }));
    expect((ws.getCell("E2").value as { formula?: string }).formula).toBe(`(MATCH($B$2,'Lists'!$A$1:$A$3,0)-1)*3+MATCH($D$2,{"Day + Night","Day","Night"},0)`);
    const pick = "CHOOSE($E$2";
    // a day x shift with no paper says so on the table's first row, never another day's department
    expect(f[0]).toBe(`${pick},"Cutting","Cutting","Cutting","Cutting","Cutting","Nothing to show for these filters","Cutting","Cutting","Cutting")`);
    expect(f[1]).toBe(`${pick},"5 units + 2 pcs",3,"2 units + 2 pcs",2,2,"","3 units + 2 pcs",1,"2 units + 2 pcs")`);
    expect(f[2]).toBe(`${pick},9,6,3,4,4,"",5,2,3)`);
  });

  it.skipIf(!existsSync("/usr/bin/soffice"))("recalculates to the day and shift picked (LibreOffice)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "daycell-"));
    const wb = await load(await file());
    const ws = wb.getWorksheet("Daily")!;
    let at = "";
    ws.eachRow((r) => r.eachCell((c) => { const v = c.value as { formula?: string }; if (!at && v?.formula?.includes(",9,6,3,")) at = c.address; }));
    ws.getCell("B2").value = "Tue 15-12";
    ws.getCell("D2").value = "Night";
    writeFileSync(join(dir, "r.xlsx"), Buffer.from(await wb.xlsx.writeBuffer()));
    const user = join(dir, "lo", "user");
    mkdirSync(user, { recursive: true });
    writeFileSync(join(user, "registrymodifications.xcu"), `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>`);
    execFileSync("soffice", [`-env:UserInstallation=file://${join(dir, "lo")}`, "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", join(dir, "out"), join(dir, "r.xlsx")], { stdio: "ignore", timeout: 120_000 });
    const after = await load(readFileSync(join(dir, "out", "r.xlsx")));
    expect((after.getWorksheet("Daily")!.getCell(at).value as { result?: unknown }).result).toBe(3);
  }, 180_000);

  it("matches a line's table by its title when a day has no table of another line, and a group's heading by its label", async () => {
    const t: Block = { kind: "table", query: { source: "papers" }, splitBy: "line", groupRows: { by: "stage", open: true }, columns: [{ field: "item" }, { field: "qty" }] };
    const rowsBy: Record<string, Row[]> = {
      "|full": [{ line: "LV", stage: "Cutting", item: "Body", qty: 5 }, { line: "MB", stage: "Cutting", item: "Body", qty: 9 }],
      "2026-12-14|full": [{ line: "MB", stage: "Cutting", item: "Body", qty: 9 }],
      "2026-12-15|full": [{ line: "LV", stage: "Cutting", item: "Body", qty: 5 }],
    };
    const v = (k: string) => [{ views: blockViews(t, () => rowsBy[k], ctx, "m", false), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "14-15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
      pages: [{ id: "m", title: "Machines", sections: v("|full"), picks: { days: ["2026-12-14", "2026-12-15"], shifts: false, own: { day: "", shift: "full" }, views: Object.fromEntries(Object.keys(rowsBy).map((k) => [k, v(k)])) } }] }));
    const f: string[] = [];
    wb.getWorksheet("Machines")!.eachRow((r) => r.eachCell((c) => { const x = c.value as { formula?: string }; if (x?.formula?.startsWith("CHOOSE")) f.push(x.formula); }));
    // the LV table: its row 5 on All days and the 15th, nothing on the 14th; the MB table the other way round
    expect(f.filter((x) => x.endsWith(',5,"",5)'))).toHaveLength(1);
    expect(f.filter((x) => x.endsWith(',9,9,"")'))).toHaveLength(1);
    expect(f.some((x) => x.includes('"Cutting (1)","","Cutting (1)"'))).toBe(true);
  });

  it("shows a picked day's own rows from the top, its first column too, and nothing of the other days (#1241)", async () => {
    const t: Block = { kind: "table", query: { source: "papers" }, columns: [{ field: "part" }, { field: "qty" }], total: ["qty"] };
    const rowsBy: Record<string, Row[]> = {
      "|full": [{ part: "Recut", qty: 4 }, { part: "Recut", qty: 6 }],
      "2026-12-14|full": [{ part: "Recut", qty: 4 }, { part: "Old MO", qty: 2 }],
      "2026-12-15|full": [{ part: "Recut", qty: 6 }],
    };
    const v = (k: string) => [{ views: blockViews(t, () => rowsBy[k], ctx, "x", false), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "14-15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
      pages: [{ id: "x", title: "Extra", sections: v("|full"), picks: { days: ["2026-12-14", "2026-12-15"], shifts: false, own: { day: "", shift: "full" }, views: Object.fromEntries(Object.keys(rowsBy).map((k) => [k, v(k)])) } }] }));
    const ws = wb.getWorksheet("Extra")!;
    const rows: unknown[][] = [];
    ws.eachRow((r, n) => { if (n > 3) rows.push([r.getCell(1).value, (r.getCell(2).value as { formula?: string })?.formula ?? r.getCell(2).value]); });
    const pick = "$C$2";
    // a day shows its own rows from the top, in its order: the 14th its Recut then Old MO, the 15th its one Recut and
    // nothing under it (#1241)
    expect(rows.slice(0, 2)).toEqual([["Recut", `CHOOSE(${pick},4,4,6)`], [{ formula: `CHOOSE(${pick},"Recut","Old MO","")`, result: "Recut" }, `CHOOSE(${pick},6,2,"")`]]);
    expect(rows[2]).toEqual(["Total", "SUBTOTAL(9,B4:B5)"]);
  });

  it("opens each day's own order from a row the days share, and keeps a month of long words out of the formula (#1241)", async () => {
    const t: Block = { kind: "table", query: { source: "papers" }, columns: [{ field: "line" }, { field: "mo", link: { screen: "order", mo: "{mo}", line: "TR" } }, { field: "qty", format: "pct" }, { field: "note" }] };
    const days = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const rowsBy: Record<string, Row[]> = { "|full": [{ line: "TR", mo: "MO 1", note: "n" }], ...Object.fromEntries(days.map((d, i) => [`${d}|full`, [{ line: "TR", mo: `MO ${i + 1}`, qty: 0.5, note: `${d} ${"x".repeat(200)}` }]])) };
    const v = (k: string) => [{ views: blockViews(t, () => rowsBy[k], ctx, "x", false), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "1-30 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
      pages: [{ id: "x", title: "Late", sections: v("|full"), picks: { days, shifts: false, own: { day: "", shift: "full" }, views: Object.fromEntries(Object.keys(rowsBy).map((k) => [k, v(k)])) } }] }));
    const ws = wb.getWorksheet("Late")!, f = (a: string) => (ws.getCell(a).value as { formula: string }).formula;
    expect(f("B4")).toMatch(/^HYPERLINK\(CHOOSE\(/);
    expect(f("B4")).toContain("MO+2");
    expect(ws.getCell("C4").numFmt).toContain("%");
    expect(f("D4")).toBe("INDEX('Day picks'!$A$1:$AE$1,$C$2)");
    expect(wb.getWorksheet("Day picks")!.state).toBe("hidden");
  });

  it("adds a group only another day holds, its heading and rows empty on the other days", async () => {
    const t: Block = { kind: "table", query: { source: "papers" }, groupRows: { by: "bom", open: true }, columns: [{ field: "part" }, { field: "qty" }] };
    const rowsBy: Record<string, Row[]> = {
      "|full": [{ bom: "A1", part: "Tank", qty: 3 }],
      "2026-12-14|full": [{ bom: "A1", part: "Tank", qty: 1 }, { bom: "B2", part: "Core", qty: 2 }],
      "2026-12-15|full": [{ bom: "A1", part: "Tank", qty: 3 }],
    };
    const v = (k: string) => [{ views: blockViews(t, () => rowsBy[k], ctx, "x", false), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "14-15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null,
      pages: [{ id: "x", title: "Loose", sections: v("|full"), picks: { days: ["2026-12-14", "2026-12-15"], shifts: false, own: { day: "", shift: "full" }, views: Object.fromEntries(Object.keys(rowsBy).map((k) => [k, v(k)])) } }] }));
    const rows: unknown[][] = [];
    wb.getWorksheet("Loose")!.eachRow((r, n) => { if (n > 3) rows.push([1, 2].map((c) => (r.getCell(c).value as { formula?: string })?.formula ?? r.getCell(c).value)); });
    const pick = "$C$2";
    expect(rows.slice(0, 4)).toEqual([
      ["A1 (1)", ""], ["Tank", `CHOOSE(${pick},3,1,3)`],
      [`CHOOSE(${pick},"","B2 (1)","")`, ""], [`CHOOSE(${pick},"","Core","")`, `CHOOSE(${pick},"",2,"")`],
    ]);
  });
});

describe("#1438 the file opens simple: folded columns, no made-by line, a figure's rows alone on the screen", () => {
  const plan: Block = { kind: "table", id: "plan", query: { source: "papers" }, columns: [{ field: "mo" }, { field: "qty", label: "Qty", folded: true }, { field: "left", label: "Left", folded: true }] };
  const wide: Block = { kind: "table", id: "wide", query: { source: "papers" }, columns: [{ field: "mo" }, { field: "stage" }] };
  const rows: Row[] = [{ mo: "M1", qty: 3, left: 1, stage: "Cutting" }];
  const file = async (blocks: Block[], filters = "Full day · All lines") => load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "15 Dec", filters, base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: "Someone",
    pages: [{ id: "x", title: "Plan", sections: [{ views: blocks.flatMap((b, i) => blockViews(b, () => rows, ctx, `v${i}`, false)), failed: [] }] }] }));

  it("folds the columns the definition names, the + over the column before them, and none another table shows", async () => {
    const ws = (await file([plan])).getWorksheet("Plan")!;
    expect([1, 2, 3].map((i) => [!!ws.getColumn(i).hidden, ws.getColumn(i).outlineLevel ?? 0])).toEqual([[false, 0], [true, 1], [true, 1]]);
    expect(ws.properties.outlineProperties).toMatchObject({ summaryRight: false });
    const both = (await file([plan, wide])).getWorksheet("Plan")!;
    expect([2, 3].map((i) => !!both.getColumn(i).hidden)).toEqual([false, true]);
  });

  it("says nowhere on the sheet when it was made or by whom, and names a filter that narrows it in its title", async () => {
    const words = (wb: ExcelJS.Workbook) => { const t: string[] = []; wb.getWorksheet("Plan")!.eachRow((r) => r.eachCell((c) => { if (typeof c.value === "string") t.push(c.value); })); return t; };
    const whole = words(await file([plan]));
    expect(whole[0]).toBe("Production — 15 Dec");
    expect(whole.join(" ")).not.toMatch(/made |Someone|All lines|Full day/);
    expect(words(await file([plan], "Night shift · Transformers"))[0]).toBe("Production — 15 Dec · Night shift · Transformers");
  });

  it("hides a sheet's tab, leads nothing into it and searches the others; the file opens on one that shows (#1440)", async () => {
    const list: Block = { kind: "table", id: "rows", query: { source: "papers" }, columns: [{ field: "stage" }, { field: "qty", link: { screen: "report", page: "records", hash: "rows" }, xl: { size: 16, bold: true } }] };
    const v = (b: Block) => [{ views: blockViews(b, () => [{ stage: "Cutting", qty: 7 }], ctx, "x", false), failed: [] }];
    const make = async (hidden: boolean, only = false, index = true) => load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null, nav: index ? { index: "Index" } : {},
      pages: [{ id: "records", title: "Sources", sheet: { order: 1, ...(hidden ? { hidden } : {}) }, sections: v(list) }, ...(only ? [] : [{ id: "day", title: "Daily", sections: v(list) }, { id: "find", title: "Search", sections: v({ kind: "search" }) }])] }));
    const all = (wb: ExcelJS.Workbook) => wb.worksheets.filter((w) => w.state === "visible").flatMap((w) => { const t: string[] = []; w.eachRow((r) => r.eachCell((c) => { t.push(JSON.stringify(c.value)); })); return t; }).join(" ");
    const open = await make(false), wb = await make(true);
    expect(all(open)).toContain("#'Sources'!");
    expect(wb.worksheets.filter((w) => w.state === "visible").map((w) => w.name)).toEqual(["Index", "Daily", "Search"]);
    expect(wb.getWorksheet("Sources")!.state).toBe("hidden");
    expect(all(wb)).not.toContain("Sources");
    // the figure stays, in its own look
    const seven = (b: ExcelJS.Workbook) => { let f: Partial<ExcelJS.Font> | null = null; b.getWorksheet("Daily")!.getColumn(2).eachCell((c) => { if (c.value === 7 || (c.value as { result?: unknown })?.result === 7) f = c.font; }); return f; };
    expect(seven(wb)).toMatchObject({ size: 16, bold: true, name: (seven(open) as unknown as ExcelJS.Font).name });
    // with no index the first sheet of the file is one that shows
    expect((await make(true, false, false)).worksheets.map((w) => `${w.name} ${w.state}`).slice(0, 3)).toEqual(["Daily visible", "Search visible", "Sources hidden"]);
    // a file of hidden sheets alone (a variant) shows them
    expect((await make(true, true)).getWorksheet("Sources")!.state).toBe("visible");
  });

  it("keeps the figures' own rows, and the presses into them, when the page they are read from is hidden (#1440)", async () => {
    const day: Block = { kind: "table", id: "dept", query: { source: "papers" }, columns: [{ field: "component" }, { field: "made", link: { screen: "report", page: "records", hash: "units-mos", fig: "{fig}" } }] };
    const units: Block = { kind: "table", id: "units-mos", query: { source: "papers" }, columns: [{ field: "fig" }, { field: "made" }] };
    const v = (...bs: Block[]) => [{ views: bs.flatMap((b) => blockViews(b, () => [{ component: "Core", fig: "Core", made: 9 }], ctx, "x", false)), failed: [] }];
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null, slicers: [{ param: "fig", field: "fig" }],
      pages: [{ id: "daily", title: "Daily", sections: v(day) }, { id: "records", title: "Sources", sheet: { hidden: true }, sections: v(units, { ...units, id: "day-pcs" }) }] }));
    expect(wb.worksheets.map((w) => `${w.name} ${w.state}`)).toEqual(["Daily visible", "Figure rows visible", "Sources hidden"]);
    const links: string[] = []; wb.getWorksheet("Daily")!.eachRow((r) => r.eachCell((c) => { const f = (c.value as { formula?: string })?.formula; if (f?.includes("HYPERLINK")) links.push(f); }));
    expect(links).toHaveLength(1);
    expect(links[0]).toContain("#'Figure rows'!A1");
  });

  it("gives each figure its own block, a screen of empty rows after it, its title the pick's day; its sheet the last that shows", async () => {
    const fig = (c: string) => `${c}  ·  TX  ·  Cutting  ·  Tue 15-12-2026  ·  Day + Night`;
    const day: Block = { kind: "table", id: "dept", query: { source: "papers" }, columns: [{ field: "component" }, { field: "made", link: { screen: "report", page: "records", hash: "units-mos", fig: "{fig}" } }] };
    const units: Block = { kind: "table", id: "units-mos", query: { source: "papers" }, columns: [{ field: "fig" }, { field: "made" }] }, pcs: Block = { ...units, id: "day-pcs" };
    const by = (n: number) => ["Core", "Tank"].map((c, i) => ({ component: c, fig: fig(c), made: n + i }));
    const v = (b: Block[], n: number) => [{ views: b.flatMap((x) => blockViews(x, () => by(n), ctx, "x", false)), failed: [] }];
    const picks = (b: Block[]) => ({ days: ["2026-12-14", "2026-12-15"], shifts: false, own: { day: "2026-12-15", shift: "full" as const }, views: { "|full": v(b, 9), "2026-12-14|full": v(b, 4), "2026-12-15|full": v(b, 9) } }); // the 15th holds the same rows as All days: a block of its own all the same
    const wb = await load(await reportWorkbookOf({ title: "Production", slug: "production", scope: "15 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-16T08:00:00Z"), by: null, slicers: [{ param: "fig", field: "fig" }],
      pages: [{ id: "daily", title: "Daily", sections: v([day], 9), picks: picks([day]) }, { id: "records", title: "Sources", sections: v([units, pcs], 9), picks: picks([units, pcs]) }] }));
    expect(wb.worksheets.filter((w) => w.state === "visible").map((w) => w.name)).toEqual(["Daily", "Sources", "Figure rows"]);
    const ws = wb.getWorksheet("Figure rows")!, titles: { r: number; t: string }[] = [];
    ws.getColumn(1).eachCell((c, r) => { if (typeof c.value === "string" && /^(Core|Tank)  ·/.test(c.value) && c.alignment?.horizontal === "left") titles.push({ r, t: c.value }); });
    expect(titles.map((x) => x.t).slice(0, 3)).toEqual(["Core  ·  TX  ·  Cutting  ·  All days  ·  Day + Night", "Core  ·  TX  ·  Cutting  ·  Mon 14-12  ·  Day + Night", "Core  ·  TX  ·  Cutting  ·  Tue 15-12  ·  Day + Night"]);
    // each link leads to a whole block: it begins at a title, and at least 40 rows are empty after it
    const links = new Set<string>();
    wb.getWorksheet("Daily")!.eachRow((r) => r.eachCell((c) => { for (const m of ((c.value as { formula?: string })?.formula ?? "").matchAll(/#'Figure rows'!(A\d+:[A-Z]+\d+)/g)) links.add(m[1]); }));
    expect(links.size).toBe(6);
    for (const at of links) {
      const [, from, to] = /^A(\d+):[A-Z]+(\d+)$/.exec(at)!.map(Number);
      expect(titles.map((x) => x.r)).toContain(from);
      expect(titles.every((x) => x.r <= from || x.r > to + 40)).toBe(true);
      expect(ws.getRow(to).hasValues).toBe(true);
    }
  });
});

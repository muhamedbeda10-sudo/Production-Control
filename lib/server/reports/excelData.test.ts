import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { blockViews } from "@/lib/domain/reports/run";
import type { Block, Query } from "@/lib/domain/reports/spec";
import type { Row } from "@/lib/domain/reports/template";

// #890 (Beda 16-12: every Excel the app gives is formulas): the report file keeps its inputs once on a Data sheet and
// every figure of its pages (tiles, cards, meters, grouped tables, pivots and Achieved, charts, trees) is a formula over
// them; recalculated, each gives the app's own figure.

vi.mock("server-only", () => ({}));
const { reportWorkbookOf } = await import("./excel");

const ctx = { day: "2026-12-14", from: "2026-12-14", to: "2026-12-14", shift: "full", shiftLabel: "", month: "", trackerMonth: "", today: "2026-12-15", line: "", slug: "production", page: "main", addr: "" };
const ROWS: Record<string, Row[]> = {
  lines: [
    { line: "TR", lineName: "Transformers", planned: 40, done: 12, remaining: 28, madeOnDay: 18, target: 30, outputVsTarget: 0.6, diff: -12, achievement: 0.4 },
    { line: "LV", lineName: "LV panels", planned: 20, done: 5, remaining: 15, madeOnDay: 12, target: 10, outputVsTarget: 1.2, diff: 2, achievement: 0.3 },
    { line: "MB", lineName: "Meter boxes", planned: 300, done: 0, remaining: 300, madeOnDay: null, target: null, outputVsTarget: null, diff: null, achievement: null },
  ],
  machineLog: [
    { machine: "Laser 1", stage: "Cutting", line: "TR", total: 120, day: 70, night: 50 },
    { machine: "Laser 1", stage: "Cutting", line: "TR", total: 30, day: 30, night: null },
    { machine: "Press", stage: "Bending", line: "LV", total: 44, day: null, night: 44 },
  ],
  orders: [
    { line: "TR", mo: "M1", status: "Delayed", cause: "Parts", planned: 4, done: 1 },
    { line: "TR", mo: "M2", status: "In Progress", cause: "", planned: 6, done: 2 },
    { line: "LV", mo: "M3", status: "Delayed", cause: "Parts", planned: 2, done: 0 },
    { line: "MB", mo: "45409", status: "Delayed", cause: "Paint", planned: 9, done: null },
  ],
  departments: [
    { line: "TR", dept: "Welding", label: "Core Frame", units: 35, counted: 35, shown: 35, target: 30, achieved: (30 + 10) / 60 },
    { line: "TR", dept: "Welding", label: "Tank", units: 10, counted: 10, shown: "10 units + 4 pcs", target: 30, achieved: (30 + 10) / 60 },
    { line: "TR", dept: "Welding", label: "Fins", units: null, counted: null, shown: null, target: 30, achieved: (30 + 10) / 60 },
    { line: "TR", dept: "Painting", label: "Core Frame", units: 0, counted: 0, shown: 0, target: 30, achieved: 0 },
  ],
  mtr: [{ mtrNo: "T1", qty: 5 }, { mtrNo: "T1", qty: 3 }, { mtrNo: "T2", qty: 1 }],
};

const blocks: Block[] = [
  { kind: "tiles", items: [
    { label: "TR made", query: { source: "lines", where: [{ field: "line", op: "eq", value: "TR" }] }, value: "madeOnDay" },
    { label: "Pieces", query: { source: "machineLog", measures: [{ id: "pcs", agg: "sum", field: "total" }] }, value: "pcs" },
    { label: "Machines", query: { source: "machineLog", measures: [{ id: "m", agg: "distinct", field: "machine" }] }, value: "m" },
    { label: "Delayed", query: { source: "orders", where: [{ field: "status", op: "eq", value: "Delayed" }], measures: [{ id: "mos", agg: "count" }] }, value: "mos" },
    { label: "MTRs", query: { source: "mtr", measures: [{ id: "n", agg: "distinct", field: "mtrNo" }] }, value: "n" },
    { label: "Most", query: { source: "machineLog", where: [{ field: "line", op: "in", value: ["TR", "LV"] }], measures: [{ id: "x", agg: "max", field: "total" }] }, value: "x" },
  ] },
  { kind: "cards", query: { source: "lines" }, title: "{lineName}", stats: [{ label: "Planned", value: "planned" }, { label: "Vs target", value: "diff" }], meters: [{ label: "Done", value: "achievement" }] },
  { kind: "table", query: { source: "orders", groupBy: ["line"], measures: [{ id: "planned", agg: "sum", field: "planned" }, { id: "done", agg: "sum", field: "done" }, { id: "share", agg: "ratio", of: "done", to: "planned" }, { id: "mos", agg: "count" }] },
    columns: [{ field: "line" }, { field: "planned" }, { field: "done" }, { field: "share" }, { field: "mos" }], total: ["planned", "done", "mos"] },
  { kind: "table", query: { source: "departments", where: [{ field: "line", op: "eq", value: "TR" }] }, columns: [{ field: "dept" }, { field: "target" }, { field: "achieved" }],
    pivot: { rows: ["dept"], cols: "label", value: "shown", formatField: "shownFormat", after: ["target", "achieved"] } },
  { kind: "chart", form: "bar", query: { source: "orders", where: [{ field: "status", op: "eq", value: "Delayed" }], groupBy: ["cause"], measures: [{ id: "mos", agg: "count" }] }, x: "cause", y: ["mos"] },
  { kind: "tree", query: { source: "orders" }, levels: [{ by: "line", stats: [{ label: "Planned", value: "planned" }] }, { by: "mo", stats: [{ label: "Planned", value: "planned" }] }] },
];

async function book() {
  const data = new Map<Query, Row[]>();
  const rowsOf = (q: Query) => { const r = ROWS[q.source] ?? []; data.set(q, r); return r; };
  const views = blocks.flatMap((b, i) => blockViews(b, rowsOf, ctx, `b${i}`, true));
  return reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
    pages: [{ id: "main", title: "Summary", sections: [{ views, failed: [], data }] }] });
}

/** Every formula cell of the file: its sheet, address, formula and the app's figure kept as its result. */
async function formulasOf(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  const out: { s: string; a: string; f: string; v: unknown }[] = [];
  wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => {
    const v = c.value as { formula?: string; result?: unknown } | null;
    if (v && typeof v === "object" && "formula" in v && v.formula) out.push({ s: ws.name, a: c.address, f: v.formula, v: v.result });
  })));
  return { wb, out };
}

describe("#890 the report file's figures as formulas over its Data sheet", () => {
  it("writes the inputs once on a Data sheet and every figure as a formula over it", async () => {
    const { wb, out } = await formulasOf(await book());
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Data"]);
    const page = out.filter((x) => x.s === "Summary");
    // tiles: a row's field is its cell, a measure its aggregate
    expect(page.some((x) => /^'Data'!\$[A-Z]+\$\d+$/.test(x.f) && x.v === 18)).toBe(true);
    expect(page.some((x) => x.f.startsWith("IF(COUNT('Data'!") && x.v === 194)).toBe(true);
    expect(page.some((x) => x.f.includes("COUNTIF(") && x.v === 2)).toBe(true);
    expect(page.some((x) => x.f.includes("_xlfn.AGGREGATE(14") && x.v === 120)).toBe(true);
    // Achieved: a capped formula on the Data sheet, the pivot's cell a reference to it
    expect(out.some((x) => x.s === "Data" && x.f.includes("SUMPRODUCT(") && x.f.startsWith("IF(N("))).toBe(true);
    // the derived source column (Vs target) is a formula on the Data sheet
    expect(out.some((x) => x.s === "Data" && x.f.startsWith("IF(OR(") && x.v === -12)).toBe(true);
  });

  it("gives the app's figures when Excel (LibreOffice here) recalculates the file", async (t) => {
    if (!existsSync("/usr/bin/soffice")) return t.skip();
    const dir = mkdtempSync(join(tmpdir(), "rep890-"));
    writeFileSync(join(dir, "r.xlsx"), await book());
    // a profile of its own that recalculates every formula when it opens the file (as Excel does with fullCalcOnLoad)
    const user = join(dir, "lo", "user");
    mkdirSync(user, { recursive: true });
    writeFileSync(join(user, "registrymodifications.xcu"), `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>`);
    execFileSync("soffice", [`-env:UserInstallation=file://${join(dir, "lo")}`, "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", join(dir, "out"), join(dir, "r.xlsx")], { stdio: "ignore", timeout: 120_000 });
    const before = (await formulasOf(readFileSync(join(dir, "r.xlsx")))).out;
    const after = new ExcelJS.Workbook();
    await after.xlsx.load(readFileSync(join(dir, "out", "r.xlsx")) as unknown as ExcelJS.Buffer);
    // ExcelJS reads a result of 0 or "" as none: both stand for the empty / zero figure here
    const value = (s: string, a: string) => { const v = after.getWorksheet(s)!.getCell(a).value; return v && typeof v === "object" && "formula" in v ? (v as { result?: unknown }).result : v; };
    const norm = (v: unknown) => (v === null || v === undefined || v === "" || v === 0 ? "" : typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v);
    const off = before.filter((x) => !x.f.startsWith("HYPERLINK") && norm(value(x.s, x.a)) !== norm(x.v)).map((x) => `${x.s}!${x.a} ${x.f} = ${String(value(x.s, x.a))} ≠ ${String(x.v)}`);
    expect(off).toEqual([]);
    expect(before.length).toBeGreaterThan(30);
  }, 180_000);
});

describe("#900 the file's Search sheet (the old report file's): formulas only", () => {
  it("lists, page by page, the rows that hold the word typed, each a link to its row", async (t) => {
    if (!existsSync("/usr/bin/soffice")) return t.skip();
    const data = new Map<Query, Row[]>();
    const rowsOf = (q: Query) => { const r = ROWS[q.source] ?? []; data.set(q, r); return r; };
    const table: Block = { kind: "table", query: { source: "orders" }, columns: [{ field: "mo" }, { field: "status" }, { field: "planned" }] };
    const bytes = await reportWorkbookOf({ title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null,
      look: { excel: { bands: true, font: "Poppins" } },
      pages: [
        { id: "search", title: "Search", sections: [{ views: blockViews({ kind: "search" }, rowsOf, ctx, "s", true), failed: [], data: new Map() }] },
        { id: "orders", title: "Orders", sections: [{ title: "Orders", views: blockViews(table, rowsOf, ctx, "o", true), failed: [], data }] },
      ] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => [w.name, w.state])).toEqual([["Search", "visible"], ["Orders", "visible"], ["Search rows", "hidden"], ["Data", "visible"]]);
    // the section's heading a dark band (the look's bands)
    const band = wb.getWorksheet("Orders")!.getColumn(1).values.findIndex((v) => v === "ORDERS");
    expect(band).toBeGreaterThan(0);
    // type the word, then let LibreOffice work the formulas out as Excel would
    const input = wb.getWorksheet("Search")!.getCell("B4");
    input.value = "M1";
    const dir = mkdtempSync(join(tmpdir(), "rep900-"));
    writeFileSync(join(dir, "r.xlsx"), Buffer.from(await wb.xlsx.writeBuffer()));
    const user = join(dir, "lo", "user");
    mkdirSync(user, { recursive: true });
    writeFileSync(join(user, "registrymodifications.xcu"), `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>`);
    execFileSync("soffice", [`-env:UserInstallation=file://${join(dir, "lo")}`, "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", join(dir, "out"), join(dir, "r.xlsx")], { stdio: "ignore", timeout: 120_000 });
    const after = new ExcelJS.Workbook();
    await after.xlsx.load(readFileSync(join(dir, "out", "r.xlsx")) as unknown as ExcelJS.Buffer);
    const ws = after.getWorksheet("Search")!;
    // ExcelJS reads a formula's "" result as none
    const val = (a: string) => { const v = ws.getCell(a).value; return v && typeof v === "object" && "formula" in v ? (v as { result?: unknown }).result ?? "" : v; };
    const orders = after.getWorksheet("Orders")!;
    const m1 = orders.getColumn(1).values.findIndex((v) => v === "M1");
    expect(val("A8")).toBe("1 rows");
    expect(String(val("A9"))).toMatch(new RegExp(`^row ${m1}\\s+M1`));
    expect(val("A10")).toBe("");
  }, 180_000);
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import ExcelJS from "exceljs";

// The assistant's Excel files, made in place of the screens' Export buttons:
// which sheet it builds from which loader, who may have it, the file it
// keeps for the person and the links it hands back.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      aiFile: { count: fn(), aggregate: fn(), create: fn(), deleteMany: fn(), findFirst: fn(), findUnique: fn() },
      aiInboxItem: { findFirst: fn() },
      handoverEntry: { findMany: fn() },
      masterOrder: { findMany: fn(), findUnique: fn() },
    },
    perms: new Set<string>(),
    production: fn(), dashboard: fn(), decisions: fn(), recent: fn(), master: fn(), lv: fn(), weekly: fn(), trace: fn(), lvTrace: fn(), soi: fn(), rows: fn(), roster: fn(), stops: fn(), consData: fn(), closeoutLog: fn(), closeoutDays: fn(), sheet: fn(),
    lines: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/line", () => ({
  withLine: (line: string, f: () => unknown) => { h.lines.push(line); return f(); },
  ledgerItemWhere: (line: string) => (line === "LV" ? { item: "LV" } : { item: { not: "LV" } }),
}));
vi.mock("@/lib/server/handover", () => ({ getRecentHandover: h.recent }));
vi.mock("@/lib/server/masterTracker", () => ({ getMasterTracker: h.master, getTrackerSheet: h.sheet }));
vi.mock("@/lib/server/lvTracker", () => ({ getLvTracker: h.lv, getLvTrackerWithCloseout: h.lv }));
vi.mock("@/lib/server/weeklyPlanTracker", () => ({ getWeeklyPlanTracker: h.weekly }));
vi.mock("@/lib/server/trace", () => ({ getTrace: h.trace }));
vi.mock("@/lib/server/lvTrace", () => ({ getLvTrace: h.lvTrace }));
vi.mock("@/lib/server/soi", () => ({ getSoiLookup: h.soi }));
vi.mock("@/lib/server/shifts", () => ({ getShiftRoster: h.roster }));
vi.mock("@/lib/server/downtime", () => ({ getDowntimeDay: h.stops }));
vi.mock("@/lib/server/material", () => ({ getMaterialData: vi.fn() }));
vi.mock("@/lib/server/closeout", () => ({ getCloseoutData: h.closeoutLog, getCloseoutDashboard: h.closeoutDays }));
vi.mock("@/lib/server/physicalStock", () => ({ getPhysicalStock: vi.fn() }));
vi.mock("@/lib/server/powderScrap", () => ({ getPowderReport: vi.fn() }));
vi.mock("@/lib/server/consumables", () => ({ getConsumablesData: h.consData, getConsumablesDashboard: vi.fn(), getConsumablesDecisions: h.decisions }));
vi.mock("@/lib/server/consumableLimits", () => ({ getCatalogue: vi.fn(), getCurrentStandings: vi.fn() }));
vi.mock("@/lib/server/consumableMonthly", () => ({ getMonthlyReport: vi.fn() }));
vi.mock("@/lib/server/ai/reader", () => ({ runAiRows: h.rows }));
vi.mock("@/lib/server/dashboards", () => ({ loadProductionAll: h.production }));
vi.mock("@/lib/server/productionDashboard", () => ({ loadProductionDashboard: h.dashboard }));

import type { User } from "@prisma/client";
import { ITEMS } from "@/lib/domain/constants";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { MAX_SHEET_ROWS, makeSheetTool } from "@/lib/server/ai/tools/sheets";
import { printableSheets, storeMadeWorkbook } from "@/lib/server/ai/files";
import { workbookBytes } from "@/lib/excel/workbook";

/** A made workbook's bytes, as the assistant keeps them. */
async function madeBytes(...a: Parameters<typeof workbookBytes>) {
  const r = await workbookBytes(...a);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-10-26T08:00:00Z"), todayISO: "2026-10-26", conversationId: 3, automationId: null, ...o });

const tracker = (mo: string, months: string[]): MasterTrackerRow => ({
  mo, bom: `BOM-${mo}`, soi: null, customer: null, urgent: false, kva: "1000", rating: null, fins: null, crcSize: null, colorRal: null, sfm: null,
  required: 10, welded: 0, complete: 0, remaining: 10, achievement: 0, status: "open", hold: { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null },
  priority: false, months, pendingQty: null,
  items: Object.fromEntries(ITEMS.map((it) => [it, { cut: 1, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, excluded: false, eligible: true }])) as MasterTrackerRow["items"],
});

/** The workbook the last call kept, as its first sheet's rows. */
function keptSheet() {
  const data = h.prisma.aiFile.create.mock.calls.at(-1)![0].data;
  const wb = XLSX.read(data.data, { type: "array" });
  return { data, sheet: wb.SheetNames[0], rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]) };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  h.lines.length = 0;
  h.prisma.aiFile.count.mockResolvedValue(0);
  h.prisma.aiFile.aggregate.mockResolvedValue({ _sum: { size: 0 } });
  h.prisma.aiFile.deleteMany.mockResolvedValue({ count: 0 });
  h.prisma.aiFile.create.mockResolvedValue({ id: 42 });
  h.prisma.aiFile.findFirst.mockResolvedValue(null);
  h.prisma.aiFile.findUnique.mockResolvedValue(null);
  h.prisma.aiInboxItem.findFirst.mockResolvedValue(null);
  h.master.mockResolvedValue([tracker("A", ["October 2026"]), tracker("B", ["September 2026"])]);
  // the tracker read with its Close-out column: the same rows here
  h.sheet.mockImplementation(() => h.master());
  h.recent.mockResolvedValue([]);
});

/** A model workbook as a person attaches one: a title, a blank row, a styled header, two rows. */
async function modelFile(o: Record<string, unknown> = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Plan", { views: [{ state: "frozen", ySplit: 5, xSplit: 1, rightToLeft: true }] });
  ws.getCell("A1").value = "ATC monthly plan";
  ws.getCell("A1").font = { bold: true, size: 16, color: { argb: "FF203864" } };
  ws.getCell("A3").value = "October 2026";
  ws.getCell("A3").font = { italic: true };
  ws.getRow(5).values = ["SOI", "Qty"];
  ws.getRow(5).height = 40;
  for (const c of [1, 2]) {
    const cell = ws.getRow(5).getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF203864" } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
  }
  ws.getRow(6).values = ["S-1", 1200];
  ws.getRow(7).values = ["S-2", 30];
  for (const r of [6, 7]) for (const c of [1, 2]) ws.getRow(r).getCell(c).border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
  ws.getCell("B6").numFmt = "#,##0.00";
  ws.getColumn(1).width = 22;
  ws.getColumn(2).width = 11;
  const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
  return { id: 12, userId: 7, conversationId: 3, automationId: null, jobId: null, name: "model.xlsx", kind: "excel", type: "x", size: data.length, tokens: null, sha256: "s", data, createdAt: new Date(), ...o };
}

/** The workbook the last call kept, opened with its styles. */
async function keptStyled() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data.buffer);
  return wb.worksheets[0];
}

describe("a big attached sheet", () => {
  it("is a table of a query sheet — the whole file goes with the SELECT, never through the model", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["SOI", "Qty"], ...Array.from({ length: 3000 }, (_, i) => [`S-${i + 1}`, i])]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "MOs");
    h.prisma.aiFile.findUnique.mockResolvedValue({ id: 102, userId: 7, conversationId: 3, name: "mos.xlsx", kind: "excel", data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })) });
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [{ SOI: "S-1", Qty: "0", BOM: "B-1" }] });
    const sql = `SELECT f."SOI", f."Qty", m."bom" AS "BOM" FROM "file_102" f LEFT JOIN "MasterOrder" m ON m."soi" = f."SOI" ORDER BY f."sheet_row"`;
    const r = await makeSheetTool.run({ sheet: "query", sql, files: [{ file: 102 }] }, ctxOf());
    expect(JSON.parse(r.text).scope).toBe("1 rows of a query over file #102 (3,000 rows)");
    const [, , tables] = h.rows.mock.calls[0];
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({ name: "file_102", columns: ["SOI", "Qty"] });
    expect(tables[0].rows).toHaveLength(3000);
    expect(tables[0].sheetRows.slice(0, 2)).toEqual([2, 3]);
    // someone else's file, another chat's, or too many: refused before the query runs
    h.rows.mockClear();
    h.prisma.aiFile.findUnique.mockResolvedValue({ id: 102, userId: 8, conversationId: 3, name: "mos.xlsx", kind: "excel", data: new Uint8Array() });
    expect(await makeSheetTool.run({ sheet: "query", sql, files: [{ file: 102 }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("No file #102") });
    expect(await makeSheetTool.run({ sheet: "query", sql, files: [{ file: 1 }, { file: 1 }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("once") });
    expect(h.rows).not.toHaveBeenCalled();
    expect(checkToolInput(makeSheetTool, { sheet: "plan_tracker", files: [{ file: 1 }] })).toEqual({ ok: false, error: expect.stringContaining("does not take files") });
  });
});

describe("a file made like a model", () => {
  it("takes the model's title, header colours, widths, frames, number format and panes — with this call's rows", async () => {
    h.prisma.aiFile.findUnique.mockResolvedValue(await modelFile());
    const r = await makeSheetTool.run({ sheet: "table", headers: ["SOI", "Qty", "BOM"], rows: [["S-9", "2500", "B-9"], ["S-10", "7", "B-10"]], like: { file: 12 }, style: { title: "November plan" } }, ctxOf());
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.text).like).toContain('the look of "model.xlsx" — its headings, in order: SOI, Qty');
    const ws = await keptStyled();
    expect(ws.getCell("A1").value).toBe("November plan");
    expect(ws.getCell("A1").font).toMatchObject({ bold: true, size: 16, color: { argb: "FF203864" } });
    // the model's second line stays as written; the header is where the model has it
    expect(ws.getCell("A3").value).toBe("October 2026");
    expect(ws.getRow(5).values).toEqual([undefined, "SOI", "Qty", "BOM"]);
    expect(ws.getCell("B5").fill).toMatchObject({ pattern: "solid", fgColor: { argb: "FF203864" } });
    expect(ws.getCell("B5").font).toMatchObject({ bold: true, color: { argb: "FFFFFFFF" } });
    // a column the model has not takes its last column's look
    expect(ws.getCell("C5").fill).toMatchObject({ fgColor: { argb: "FF203864" } });
    expect(ws.getRow(5).height).toBe(40);
    expect(ws.getColumn(1).width).toBe(22);
    expect(ws.getCell("A6").value).toBe("S-9");
    expect(ws.getCell("B6").value).toBe(2500);
    expect(ws.getCell("B6").numFmt).toBe("#,##0.00");
    expect(ws.getCell("A7").border?.bottom?.style).toBe("thin");
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 5, xSplit: 1, rightToLeft: true });
    // the model has no filter and no banding: neither has the file
    expect(ws.autoFilter).toBeUndefined();
    // its PDF reads the table from the model's header row, the title lines over it
    h.prisma.aiFile.findUnique.mockResolvedValue({ name: "f.xlsx", kind: "excel", userId: 7, createdAt: new Date(), data: h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data });
    expect(await printableSheets(7, 42, 100)).toMatchObject({ title: ["November plan", "October 2026"], sheets: [{ header: ["SOI", "Qty", "BOM"], rows: [["S-9", "2,500.00", "B-9"], ["S-10", "7.00", "B-10"]] }] });
  });

  it("refuses a model that carries no look, and one that is not the person's", async () => {
    h.prisma.aiFile.findUnique.mockResolvedValue(await modelFile({ name: "model.csv", kind: "csv" }));
    expect(await makeSheetTool.run({ sheet: "table", headers: ["A"], rows: [["1"]], like: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("carries no look") });
    h.prisma.aiFile.findUnique.mockResolvedValue(await modelFile({ userId: 9 }));
    expect(await makeSheetTool.run({ sheet: "table", headers: ["A"], rows: [["1"]], like: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("No file #12") });
    expect(await makeSheetTool.run({ sheet: "table", headers: ["A"], rows: [["1"]], like: {} }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("like needs the model") });
    // a look is the app's to set, never the model's
    expect(checkToolInput(makeSheetTool, { sheet: "table", headers: ["A"], rows: [["1"]], style: { look: { columns: [] } } })).toMatchObject({ ok: false });
  });
});

describe("a table block's file", () => {
  const block = {
    sheet: "table" as const, tab: "Open plan",
    headers: ["BOM", "Required", "FAB", "WELD", "FAB", "WELD"],
    groups: [{ span: 2 }, { span: 2, label: "Core Frame", short: "CF", color: "CF" }, { span: 2, label: "Tank", short: "TN", color: "Tank" }],
    rows: [["A1", "87", "8", "6", "", "11"], ["B2", "210", "15", "", "15", "2"], ["Total", "297", "23", "6", "15", "13"]],
    tones: [{ row: 1, column: 6, tone: "bad" as const }, { row: 2, tone: "warn" as const }],
  };

  it("is written as the answer draws it — the bands over the heads in their colours, centred, the tones — and its PDF reads them back", async () => {
    const r = await makeSheetTool.run({ ...block, style: { title: "Open plan" } }, ctxOf());
    expect(r.ok).toBe(true);
    // the sheet's columns are named by their band, for columns, totals and style
    expect(JSON.parse(r.text).columns).toEqual(["BOM", "Required", "CF · FAB", "CF · WELD", "TN · FAB", "TN · WELD"]);
    const ws = await keptStyled();
    // the title, the scope under it, a blank row, the bands, the heads
    expect(ws.getCell("A1").value).toBe("Open plan");
    expect(ws.getRow(5).values).toEqual([undefined, "BOM", "Required", "FAB", "WELD", "FAB", "WELD"]);
    expect(ws.getCell("C4").text).toBe("CF Core Frame");
    expect(ws.getCell("D4").master.address).toBe("C4");
    expect(ws.getCell("E4").border?.top).toMatchObject({ style: "thick", color: { argb: "FF2A78D6" } });
    expect(ws.getCell("A6").alignment?.horizontal).toBe("center");
    expect(ws.getCell("F6").fill).toMatchObject({ fgColor: { argb: "FFFBD9D3" } });
    expect(ws.getCell("A7").fill).toMatchObject({ fgColor: { argb: "FFFFF2CC" } });
    expect(ws.getCell("A8").font).toMatchObject({ bold: true });
    h.prisma.aiFile.findUnique.mockResolvedValue({ name: "f.xlsx", kind: "excel", userId: 7, createdAt: new Date(), data: h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data });
    const printed = await printableSheets(7, 42, 100);
    expect(printed).toMatchObject({
      title: ["Open plan", "3 rows, as the answer writes them"],
      sheets: [{
        header: ["BOM", "Required", "FAB", "WELD", "FAB", "WELD"],
        rows: [["A1", "87", "8", "6", "", "11"], ["B2", "210", "15", "", "15", "2"], ["Total", "297", "23", "6", "15", "13"]],
        total: 3,
        bands: [{ from: 2, span: 2, label: "Core Frame", short: "CF", color: "#1baf7a" }, { from: 4, span: 2, label: "Tank", short: "TN", color: "#2a78d6" }],
      }],
    });
    expect(printed!.sheets[0].tones).toEqual([{ row: 0, column: 5, tone: "bad" }, ...[0, 1, 2, 3, 4, 5].map((column) => ({ row: 1, column, tone: "warn" }))]);
  });

  it("keeps a band over the columns a layout keeps, and a total row of its own", async () => {
    const r = await makeSheetTool.run({ sheet: "table", headers: block.headers, groups: block.groups, rows: block.rows.slice(0, 2), columns: ["BOM", "CF · WELD", "TN · FAB", "TN · WELD"], totals: ["TN · WELD"] }, ctxOf());
    expect(r.ok).toBe(true);
    const ws = await keptStyled();
    expect(ws.getRow(2).values).toEqual([undefined, "BOM", "WELD", "FAB", "WELD"]);
    expect([ws.getCell("B1").text, ws.getCell("B1").isMerged, ws.getCell("C1").text, ws.getCell("D1").master.address]).toEqual(["CF Core Frame", false, "TN Tank", "C1"]);
    expect([ws.getCell("A5").value, ws.getCell("D5").value]).toEqual(["Total", 13]);
  });

  it("refuses groups that do not cover the heads, a tone outside the table, and tones on rows a layout moves", () => {
    const refused = (i: Record<string, unknown>) => checkToolInput(makeSheetTool, { ...block, ...i });
    expect(refused({ groups: [{ span: 2 }, { span: 2, label: "Core Frame" }] })).toEqual({ ok: false, error: expect.stringContaining("cover 4 column heads for 6") });
    expect(refused({ tones: [{ row: 9, tone: "bad" }] })).toEqual({ ok: false, error: expect.stringContaining("row 9") });
    expect(refused({ splitBy: "BOM" })).toEqual({ ok: false, error: expect.stringContaining("not with splitBy or nonBlank") });
    expect(refused({ tones: [{ row: 1, tone: "purple" }] })).toMatchObject({ ok: false });
    expect(checkToolInput(makeSheetTool, { sheet: "query", sql: "SELECT 1", groups: block.groups })).toEqual({ ok: false, error: expect.stringContaining("does not take groups") });
    expect(refused({})).toMatchObject({ ok: true });
  });
});

describe("make_excel", () => {
  it("builds the Plan Tracker's own sheet under its filters, keeps it on the person's chat, and hands back the links", async () => {
    const r = await makeSheetTool.run({ sheet: "plan_tracker", filters: { month: "October 2026" } }, ctxOf());
    expect(r.ok).toBe(true);
    const j = JSON.parse(r.text);
    expect(j).toMatchObject({ file: "plan-tracker.xlsx", rows: 1, download: "/api/ai/files/42", pdf: "/api/ai/files/42/pdf" });
    expect(j.note).toContain("[Download plan-tracker.xlsx](/api/ai/files/42)");
    expect(r.links).toEqual([{ label: "Download plan-tracker.xlsx", href: "/api/ai/files/42" }, { label: "PDF", href: "/api/ai/files/42/pdf" }]);
    expect(h.lines).toEqual(["TR"]);
    const kept = keptSheet();
    expect(kept.data).toMatchObject({ userId: 7, conversationId: 3, name: "plan-tracker.xlsx", kind: "excel", tokens: null });
    expect(kept.sheet).toBe("Plan Tracker");
    expect(kept.rows.map((x) => x.MO)).toEqual(["A"]);
    expect(kept.rows[0]).toHaveProperty("TN Fab", 1);
  });

  it("names the departments it was narrowed to, in pipeline order", async () => {
    const r = await makeSheetTool.run({ sheet: "plan_tracker", filters: { deptStage: "Painting,Cut" } }, ctxOf());
    expect(JSON.parse(r.text).file).toBe("plan-tracker-cut-painting.xlsx");
    expect(Object.keys(keptSheet().rows[0])).toEqual(expect.arrayContaining(["TN Fab", "TN Paint"]));
    expect(Object.keys(keptSheet().rows[0])).not.toContain("TN Weld");
  });

  it("refuses a screen closed to the person, and the admin's sheets to anyone else", async () => {
    expect(await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf({ hidden: new Set(["tracker"]) }))).toEqual({ ok: false, text: expect.stringContaining("not opened") });
    expect(await makeSheetTool.run({ sheet: "orders_registry" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("admin") });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("reads the tracker with its Close-out column only for whoever sees that column", async () => {
    await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf());
    expect(h.sheet).toHaveBeenCalled();
    h.sheet.mockClear();
    await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf({ hidden: new Set(["tracker.closeout-col"]) }));
    expect(h.sheet).not.toHaveBeenCalled();
    expect(h.master).toHaveBeenCalled();
  });

  it("makes no file when nothing matches", async () => {
    const r = await makeSheetTool.run({ sheet: "plan_tracker", filters: { q: "nothing like it" } }, ctxOf());
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.text)).toMatchObject({ rows: 0 });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("is made only in a chat the person is in or by their automation, and checks the files an hour before it reads anything", async () => {
    expect(await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf({ conversationId: null }))).toEqual({ ok: false, text: expect.stringContaining("only in a chat") });
    // refused before anything is read
    expect(h.master).not.toHaveBeenCalled();
    // an automation's run: kept for its owner, on no chat — the inbox report carries it
    const auto = await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf({ conversationId: null, automationId: 5 }));
    expect(auto).toMatchObject({ ok: true, fileId: 42 });
    expect(h.prisma.aiFile.create.mock.calls.at(-1)![0].data).not.toHaveProperty("conversationId");
    h.prisma.aiFile.count.mockResolvedValue(30);
    h.master.mockClear();
    expect(await makeSheetTool.run({ sheet: "plan_tracker" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("in an hour") });
    expect(h.master).not.toHaveBeenCalled();
  });

  it("reads the Daily log of the period on the line, with the filters", async () => {
    h.soi.mockResolvedValue({ byMo: {}, byBom: { B1: "S-1" } });
    const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      { id: 1, date: at("2026-10-26"), dept: "Welding", bom: "B1", bomRaw: null, mo: null, item: "TN", qty: 2, source: "worklist", createdBy: "Ali", createdAt: new Date("2026-10-26T08:00:00Z") },
      { id: 2, date: at("2026-10-25"), dept: "Cut", bom: "B2", bomRaw: null, mo: null, item: "TN", qty: 1, source: "worklist", createdBy: "Ali", createdAt: new Date("2026-10-25T08:00:00Z") },
    ]);
    const r = await makeSheetTool.run({ sheet: "daily_log", line: "LV", dept: "Welding" }, ctxOf());
    expect(h.prisma.handoverEntry.findMany.mock.calls[0][0].where).toEqual({ item: "LV", date: { gte: at("2026-10-24"), lte: at("2026-10-26") } });
    // only the period is read — no history behind it, no checks on the rows
    expect(h.recent).not.toHaveBeenCalled();
    expect(JSON.parse(r.text)).toMatchObject({ file: "daily-log-lv-2026-10-24_to_2026-10-26.xlsx", rows: 1 });
    expect(keptSheet().rows[0]).toMatchObject({ BOM: "B1", SOI: "S-1", QTY: 2 });
    expect(keptSheet().rows[0]).not.toHaveProperty("Check ⚠");
  });

  it("traces an order on its own line, whatever line the chat is on", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ line: "LV" });
    h.lvTrace.mockResolvedValue({ exists: true, key: "MO/9", timeline: [{ dateISO: "2026-10-26", mo: "MO/9", stage: "Punch", qty: 4, by: null, source: "worklist", note: null }] });
    const r = await makeSheetTool.run({ sheet: "trace", mo: "MO/9" }, ctxOf({ line: "TR" }));
    expect(JSON.parse(r.text)).toMatchObject({ file: "trace-MO-9.xlsx", rows: 1 });
    expect(h.trace).not.toHaveBeenCalled();
    h.lvTrace.mockResolvedValue({ exists: false, key: "MO/9", timeline: [] });
    expect(await makeSheetTool.run({ sheet: "trace", mo: "MO/9" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("No LV panel order") });
  });

  it("makes the Production dashboard's item card a sheet, both lines over the period, every department", async () => {
    const plan = { required: 30, done: { cut: 25, weld: 20, finish: 15 }, left: 15, share: 0.5 };
    h.production.mockResolvedValue({
      tr: { fromISO: "2026-10-01", toISO: "2026-10-26", byType: { monthLabel: "October 2026", groups: [{ item: "Tank", total: { item: "Tank", type: "All types", made: { cut: 10, weld: 8, finish: 5 }, plan }, types: [{ item: "Tank", type: "630 kVA", made: { cut: 10, weld: 8, finish: 5 }, plan }] }] } },
      lv: { byType: { monthLabel: "October 2026", groups: [{ item: "LV panels", total: { item: "LV panels", type: "All types", made: { Punching: 4, Bending: 0, Welding: 0, Painting: 0 }, plan: null }, types: [{ item: "LV panels", type: "USS", made: { Punching: 4, Bending: 0, Welding: 0, Painting: 0 }, plan: null }] }] } },
    });
    const r = await makeSheetTool.run({ sheet: "output_by_type", from: "2026-10-01" }, ctxOf());
    expect(r.ok).toBe(true);
    expect(h.production).toHaveBeenCalledWith(expect.objectContaining({ fromISO: "2026-10-01", toISO: "2026-10-26", dept: "all" }), "all", expect.any(Date));
    const kept = keptSheet();
    expect(kept.data.name).toBe("output-by-type-2026-10-01_2026-10-26.xlsx");
    expect(kept.rows[0]).toMatchObject({ Line: "Transformers", Item: "Tank", Type: "630 kVA", "Made — Welded": 8, Planned: 30, Left: 15, "Done %": 50 });
    expect(kept.rows[1]).toMatchObject({ Line: "LV Panels", Type: "USS", "Made — Punched": 4 });
    // the shift log's screen closes it, as it closes the dashboard
    const closed = await makeSheetTool.run({ sheet: "output_by_type" }, ctxOf({ hidden: new Set(["shifts"]) }));
    expect(closed.ok).toBe(false);
  });

  it("makes the Production dashboard's department table a sheet, its total row the tiles", async () => {
    const { productionView } = await import("@/lib/domain/productionDashboard");
    h.dashboard.mockImplementation(async (req) => ({
      req, failed: [],
      view: productionView(req, [{
        line: "LV", trackingSinceISO: "2026-10-01", lastRecordISO: "2026-10-24",
        days: [{ line: "LV", dept: "Bending", unit: "Bending", dateISO: "2026-10-24", workedH: 16, earnedH: 20, people: 2, overtimeH: 0, rows: 2, absent: 0, absentH: 0, day: { people: 2, hours: 16, overtimeH: 0, earnedH: 0 }, night: { people: 0, hours: 0, overtimeH: 0, earnedH: 0 }, machineH: 0, downtimeH: 0, stops: {}, notSet: 1 }],
        volume: [{ line: "LV", dateISO: "2026-10-24", stage: "Bending", depts: ["Bending"], component: "LV panels", qty: 6, priced: true }],
      }], null, { todayISO: "2026-10-26", holidays: new Set() }),
    }));
    const r = await makeSheetTool.run({ sheet: "production", line: "LV", from: "2026-10-20" }, ctxOf());
    expect(r.ok).toBe(true);
    expect(h.dashboard).toHaveBeenCalledWith(expect.objectContaining({ scope: "LV", fromISO: "2026-10-20", toISO: "2026-10-26" }), expect.any(Date));
    const kept = keptSheet();
    expect(kept.data.name).toBe("production-2026-10-20_2026-10-26.xlsx");
    expect(kept.rows[0]).toMatchObject({ Line: "LV", Department: "Bending", "Booked h": 16, "Earned std-h": 20, "Efficiency %": 125, Output: 6, Unit: "panels" });
    expect(kept.rows[1]).toMatchObject({ Department: "Total", "Booked h": 16, "Earned std-h": 20 });
    // laid out, the screen's own Total row is never added in again
    const laid = JSON.parse((await makeSheetTool.run({ sheet: "production", line: "LV", from: "2026-10-20", totals: ["Booked h"] }, ctxOf())).text);
    expect(laid).toMatchObject({ rows: 1, tabs: [{ name: "Departments", rows: 1, totals: { "Booked h": 16 } }], ownTotal: expect.any(String) });
    expect(keptSheet().rows.map((x) => x.Line)).toEqual(["LV", "Total"]);
    await makeSheetTool.run({ sheet: "production_days", line: "LV", from: "2026-10-20" }, ctxOf());
    expect(keptSheet().rows[0]).toMatchObject({ Day: "2026-10-24", Unit: "Bending", "Not set": 1 });
    // the shift log's screen closes it, as it closes the dashboard
    expect((await makeSheetTool.run({ sheet: "production" }, ctxOf({ hidden: new Set(["shifts"]) }))).ok).toBe(false);
  });

  it("puts a query's rows on a sheet — numbers as numbers — within the screens the person sees and the row limit", async () => {
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [{ mo: "A", qty: 3, done: true, extra: { a: 1 }, note: null }] });
    const r = await makeSheetTool.run({ sheet: "query", sql: `SELECT * FROM "MasterOrder"`, name: "My/odd:name" }, ctxOf());
    expect(JSON.parse(r.text).file).toBe("My-odd-name.xlsx");
    expect(h.rows).toHaveBeenCalledWith(`SELECT * FROM "MasterOrder"`, MAX_SHEET_ROWS, []);
    // an empty value is an empty cell
    expect(keptSheet().rows[0]).toEqual({ mo: "A", qty: 3, done: "yes", extra: "{\"a\":1}" });
    h.rows.mockResolvedValue({ ok: true, truncated: true, rows: [] });
    expect(await makeSheetTool.run({ sheet: "query", sql: "SELECT 1" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("narrow it") });
    expect(await makeSheetTool.run({ sheet: "query", sql: `SELECT * FROM "ShiftEntry"` }, ctxOf({ hidden: new Set(["shifts"]) }))).toEqual({ ok: false, text: expect.stringContaining("not opened") });
  });

  it("keeps only the saved attendance of the section asked for", async () => {
    const line = (empId: string, dept: string) => ({ workerId: 1, empId, name: "W", jobTitle: null, dept, sections: [], sectionLabels: [], onVacation: false, present: true, shift: "S9", overtimeH: 0, center: null, note: "" });
    h.roster.mockResolvedValue({ dateISO: "2026-10-26", lines: [line("1", "Welding"), line("2", "LvPunching")] });
    const r = await makeSheetTool.run({ sheet: "shift_attendance", section: "line:TR" }, ctxOf());
    expect(JSON.parse(r.text)).toMatchObject({ rows: 1, file: "attendance-2026-10-26.xlsx" });
    expect(await makeSheetTool.run({ sheet: "shift_attendance", day: "2026-10-30" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("not come") });
    expect(await makeSheetTool.run({ sheet: "shift_attendance", section: "nowhere" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("not a section") });
  });

  it("lays any sheet out as asked: only the rows filled, a sheet per value, a Total row closing each — in one file", async () => {
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [
      { mo: "A", thickness_mm: 3, bom: 4, actual: 5, delta: 1 },
      { mo: "B", thickness_mm: 2, bom: 2, actual: 2, delta: 0 },
      { mo: "C", thickness_mm: 3, bom: 6, actual: null, delta: null },
      { mo: "D", thickness_mm: 3, bom: 1, actual: 2, delta: 1 },
    ] });
    const r = await makeSheetTool.run({ sheet: "query", sql: "SELECT 1", name: "hr-nesting", splitBy: "thickness_mm", nonBlank: ["actual"], totals: ["bom", "actual", "delta"] }, ctxOf());
    const j = JSON.parse(r.text);
    expect(j).toMatchObject({ file: "hr-nesting.xlsx", rows: 3, left: expect.stringContaining("1 rows"), tabs: [
      { name: "2 mm", rows: 1, totals: { bom: 2, actual: 2, delta: 0 } },
      { name: "3 mm", rows: 2, totals: { bom: 5, actual: 7, delta: 2 } },
    ] });
    const wb = XLSX.read(h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data, { type: "array" });
    expect(wb.SheetNames).toEqual(["2 mm", "3 mm"]);
    expect(XLSX.utils.sheet_to_json(wb.Sheets["3 mm"])).toEqual([
      { mo: "A", thickness_mm: 3, bom: 4, actual: 5, delta: 1 },
      { mo: "D", thickness_mm: 3, bom: 1, actual: 2, delta: 1 },
      { mo: "Total", bom: 5, actual: 7, delta: 2 },
    ]);
    expect(await makeSheetTool.run({ sheet: "query", sql: "SELECT 1", totals: ["weight"] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("its columns are: mo, thickness_mm") });
    h.prisma.aiFile.create.mockClear();
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [{ mo: "C", actual: null }] });
    expect(JSON.parse((await makeSheetTool.run({ sheet: "query", sql: "SELECT 1", nonBlank: ["actual"] }, ctxOf())).text)).toMatchObject({ rows: 0 });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("styles the file as asked — a title over the scope, a rule on the rows — and refuses a column the sheet does not have", async () => {
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [{ mo: "A", late: 3 }, { mo: "B", late: 0 }] });
    const r = await makeSheetTool.run({ sheet: "query", sql: "SELECT 1", style: { title: "Late orders", highlight: [{ column: "late", when: "gt", value: 0, color: "red", row: true }] } }, ctxOf());
    expect(r.ok).toBe(true);
    const grid = XLSX.utils.sheet_to_json(XLSX.read(h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data, { type: "array" }).Sheets.Sheet1, { header: 1 });
    expect(grid.slice(0, 5)).toEqual([["Late orders"], ["2 rows of a query"], [], ["mo", "late"], ["A", 3]]);
    h.prisma.aiFile.create.mockClear();
    expect(await makeSheetTool.run({ sheet: "query", sql: "SELECT 1", style: { bold: ["weight"] } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining('no column "weight" — its columns are: mo, late') });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("refuses a file too big to keep before writing it", async () => {
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: Array.from({ length: 30_001 }, (_, i) => Object.fromEntries(Array.from({ length: 20 }, (_, c) => [`c${c}`, i]))) });
    expect(await makeSheetTool.run({ sheet: "query", sql: "SELECT 1" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("600,000 in one file") });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("checks what it is asked for before it reads anything", () => {
    expect(checkToolInput(makeSheetTool, { sheet: "query" })).toEqual({ ok: false, error: expect.stringContaining("SELECT") });
    expect(checkToolInput(makeSheetTool, { sheet: "trace" })).toEqual({ ok: false, error: expect.stringContaining("MO") });
    expect(checkToolInput(makeSheetTool, { sheet: "daily_log", from: "2026-10-26", to: "2026-10-20" })).toEqual({ ok: false, error: expect.stringContaining("after") });
    expect(checkToolInput(makeSheetTool, { sheet: "daily_log", from: "2026-02-30" })).toEqual({ ok: false, error: expect.stringContaining("YYYY-MM-DD") });
    // an input the sheet does not take is refused, never quietly dropped
    expect(checkToolInput(makeSheetTool, { sheet: "plan_tracker", q: "BOM-A" })).toEqual({ ok: false, error: expect.stringContaining("plan_tracker does not take q") });
    expect(checkToolInput(makeSheetTool, { sheet: "physical_stock", from: "2026-10-01" })).toEqual({ ok: false, error: expect.stringContaining("nothing of its own") });
    expect(checkToolInput(makeSheetTool, { sheet: "weekly_plan", stages: "cut,paint" })).toEqual({ ok: false, error: expect.stringContaining("Stages") });
    expect(checkToolInput(makeSheetTool, { sheet: "nothing" })).toMatchObject({ ok: false });
    expect(checkToolInput(makeSheetTool, { sheet: "plan_tracker", line: "LV" })).toMatchObject({ ok: true });
    // every sheet takes the layout
    expect(checkToolInput(makeSheetTool, { sheet: "physical_stock", splitBy: "Code", totals: ["Qty"], nonBlank: ["Qty"], style: { theme: "blue", colorScale: [{ column: "Qty", better: "higher" }] } })).toMatchObject({ ok: true });
    expect(checkToolInput(makeSheetTool, { sheet: "physical_stock", style: { theme: "pink" } })).toMatchObject({ ok: false });
  });

  it("is offered in a chat, even with the changes paused, and unattended — an automation's report carries its file", () => {
    expect(toolsFor(user(), { hidden: new Set(), actionsPaused: true }).map((t) => t.name)).toContain("make_excel");
    expect(toolsFor(user(), { hidden: new Set(), actionsPaused: false, unattended: true }).map((t) => t.name)).toContain("make_excel");
  });

  it("puts several sheets in one file — each its own kind, inputs, tab and layout — and names the sheet a problem is on", async () => {
    h.rows.mockResolvedValue({ ok: true, truncated: false, rows: [{ mo: "A", late: 3 }, { mo: "B", late: 0 }] });
    const r = await makeSheetTool.run({
      name: "monday-pack",
      style: { title: "Monday pack" },
      sheets: [
        { sheet: "plan_tracker", tab: "Plan", filters: { month: "October 2026" } },
        { sheet: "query", sql: "SELECT 1", tab: "Late", totals: ["late"] },
        { sheet: "plan_tracker", tab: "Nothing", filters: { q: "nothing like it" } },
      ],
    }, ctxOf());
    expect(r.ok).toBe(true);
    const j = JSON.parse(r.text);
    expect(j).toMatchObject({ file: "monday-pack.xlsx", rows: 3, download: "/api/ai/files/42", emptySheets: [expect.stringContaining("Nothing:")] });
    expect(j.sheets).toHaveLength(2);
    expect(j.sheets[0]).toMatchObject({ rows: 1, tabs: [{ name: "Plan", rows: 1 }] });
    expect(j.sheets[1]).toMatchObject({ rows: 2, tabs: [{ name: "Late", rows: 2, totals: { late: 3 } }] });
    const wb = XLSX.read(h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data, { type: "array" });
    expect(wb.SheetNames).toEqual(["Plan", "Late"]);
    // the file's title on every sheet, each over its own scope
    const titles = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<string[]>(wb.Sheets[n], { header: 1 }).slice(0, 2));
    expect(titles[0][0][0]).toBe("Monday pack");
    expect(titles[0][1][0]).toContain("Plan Tracker");
    expect(titles[1][1][0]).toContain("rows of a query");
    // a closed sheet, or a problem on one, names it; a sheet's inputs never go at the top
    expect(await makeSheetTool.run({ sheets: [{ sheet: "orders_registry" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("admin") });
    expect(await makeSheetTool.run({ sheets: [{ sheet: "query", sql: "SELECT 1", totals: ["weight"] }, { sheet: "query", sql: "SELECT 2" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("query: ") });
    expect(checkToolInput(makeSheetTool, { sheets: [{ sheet: "plan_tracker" }], line: "LV" })).toEqual({ ok: false, error: expect.stringContaining("not line at the top") });
    expect(checkToolInput(makeSheetTool, { sheets: [{ sheet: "query" }] })).toEqual({ ok: false, error: expect.stringContaining("Sheet 1 (query): A query sheet needs") });
    expect(checkToolInput(makeSheetTool, { name: "x" })).toEqual({ ok: false, error: expect.stringContaining("which sheet") });
  });

  it("takes a whole Daily log period or none — never one cut short", async () => {
    h.soi.mockResolvedValue({ byMo: {}, byBom: {} });
    const e = { id: 1, date: new Date("2026-10-26T00:00:00Z"), dept: "Cut", bom: "B", bomRaw: null, mo: null, item: "TN", qty: 1, source: "worklist", createdBy: null, createdAt: new Date("2026-10-26T08:00:00Z") };
    h.prisma.handoverEntry.findMany.mockResolvedValue(Array.from({ length: MAX_SHEET_ROWS + 1 }, () => e));
    expect(await makeSheetTool.run({ sheet: "daily_log", from: "2025-01-01", dept: "Cut" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("shorter period") });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("reads a period given by its first day alone as running to today, and refuses one not yet begun", async () => {
    h.consData.mockResolvedValue({ entries: [] });
    await makeSheetTool.run({ sheet: "consumables_log", from: "2026-10-01" }, ctxOf());
    expect(h.consData).toHaveBeenCalledWith("2026-10-01", "2026-10-26");
    h.closeoutLog.mockResolvedValue({ entries: [] });
    await makeSheetTool.run({ sheet: "closeout_log", from: "2026-10-01" }, ctxOf());
    expect(h.closeoutLog).toHaveBeenCalledWith({ kind: "range", from: "2026-10-01", to: "2026-10-26" });
    h.closeoutDays.mockResolvedValue({ basis: "closed", series: [], days: [] });
    await makeSheetTool.run({ sheet: "closeout_daily", from: "2026-09-01" }, ctxOf());
    expect(h.closeoutDays.mock.calls[0][0]).toMatchObject({ fromISO: "2026-09-01", toISO: expect.any(String) });
    // the period alone — no comparison is read for the sheet
    expect(h.closeoutDays.mock.calls[0].slice(2)).toEqual([null, "none"]);
    expect(checkToolInput(makeSheetTool, { sheet: "closeout_log", to: "2026-10-20" })).toEqual({ ok: false, error: expect.stringContaining("first day") });
    expect(await makeSheetTool.run({ sheet: "consumables_log", from: "2026-11-02" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("not started") });
  });
});

describe("the Consumables dashboard's sheet", () => {
  it("reads the screen's own address — the period and the filters — and writes its detail table", async () => {
    const limit = { ruleId: 1, sourceId: 1, basis: "pool", period: "month", qty: 10, perWorker: null, departmentsLabel: "Welding TX", shared: false,
      window: { from: "2026-10-01", to: "2026-10-31" }, windowLabel: "Oct 2026", toDate: true, limit: 10, used: 12, left: 0, over: 2, ratio: 1.2, status: "over", headcount: null };
    h.decisions.mockResolvedValue({ rows: [
      { key: "c1|WeldingTX", itemKey: "c1", itemId: 1, item: "Cotton Gloves", code: "C-GLV", uom: "PAIR", department: "WeldingTX", departmentLabel: "Welding TX", qty: 12, handOuts: 3, lastDayISO: "2026-10-20",
        recordedOver: 1, lastReason: "new crew", status: "over", limits: [limit], suggestion: null, issues: [], logIds: [] },
      { key: "t:rags|Store", itemKey: "t:rags", itemId: null, item: "Rags", code: null, uom: null, department: "Store", departmentLabel: "Store", qty: 4, handOuts: 1, lastDayISO: "2026-10-02",
        recordedOver: 0, lastReason: null, status: "none", limits: [], suggestion: { id: 9, name: "Cleaning Cloth", code: null, match: "similar" }, issues: [], logIds: [] },
    ] });
    const r = await makeSheetTool.run({ sheet: "consumables_dashboard", address: "from=2026-10-01&to=2026-10-20&dept=WeldingTX&status=over&junk=1" }, ctxOf());
    expect(r.ok).toBe(true);
    expect(h.decisions).toHaveBeenCalledWith("2026-10-01", "2026-10-20", "2026-10-26", { department: "WeldingTX", item: null, link: null, status: "over" });
    const kept = keptSheet();
    expect(kept.sheet).toBe("By item and department");
    expect(kept.rows[0]).toMatchObject({ Item: "Cotton Gloves", UOM: "PAIR", "Used in window": 12, Left: 0, Over: 2, Status: "Over the limit", "Recorded reason": "new crew", Catalogue: "linked" });
    expect(kept.rows[1]).toMatchObject({ Item: "Rags", Status: "No limit", Catalogue: "not linked", "Suggested item (review)": "Cleaning Cloth — similar name" });
    // no limit is no number — never a zero
    expect(kept.rows[1].Limit ?? "").toBe("");
  });

  it("takes the address and a period of its own, nothing else", () => {
    expect(checkToolInput(makeSheetTool, { sheet: "consumables_dashboard", from: "2026-10-01" })).toMatchObject({ ok: true });
    expect(checkToolInput(makeSheetTool, { sheet: "consumables_dashboard", dept: "WeldingTX" })).toEqual({ ok: false, error: expect.stringContaining("takes address") });
  });
});

describe("the workbook kept, and its printout", () => {
  it("names repeated sheets apart, and keeps the file on the person's chat", async () => {
    const plan = { name: "Plan", rows: [{ a: 1 }] };
    expect(await storeMadeWorkbook({ user: user(), conversationId: 3, automationId: null }, "x", [plan, plan, plan, { name: "a/b:c", rows: [{ a: 1 }] }])).toMatchObject({ ok: true, file: { name: "x.xlsx" } });
    const wb = XLSX.read(h.prisma.aiFile.create.mock.calls[0][0].data.data, { type: "array" });
    expect(wb.SheetNames).toEqual(["Plan", "Plan 2", "Plan 3", "a b c"]);
    expect(h.prisma.aiFile.create.mock.calls[0][0].data).toMatchObject({ userId: 7, conversationId: 3, kind: "excel", size: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it("prints the header and the first rows of the person's own sheet, counting the rest", async () => {
    const ws = XLSX.utils.json_to_sheet(Array.from({ length: 5 }, (_, i) => ({ MO: `M${i}`, Qty: i })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Orders");
    const data = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "orders.xlsx", kind: "excel", data, createdAt: new Date("2026-10-26T08:00:00Z") });
    const p = await printableSheets(7, 42, 2);
    expect(h.prisma.aiFile.findUnique).toHaveBeenCalledWith({ where: { id: 42 }, select: { name: true, kind: true, data: true, createdAt: true, userId: true } });
    expect(h.prisma.aiInboxItem.findFirst).not.toHaveBeenCalled();
    expect(p).toMatchObject({ name: "orders.xlsx", sheets: [{ sheet: "Orders", header: ["MO", "Qty"], rows: [["M0", "0"], ["M1", "1"]], total: 5 }] });
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "p.png", kind: "image", data, createdAt: new Date() });
    expect(await printableSheets(7, 43, 2)).toBeNull();
    // another person's file: only through a report of theirs that carries it
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "orders.xlsx", kind: "excel", data, createdAt: new Date() });
    expect(await printableSheets(8, 42, 2)).toBeNull();
    expect(h.prisma.aiInboxItem.findFirst).toHaveBeenCalledWith({ where: { userId: 8, fileIds: { has: 42 } }, select: { id: true } });
    h.prisma.aiInboxItem.findFirst.mockResolvedValue({ id: 1 });
    expect(await printableSheets(8, 42, 2)).toMatchObject({ name: "orders.xlsx" });
  });

  it("prints every sheet of a split file, within one limit of rows over them all", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ MO: "A", Qty: 1 }, { MO: "B", Qty: 2 }]), "2 mm");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ MO: "C", Qty: 3 }, { MO: "Total", Qty: 3 }]), "3 mm");
    const data = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "hr.xlsx", kind: "excel", data, createdAt: new Date("2026-10-26T08:00:00Z") });
    expect((await printableSheets(7, 42, 10))!.sheets).toEqual([
      { sheet: "2 mm", header: ["MO", "Qty"], rows: [["A", "1"], ["B", "2"]], total: 2, bands: [], tones: [] },
      { sheet: "3 mm", header: ["MO", "Qty"], rows: [["C", "3"], ["Total", "3"]], total: 2, bands: [], tones: [] },
    ]);
    expect((await printableSheets(7, 42, 3))!.sheets.map((s) => s.rows.length)).toEqual([2, 1]);
  });

  it("finds the title of a one-column file, and prints a sheet someone titled as it is", async () => {
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "mo.xlsx", kind: "excel", data: await madeBytes([{ name: "S", rows: [{ MO: "A" }] }], { title: "MOs" }), createdAt: new Date() });
    expect(await printableSheets(7, 42, 10)).toMatchObject({ title: ["MOs"], sheets: [{ header: ["MO"], rows: [["A"]], total: 1 }] });
    const ws = XLSX.utils.aoa_to_sheet([["Monthly plan"], ["MO", "Qty"], ["A", 1]]);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Plan");
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "plan.xlsx", kind: "excel", data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer), createdAt: new Date() });
    expect(await printableSheets(7, 42, 10)).toMatchObject({ title: [], sheets: [{ header: ["Monthly plan", ""], rows: [["MO", "Qty"], ["A", "1"]], total: 2 }] });
  });

  it("prints a made file's title lines apart from its table, its numbers as the file formats them", async () => {
    const data = await madeBytes([{ name: "Qty", rows: [{ MO: "A", Qty: 12000 }, { MO: "Total", Qty: 12000 }] }], { title: "HR nested", subtitle: "October" });
    h.prisma.aiFile.findUnique.mockResolvedValue({ userId: 7, name: "hr.xlsx", kind: "excel", data, createdAt: new Date("2026-10-26T08:00:00Z") });
    expect(await printableSheets(7, 42, 10)).toMatchObject({ title: ["HR nested", "October"], sheets: [{ sheet: "Qty", header: ["MO", "Qty"], rows: [["A", "12,000"], ["Total", "12,000"]], total: 2 }] });
  });
});

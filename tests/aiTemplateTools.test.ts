import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";

// A person's own form, filled in by the assistant: how it reads the form's
// layout, what it writes into a copy of it, and what it never touches.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return { prisma: { aiFile: { count: fn(), aggregate: fn(), create: fn(), deleteMany: fn(), findUnique: fn() } }, perms: new Set<string>(), rows: fn(), formFor: fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/ai/reader", () => ({ runAiRows: h.rows }));
vi.mock("@/lib/server/ai/reports", () => ({ reportFormFor: h.formFor }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { fillExcelTool, readTemplateTool } from "@/lib/server/ai/tools/template";
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import { TEMPLATE_LIMITS } from "@/lib/domain/sheetTemplate";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-11-17T08:00:00Z"), todayISO: "2026-11-17", conversationId: 3, automationId: null, ...o });

const thin = { style: "thin" as const };
const frame = { top: thin, bottom: thin, left: thin, right: thin };

/** A daily report form as an office keeps one: a title, a date to fill, totals by formula, a table of ten framed rows with a list and a filled-down formula, a remarks box. */
async function form(o: Record<string, unknown> = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daily Output", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.getCell("A1").value = "DAILY PRODUCTION REPORT";
  ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123F6D" } };
  ws.mergeCells("A1:E1");
  ws.getCell("A2").value = "Date";
  ws.getCell("B2").numFmt = "dd-mmm-yy";
  ws.getCell("B2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF2F8" } };
  ws.getCell("D2").value = "Total";
  ws.getCell("E2").value = { formula: "SUM(C5:C14)", result: 12 };
  ws.getRow(4).values = ["SO No.", "Activity", "Qty", "Target", "% Achieved"];
  for (let r = 5; r <= 14; r++) {
    for (let c = 1; c <= 4; c++) ws.getCell(r, c).border = frame;
    ws.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: ['"New Production,Rework"'] };
    ws.getCell(r, 5).value = r === 5 ? { formula: "IFERROR(C5/D5,0)", result: 0.5, shareType: "shared", ref: "E5:E14" } as ExcelJS.CellValue : { sharedFormula: "E5", result: 0 } as ExcelJS.CellValue;
    ws.getCell(r, 5).numFmt = "0%";
  }
  // an example's row, left in the form
  ws.getRow(5).getCell(1).value = "SO-OLD";
  ws.getRow(5).getCell(3).value = 6;
  ws.getRow(5).getCell(4).value = 12;
  ws.addConditionalFormatting({ ref: "E5:E14", rules: [{ type: "cellIs", operator: "greaterThan", priority: 1, formulae: ["0.99"], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFC6EAD1" } } } }] });
  // a box of framed rows with nothing in them, and a row of two merged cells
  for (let r = 21; r <= 23; r++) for (let c = 1; c <= 2; c++) ws.getCell(r, c).border = frame;
  ws.mergeCells("A23:B23");
  ws.getCell("A16").value = "REMARKS";
  ws.getCell("A17").border = frame;
  ws.mergeCells("A17:E19");
  ws.getColumn(1).width = 18;
  const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
  return { id: 12, userId: 7, conversationId: 3, automationId: null, jobId: null, name: "Daily_Report.xlsx", kind: "excel", type: "x", size: data.length, tokens: null, sha256: "s", data, createdAt: new Date(), ...o };
}

/** The workbook the last call kept. */
async function kept() {
  const data: Uint8Array = h.prisma.aiFile.create.mock.calls.at(-1)![0].data.data;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data.buffer as ArrayBuffer);
  return { ws: wb.worksheets[0], data, name: h.prisma.aiFile.create.mock.calls.at(-1)![0].data.name as string };
}

beforeEach(async () => {
  vi.clearAllMocks();
  h.perms.clear();
  h.prisma.aiFile.count.mockResolvedValue(0);
  h.prisma.aiFile.aggregate.mockResolvedValue({ _sum: { size: 0 } });
  h.prisma.aiFile.deleteMany.mockResolvedValue({ count: 0 });
  h.prisma.aiFile.create.mockResolvedValue({ id: 42 });
  h.prisma.aiFile.findUnique.mockResolvedValue(await form());
});

describe("read_excel_template", () => {
  it("reads the form cell by cell: labels, formulas and how far they are filled, the blank cells it frames, the list, the rule", async () => {
    const r = await readTemplateTool.run({ file: 12 }, ctxOf());
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.text)).toEqual({
      file: "Daily_Report.xlsx", sheets: ["Daily Output"], sheet: "Daily Output", size: "23 rows × 5 columns (to E23)",
      rows: {
        1: { A: "DAILY PRODUCTION REPORT" }, 2: { A: "Date", D: "Total", E: "=SUM(C5:C14)" },
        4: { A: "SO No.", B: "Activity", C: "Qty", D: "Target", E: "% Achieved" },
        5: { A: "SO-OLD", C: "6", D: "12", E: "=IFERROR(C5/D5,0) (filled to E14)" }, 16: { A: "REMARKS" },
      },
      // the example's row is not blank: its cells show what the table takes
      // (rows 21–23 hold nothing but their frames: still a place for answers)
      blank: ["B2", "B5", "A6:D14", "A17:E19", "A21:B23"], blankNote: expect.any(String),
      dateCells: ["B2"], merged: ["A1:E1", "A17:E19", "A23:B23"],
      lists: [{ cells: "B5:B14", allowed: ["New Production", "Rework"] }], coloredByRule: ["E5:E14"], frozenRows: 4,
    });
  });

  it("reads a part of it, another sheet by name, and only a workbook of the person's in this chat", async () => {
    expect(JSON.parse((await readTemplateTool.run({ file: 12, fromRow: 16, rows: 4 }, ctxOf())).text)).toMatchObject({ shown: "rows 16–19 — read on from row 20", rows: { 16: { A: "REMARKS" } }, blank: ["A17:E19"] });
    expect(await readTemplateTool.run({ file: 12, sheet: "Night" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining('no sheet "Night" — it has: Daily Output') });
    h.prisma.aiFile.findUnique.mockResolvedValue(await form({ userId: 9 }));
    expect(await readTemplateTool.run({ file: 12 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("No file #12") });
    h.prisma.aiFile.findUnique.mockResolvedValue(await form({ name: "report.csv", kind: "csv" }));
    expect(await readTemplateTool.run({ file: 12 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("only an Excel workbook (.xlsx) keeps a form") });
    h.prisma.aiFile.findUnique.mockResolvedValue(await form({ size: TEMPLATE_LIMITS.bytes + 1 }));
    expect(await readTemplateTool.run({ file: 12 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("at most") });
  });
});

describe("fill_excel", () => {
  const fill = {
    file: 12,
    cells: [{ cell: "B2", value: "2026-11-17" }, { cell: "A17", value: "Laser L2 stopped 2 h" }, { cell: "E2", value: "99" }],
    tables: [{ range: "A5:D14", rows: [["SO-1001", "New Production", "5", "6"], ["00123", "Welding", "1,250", null]] }],
  };

  it("writes the cells and the table into a copy of the form, and leaves the form as the person made it", async () => {
    const r = await fillExcelTool.run(fill, ctxOf());
    expect(r).toMatchObject({ ok: true, fileId: 42, links: [{ label: "Download Daily_Report 2026-11-17.xlsx", href: "/api/ai/files/42" }] });
    expect(JSON.parse(r.text)).toMatchObject({
      file: "Daily_Report 2026-11-17.xlsx", from: "Daily_Report.xlsx", cellsWritten: 2,
      tables: [{ range: "A5:D14", sheet: "Daily Output", rows: 2, room: 10 }],
      // a formula is never written over, and a value its list does not offer is said
      formulasKept: { cells: ["E2"] },
      notOnTheirList: { cells: [expect.stringContaining('B6: "Welding" — its list offers New Production, Rework')] },
      download: "/api/ai/files/42",
    });
    expect(h.prisma.aiFile.create.mock.calls[0][0].data).toMatchObject({ userId: 7, conversationId: 3, kind: "excel", name: "Daily_Report 2026-11-17.xlsx" });
    const { ws } = await kept();
    // a day is a date in the cell's own format, a figure a number, a code with a leading zero a text
    expect(ws.getCell("B2").value).toEqual(new Date(Date.UTC(2026, 10, 17)));
    expect(ws.getCell("B2").numFmt).toBe("dd-mmm-yy");
    expect([ws.getCell("A5").value, ws.getCell("B5").value, ws.getCell("C5").value, ws.getCell("D5").value]).toEqual(["SO-1001", "New Production", 5, 6]);
    expect([ws.getCell("A6").value, ws.getCell("C6").value, ws.getCell("D6").value]).toEqual(["00123", 1250, null]);
    // a merged block takes its value in its first cell
    expect(ws.getCell("A17").value).toBe("Laser L2 stopped 2 h");
    expect(ws.getCell("C18").master.address).toBe("A17");
    // the form itself: its title and colours, merged cells, widths, frames, panes, list, rule
    expect(ws.getCell("A1").value).toBe("DAILY PRODUCTION REPORT");
    expect(ws.getCell("A1").fill).toMatchObject({ fgColor: { argb: "FF123F6D" } });
    expect(ws.getCell("D1").master.address).toBe("A1");
    expect(ws.getColumn(1).width).toBe(18);
    expect(ws.getCell("A9").border?.top?.style).toBe("thin");
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 4 });
    expect(ws.getCell("B9").dataValidation).toMatchObject({ type: "list", formulae: ['"New Production,Rework"'] });
    expect((ws as unknown as { conditionalFormattings: { ref: string }[] }).conditionalFormattings.map((c) => c.ref)).toEqual(["E5:E14"]);
    // its formulas stay — with no kept result of the old values, to be worked out as the file opens
    expect(ws.getCell("E2").value).toEqual({ formula: "SUM(C5:C14)" });
    expect(ws.getCell("E5").value).toMatchObject({ formula: "IFERROR(C5/D5,0)", shareType: "shared", ref: "E5:E14" });
    expect(ws.getCell("E9").value).toEqual({ sharedFormula: "E5" });
    expect(ws.getCell("E9").formula).toBe("IFERROR(C9/D9,0)");
  });

  it("clears a table's old rows before it writes, an example's included", async () => {
    await fillExcelTool.run({ file: 12, tables: [{ range: "A5:D14", rows: [[null, "Rework", null, "3"]] }] }, ctxOf());
    const { ws } = await kept();
    expect([ws.getCell("A5").value, ws.getCell("B5").value, ws.getCell("C5").value, ws.getCell("D5").value]).toEqual([null, "Rework", null, 3]);
    // in a table's row a merged block takes its first cell's value alone; a date in a plain cell shows as one
    await fillExcelTool.run({ file: 12, tables: [{ range: "A21:B23", rows: [["a", "b"], ["2026-11-17", null], ["one", "two"]] }] }, ctxOf());
    const box = (await kept()).ws;
    expect([box.getCell("A21").value, box.getCell("B21").value, box.getCell("A23").value, box.getCell("B23").master.address]).toEqual(["a", "b", "one", "A23"]);
    expect(box.getCell("A22").value).toEqual(new Date(Date.UTC(2026, 10, 17)));
    expect(box.getCell("A22").numFmt).toBe("dd-mmm-yyyy");
    // a cell emptied by name
    await fillExcelTool.run({ file: 12, cells: [{ cell: "A5", value: null }] }, ctxOf());
    expect((await kept()).ws.getCell("A5").value).toBeNull();
  });

  it("fills a table from a query, its rows as they come — and refuses rows the form has no room for", async () => {
    h.rows.mockResolvedValue({ ok: true, rows: [{ so: "SO-1", act: "Rework", qty: 4, target: null }, { so: "SO-2", act: "New Production", qty: 2, target: 2 }], truncated: false });
    const sql = 'SELECT "mo" FROM "MasterOrder"';
    const r = await fillExcelTool.run({ file: 12, name: "Daily Report Mon", tables: [{ range: "A5:D14", sql }] }, ctxOf());
    expect(JSON.parse(r.text)).toMatchObject({ file: "Daily Report Mon.xlsx", tables: [{ rows: 2, room: 10 }] });
    // one row past the room is asked for, to tell a list too long
    expect(h.rows).toHaveBeenCalledWith(sql, 11);
    const { ws } = await kept();
    expect([ws.getCell("A6").value, ws.getCell("C6").value, ws.getCell("D5").value]).toEqual(["SO-2", 2, null]);

    h.prisma.aiFile.create.mockClear();
    h.rows.mockResolvedValue({ ok: true, rows: Array.from({ length: 11 }, (_, n) => ({ so: `SO-${n}` })), truncated: false });
    expect(await fillExcelTool.run({ file: 12, tables: [{ range: "A5:D14", sql }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("holds 10 rows; the query returns more") });
    h.rows.mockResolvedValue({ ok: false, error: 'column "x" does not exist' });
    expect(await fillExcelTool.run({ file: 12, tables: [{ range: "A5:D14", sql }] }, ctxOf())).toEqual({ ok: false, text: 'A5:D14: column "x" does not exist' });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("reads no table of a screen hidden from the person", async () => {
    const r = await fillExcelTool.run({ file: 12, tables: [{ range: "A5:D14", sql: 'SELECT * FROM "ShiftEntry"' }] }, ctxOf({ hidden: new Set(["shifts"]) }));
    expect(r).toEqual({ ok: false, text: expect.stringContaining("cannot be read for them") });
    expect(h.rows).not.toHaveBeenCalled();
  });

  it("is checked before anything is read: what to fill, real cells, rows within their range", () => {
    expect(checkToolInput(fillExcelTool, { file: 12 })).toEqual({ ok: false, error: expect.stringContaining("Say what to fill") });
    expect(checkToolInput(fillExcelTool, { file: 12, cells: [{ cell: "2B", value: "x" }] })).toEqual({ ok: false, error: expect.stringContaining("not a cell") });
    expect(checkToolInput(fillExcelTool, { file: 12, tables: [{ range: "A5:D5", rows: [["a"], ["b"]] }] })).toEqual({ ok: false, error: expect.stringContaining("holds 1 rows; 2 are given") });
    expect(checkToolInput(fillExcelTool, { file: 12, cells: [{ cell: "B2", value: 5 }] })).toMatchObject({ ok: false });
    expect(checkToolInput(fillExcelTool, fill)).toMatchObject({ ok: true });
  });

  it("needs somewhere to keep the file, and room for it", async () => {
    expect(await fillExcelTool.run(fill, ctxOf({ conversationId: null }))).toEqual({ ok: false, text: expect.stringContaining("only in a chat") });
    h.prisma.aiFile.count.mockResolvedValue(30);
    expect(await fillExcelTool.run(fill, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("files in an hour") });
    expect(h.prisma.aiFile.findUnique).not.toHaveBeenCalled();
  });

  it("is offered in a chat and in an automation's run (a saved form), and not where no file can be kept", async () => {
    const names = (o: Partial<Parameters<typeof toolsFor>[1]>) => toolsFor(user(), { hidden: new Set(), actionsPaused: false, ...o }).map((t) => t.name);
    expect(names({})).toEqual(expect.arrayContaining(["read_excel_template", "fill_excel"]));
    expect(names({ files: false })).not.toContain("fill_excel");
    expect(names({ unattended: true })).toEqual(expect.arrayContaining(["read_excel_template", "fill_excel"]));
    // no chat, no attached file: only a saved report's form is read there
    const run = ctxOf({ conversationId: null, automationId: 5 });
    expect(await readTemplateTool.run({ file: 12 }, run)).toEqual({ ok: false, text: expect.stringContaining("only in the chat they were attached in") });
    expect(await fillExcelTool.run({ file: 12, cells: [{ cell: "B2", value: "2026-11-17" }] }, run)).toEqual({ ok: false, text: expect.stringContaining("only in the chat they were attached in") });
    expect(h.prisma.aiFile.create).not.toHaveBeenCalled();
  });

  it("reads and fills the form a saved report keeps, by the report's id — in a chat or an automation's run", async () => {
    const f = await form();
    h.formFor.mockResolvedValue({ name: f.name, kind: "excel", size: f.size, data: f.data });
    expect(checkToolInput(readTemplateTool, {})).toEqual({ ok: false, error: expect.stringContaining("file (one attached in this chat) or reportId") });
    expect(checkToolInput(fillExcelTool, { file: 12, reportId: 4, cells: [{ cell: "B2", value: "x" }] })).toEqual({ ok: false, error: expect.stringContaining("one of them") });
    expect(checkToolInput(fillExcelTool, { reportId: 4, cells: [{ cell: "B2", value: "x" }] })).toMatchObject({ ok: true });

    const layout = await readTemplateTool.run({ reportId: 4 }, ctxOf({ conversationId: null, automationId: 5 }));
    expect(JSON.parse(layout.text)).toMatchObject({ file: "Daily_Report.xlsx", sheet: "Daily Output" });
    expect(h.formFor).toHaveBeenCalledWith(7, 4);
    expect(h.prisma.aiFile.findUnique).not.toHaveBeenCalled();

    const r = await fillExcelTool.run({ reportId: 4, cells: [{ cell: "B2", value: "2026-11-16" }], tables: [{ range: "A5:D6", rows: [["SO-1", "Rework", "4", "8"]] }] }, ctxOf({ conversationId: null, automationId: 5 }));
    expect(r).toMatchObject({ ok: true, fileId: 42 });
    expect(JSON.parse(r.text)).toMatchObject({ file: expect.any(String), from: "Daily_Report.xlsx", cellsWritten: 1 });
    // kept for the automation's owner, under the form's name and the day
    expect(h.prisma.aiFile.create.mock.calls[0][0].data).toMatchObject({ userId: 7, automationId: 5, name: "Daily_Report 2026-11-17.xlsx" });
    const { ws } = await kept();
    expect(ws.getCell("A5").value).toBe("SO-1");
    expect(ws.getCell("A1").value).toBe("DAILY PRODUCTION REPORT");

    // a report with no form, or none the person may run: said as it is
    h.formFor.mockResolvedValue({ error: 'The saved report "Monthly material" (#3) keeps no form' });
    expect(await fillExcelTool.run({ reportId: 3, cells: [{ cell: "B2", value: "x" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("keeps no form") });
  });

  it("writes a file a spreadsheet opens, a text that looks like a formula still a text", async () => {
    await fillExcelTool.run({ file: 12, cells: [{ cell: "A17", value: "=1+1" }] }, ctxOf());
    const { ws, data } = await kept();
    expect(ws.getCell("A17").type).toBe(ExcelJS.ValueType.String);
    const book = XLSX.read(data, { type: "array" });
    expect(book.SheetNames).toEqual(["Daily Output"]);
    expect(book.Sheets["Daily Output"].A17).toMatchObject({ t: "s", v: "=1+1" });
    // (a formula keeps no result of the old values: a reader that works nothing out shows it empty)
    expect(book.Sheets["Daily Output"].E2).toBeUndefined();
    expect(ws.getCell("E2").formula).toBe("SUM(C5:C14)");
  });
});

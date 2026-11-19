import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

// A saved form changed through the assistant: only the person's own, only on
// the state that was read, with the state before it kept — and put back by
// undo.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      aiReport: { findFirst: fn(), findMany: fn(), findUnique: fn(), update: fn() },
      aiReportVersion: { findFirst: fn(), findMany: fn(), count: fn(), delete: fn() },
      aiReportForm: { update: fn() },
      aiReportFormVersion: { count: fn(), findFirst: fn(), findMany: fn(), delete: fn() },
      $transaction: fn(), $executeRaw: fn(), $queryRaw: fn(),
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: () => false }));

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { editFormTool, undoReportChangeTool } from "@/lib/server/ai/tools/template";
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import { ownFormFor, replaceFormFor, reportViewFor, undoFormFor, undoReportFor } from "@/lib/server/ai/reports";
import { FORM_EDIT_LIMITS } from "@/lib/domain/formEdit";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, ...o }) as User;
const ctx: ToolCtx = { user: user(), hidden: new Set(), now: new Date("2026-11-19T08:00:00Z"), todayISO: "2026-11-19", conversationId: 3, automationId: null };

async function workbook(): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daily");
  ws.getCell("A1").value = "DAILY REPORT";
  ws.getCell("B3").value = "Tanks";
  ws.getCell("C4").value = { formula: "SUM(C3:C3)", result: 0 };
  return new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
}
/** The person's own report #6, keeping a form at change count `rev`. */
async function owned(o: { userId?: number; rev?: number; form?: boolean } = {}) {
  const data = await workbook();
  h.prisma.aiReport.findFirst.mockResolvedValue({ name: "Daily form", userId: o.userId ?? 7, user: { name: "Omar" }, form: o.form === false ? null : { name: "Daily.xlsx", size: data.length, data, rev: o.rev ?? 4 } });
}
const sqlOf = (call: unknown[]) => (call[0] as string[]).join("?");
/** What the form's lock reads: the count of its changes and its report as kept. */
const locked = (spec: unknown, rev = 4) => h.prisma.$queryRaw.mockResolvedValue([{ rev, spec }]);

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(h.prisma));
  locked({ sheets: [], form: { name: "Daily.xlsx" }, layout: "C4: the day." });
  h.prisma.aiReportFormVersion.count.mockResolvedValue(1);
});

describe("edit_form", () => {
  it("changes the person's own form, on the state it read, and keeps the state before", async () => {
    await owned();
    const r = await editFormTool.run({ reportId: 6, note: "Title renamed", cells: [{ cell: "A1", value: "WEEKLY REPORT" }], styles: [{ range: "A1", bold: true, fill: "#1A8150" }] }, ctx);
    expect(r.ok).toBe(true);
    expect(r.changed).toBe("reports");
    expect(JSON.parse(r.text)).toMatchObject({ form: "Daily.xlsx", report: '#6 "Daily form"', done: ["wrote 1 cell", "dressed 1 range"] });
    // the form's row is locked, its state kept under the change's note, the history pruned, then the new bytes written with the count moved on
    expect(sqlOf(h.prisma.$queryRaw.mock.calls[0])).toContain("FOR UPDATE");
    expect(sqlOf(h.prisma.$executeRaw.mock.calls[0])).toContain('INSERT INTO "AiReportFormVersion"');
    // … with the filling map the report has for it now, to go back with it
    expect(h.prisma.$executeRaw.mock.calls[0].slice(1)).toEqual(["Title renamed", "C4: the day.", 6]);
    expect(sqlOf(h.prisma.$executeRaw.mock.calls[1])).toContain('DELETE FROM "AiReportFormVersion"');
    expect(h.prisma.$executeRaw.mock.calls[1]).toContain(FORM_EDIT_LIMITS.versions);
    const write = h.prisma.aiReportForm.update.mock.calls[0][0];
    expect(write).toMatchObject({ where: { reportId: 6 }, data: { rev: { increment: 1 } } });
    // what was written is the workbook as changed
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(write.data.data.buffer);
    expect(wb.worksheets[0].getCell("A1").value).toBe("WEEKLY REPORT");
    expect(wb.worksheets[0].getCell("A1").style.font?.bold).toBe(true);
    expect(write.data.size).toBe(write.data.data.length);
  });

  it("tells the assistant to read again and to rewrite the filling map when rows moved, and names a formula a value replaced", async () => {
    await owned();
    const moved = await editFormTool.run({ reportId: 6, note: "A row more", insertRows: { before: 3, count: 1 } }, ctx);
    expect(JSON.parse(moved.text).note).toContain("filling map");
    await owned();
    const over = await editFormTool.run({ reportId: 6, note: "Total typed", cells: [{ cell: "C4", value: "12" }] }, ctx);
    expect(JSON.parse(over.text).formulasReplaced.cells).toEqual(["C4"]);
  });

  it("never writes over a change made meanwhile", async () => {
    await owned({ rev: 4 });
    locked({ sheets: [], form: { name: "Daily.xlsx" } }, 5);
    const r = await editFormTool.run({ reportId: 6, note: "Title renamed", cells: [{ cell: "A1", value: "X" }] }, ctx);
    expect(r).toEqual({ ok: false, text: expect.stringContaining("changed meanwhile") });
    expect(h.prisma.aiReportForm.update).not.toHaveBeenCalled();
    expect(h.prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it("refuses someone else's shared form, a report with no form, and one that is not there", async () => {
    await owned({ userId: 9 });
    expect(await editFormTool.run({ reportId: 6, note: "x y z", cells: [{ cell: "A1", value: "X" }] }, ctx)).toEqual({ ok: false, text: expect.stringContaining("Omar's") });
    await owned({ form: false });
    expect(await editFormTool.run({ reportId: 6, note: "x y z", cells: [{ cell: "A1", value: "X" }] }, ctx)).toEqual({ ok: false, text: expect.stringContaining("keeps no form") });
    h.prisma.aiReport.findFirst.mockResolvedValue(null);
    expect(await ownFormFor(7, 6)).toEqual({ error: expect.stringContaining("no saved report #6") });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("checks what it is asked before anything is read", () => {
    const bad = (input: Record<string, unknown>) => checkToolInput(editFormTool, input);
    expect(bad({ reportId: 6, note: "nothing" })).toMatchObject({ ok: false });
    expect(bad({ reportId: 6, note: "bad cell", cells: [{ cell: "4B", value: "x" }] })).toMatchObject({ ok: false });
    expect(bad({ reportId: 6, note: "bad colour", styles: [{ range: "A1", fill: "green" }] })).toMatchObject({ ok: false });
    expect(bad({ reportId: 6, note: "two shifts", insertRows: { before: 2, count: 1 }, deleteRows: { from: 5, count: 1 } })).toMatchObject({ ok: false });
    expect(bad({ note: "no report", cells: [{ cell: "A1", value: "x" }] })).toMatchObject({ ok: false });
    expect(bad({ reportId: 6, note: "good one", sizes: [{ column: "B", width: 30 }] })).toMatchObject({ ok: true });
  });

  it("is offered only in a chat the person is in", () => {
    const names = (o: Partial<Parameters<typeof toolsFor>[1]>) => toolsFor(user(), { hidden: new Set(), actionsPaused: false, ...o }).map((t) => t.name);
    expect(names({})).toEqual(expect.arrayContaining(["edit_form", "undo_report_change"]));
    expect(names({ unattended: true })).not.toContain("edit_form");
    expect(names({ unattended: true })).not.toContain("undo_report_change");
  });
});

describe("a form's earlier states", () => {
  it("refuses to change a form that is not the person's own", async () => {
    h.prisma.$queryRaw.mockResolvedValue([]);
    expect(await replaceFormFor(7, 6, { rev: 4, data: new Uint8Array([1]), note: "x" })).toEqual({ ok: false, error: expect.stringContaining("not one of the person's own") });
    // the lock asks for the person's own report
    expect(h.prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([6, 7]);
  });

  it("puts the last state back and takes it out of the history", async () => {
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue({ id: 31, name: "Daily.xlsx", note: "Title renamed", layout: "C4: the day." });
    h.prisma.aiReportFormVersion.count.mockResolvedValue(2);
    expect(await undoFormFor(7, 6)).toEqual({ ok: true, note: "Title renamed", undoable: 2 });
    expect(sqlOf(h.prisma.$executeRaw.mock.calls[0])).toContain('UPDATE "AiReportForm"');
    expect(h.prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([31, 6]);
    expect(h.prisma.aiReportFormVersion.delete).toHaveBeenCalledWith({ where: { id: 31 } });
    // the same workbook's name and the same filling map: the report's spec is left as it is
    expect(h.prisma.aiReport.update.mock.calls[0][0].data.spec).toBeUndefined();
  });

  it("puts the filling map back with the workbook it was written for", async () => {
    // rows were put in and the map rewritten for them: undone, both go back
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue({ id: 31, name: "Daily.xlsx", note: "Two rows more", layout: "Table A9:E28." });
    locked({ sheets: [], form: { name: "Daily.xlsx" }, layout: "Table A11:E30.", period: "yesterday" });
    await undoFormFor(7, 6);
    expect(h.prisma.aiReport.update.mock.calls[0][0].data.spec).toEqual({ sheets: [], form: { name: "Daily.xlsx" }, layout: "Table A9:E28.", period: "yesterday" });
    // a form that had no map then has none again
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue({ id: 30, name: "Daily.xlsx", note: "First change", layout: "" });
    await undoFormFor(7, 6);
    expect(h.prisma.aiReport.update.mock.calls[1][0].data.spec).toEqual({ sheets: [], form: { name: "Daily.xlsx" }, period: "yesterday" });
  });

  it("names the form again when the state put back is another workbook", async () => {
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue({ id: 31, name: "Old daily.xlsx", note: "Replaced by Daily.xlsx", layout: "C4: the day." });
    await undoFormFor(7, 6);
    expect(h.prisma.aiReport.update.mock.calls[0][0].data.spec).toMatchObject({ form: { name: "Old daily.xlsx" }, layout: "C4: the day." });
  });

  it("has nothing to put back on a form never changed, or one that is not theirs", async () => {
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue(null);
    expect(await undoFormFor(7, 6)).toEqual({ ok: false, error: expect.stringContaining("no earlier state") });
    h.prisma.$queryRaw.mockResolvedValue([]);
    expect(await undoFormFor(7, 6)).toEqual({ ok: false, error: expect.stringContaining("not one of your own") });
    expect(h.prisma.aiReportFormVersion.delete).not.toHaveBeenCalled();
  });

  it("is shown beside the report to its owner alone, a form's from its workbook's history", async () => {
    const data = new Uint8Array([1, 2]);
    const spec = { sheets: [], form: { name: "Daily.xlsx" }, layout: "C4: the day." };
    h.prisma.aiReport.findFirst.mockResolvedValue({ name: "Daily form", userId: 7, spec, form: { name: "Daily.xlsx", data } });
    h.prisma.aiReportFormVersion.findMany.mockResolvedValue([{ note: "Title renamed" }, { note: "A row more" }]);
    expect(await reportViewFor(7, 6)).toEqual({ name: "Daily form", spec, form: { name: "Daily.xlsx", data }, mine: true, undoable: 2, last: "Title renamed" });
    // a report the person may run; the history of their own alone
    expect(h.prisma.aiReport.findFirst.mock.calls[0][0].where).toEqual({ id: 6, OR: [{ userId: 7 }, { shared: true }] });
    expect(h.prisma.aiReportFormVersion.findMany.mock.calls[0][0]).toMatchObject({ where: { reportId: 6, report: { userId: 7 } }, take: FORM_EDIT_LIMITS.versions });
    expect(h.prisma.aiReportVersion.findMany).not.toHaveBeenCalled();
    // a report with no form: its own history; someone else's: nothing to undo
    const daily = { sheets: [{ sheet: "daily_log" }], layout: "# Daily" };
    h.prisma.aiReport.findFirst.mockResolvedValue({ name: "Daily Production Report", userId: 9, spec: daily, form: null });
    h.prisma.aiReportVersion.findMany.mockResolvedValue([]);
    expect(await reportViewFor(7, 2)).toMatchObject({ spec: daily, form: null, mine: false, undoable: 0, last: null });
    expect(h.prisma.aiReportVersion.findMany.mock.calls[0][0]).toMatchObject({ where: { reportId: 2, report: { userId: 7 } } });
    // none, or one that cannot be read
    h.prisma.aiReport.findFirst.mockResolvedValue({ name: "x", userId: 7, spec: { sheets: "broken" }, form: null });
    expect(await reportViewFor(7, 2)).toBeNull();
    h.prisma.aiReport.findFirst.mockResolvedValue(null);
    expect(await reportViewFor(7, 9)).toBeNull();
  });

  it("is undone through the assistant too", async () => {
    h.prisma.aiReportFormVersion.findFirst.mockResolvedValue({ id: 31, name: "Daily.xlsx", note: "Title renamed", layout: "" });
    locked({ sheets: [], form: { name: "Daily.xlsx" } });
    h.prisma.aiReport.findFirst.mockResolvedValue({ id: 6, userId: 7, name: "Daily form", about: "", shared: false, updatedAt: new Date(), user: { name: "Sara" }, spec: { sheets: [], form: { name: "Daily.xlsx" } } });
    const r = await undoReportChangeTool.run({ reportId: 6 }, ctx);
    expect(r).toMatchObject({ ok: true, changed: "reports", text: expect.stringContaining('before "Title renamed"') });
    expect(h.prisma.aiReportFormVersion.delete).toHaveBeenCalled();
  });
});

describe("a report without a form, put back", () => {
  const kept = { id: 41, name: "Daily Production Report", about: "Yesterday's output", spec: { sheets: [{ sheet: "daily_log" }], layout: "# Daily\n| BOM | Item |" }, note: "Changed by the assistant: layout" };

  it("puts back its name, description and how it is made, and takes that state out of the history", async () => {
    h.prisma.$queryRaw.mockResolvedValue([{ id: 2 }]);
    h.prisma.aiReportVersion.findFirst.mockResolvedValue(kept);
    h.prisma.aiReport.findMany.mockResolvedValue([{ id: 5, name: "Monthly material" }]);
    h.prisma.aiReportVersion.count.mockResolvedValue(3);
    expect(await undoReportFor(7, 2)).toEqual({ ok: true, note: "Changed by the assistant: layout", undoable: 3 });
    // the row locked, as the person's own
    expect(sqlOf(h.prisma.$queryRaw.mock.calls[0])).toContain("FOR UPDATE");
    expect(h.prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([2, 7]);
    expect(h.prisma.aiReport.update).toHaveBeenCalledWith({ where: { id: 2 }, data: { name: kept.name, about: kept.about, spec: kept.spec } });
    expect(h.prisma.aiReportVersion.delete).toHaveBeenCalledWith({ where: { id: 41 } });
  });

  it("refuses a name another report of theirs took since, a report never changed, and someone else's", async () => {
    h.prisma.$queryRaw.mockResolvedValue([{ id: 2 }]);
    h.prisma.aiReportVersion.findFirst.mockResolvedValue(kept);
    h.prisma.aiReport.findMany.mockResolvedValue([{ id: 5, name: "daily  production report" }]);
    expect(await undoReportFor(7, 2)).toEqual({ ok: false, error: expect.stringContaining("another report called") });
    h.prisma.aiReportVersion.findFirst.mockResolvedValue(null);
    expect(await undoReportFor(7, 2)).toEqual({ ok: false, error: expect.stringContaining("no earlier state") });
    h.prisma.$queryRaw.mockResolvedValue([]);
    expect(await undoReportFor(7, 2)).toEqual({ ok: false, error: expect.stringContaining("not one of your own") });
    expect(h.prisma.aiReport.update).not.toHaveBeenCalled();
  });

  it("is undone through the assistant, for the person's own alone", async () => {
    const own = { id: 2, userId: 7, name: "Daily Production Report", about: "", shared: false, updatedAt: new Date(), user: { name: "Sara" }, spec: { sheets: [{ sheet: "daily_log" }], layout: "# Daily" } };
    h.prisma.aiReport.findFirst.mockResolvedValue(own);
    h.prisma.$queryRaw.mockResolvedValue([{ id: 2 }]);
    h.prisma.aiReportVersion.findFirst.mockResolvedValue(kept);
    h.prisma.aiReport.findMany.mockResolvedValue([]);
    h.prisma.aiReportVersion.count.mockResolvedValue(0);
    expect(await undoReportChangeTool.run({ reportId: 2 }, ctx)).toMatchObject({ ok: true, text: expect.stringContaining("back as it was saved then") });
    h.prisma.aiReport.findFirst.mockResolvedValue({ ...own, userId: 9, user: { name: "Omar" } });
    expect(await undoReportChangeTool.run({ reportId: 2 }, ctx)).toEqual({ ok: false, text: "Report #2 is not one of the person's own." });
  });
});

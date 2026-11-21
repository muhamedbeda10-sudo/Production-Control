import { beforeEach, describe, expect, it, vi } from "vitest";

// Saved reports through the assistant: a report kept under a name with its
// sheets checked as make_excel checks them, listed with the shared ones, run
// as one file for the period read against today — with the report's
// instruction handed back — and deleted by its owner alone.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const report = {
    id: 3, userId: 7, name: "Monthly material", about: "nesting vs used", shared: false,
    spec: { sheets: [{ sheet: "daily_log", tab: "Log", line: "TR" }, { sheet: "consumables_limits", tab: "Stock" }], period: "lastMonth", style: { title: "Material" }, instruction: "Summary in Arabic, a chart per department." },
    updatedAt: new Date("2026-10-20T08:00:00Z"), user: { name: "Sara" },
  };
  return {
    prisma: { aiReport: { findMany: fn(), findFirst: fn(), create: fn(), update: fn(), deleteMany: fn(), updateMany: fn() }, aiReportForm: { findFirst: fn(), count: fn(), upsert: fn(), deleteMany: fn() }, aiReportVersion: { create: fn() }, aiFile: { findUnique: fn() }, $transaction: fn(), $executeRaw: fn() },
    makeWorkbook: fn(),
    report,
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/ai/tools/sheets", async (orig) => ({ ...(await orig<typeof import("@/lib/server/ai/tools/sheets")>()), makeWorkbook: h.makeWorkbook }));

import type { User } from "@prisma/client";
import { checkToolInput } from "@/lib/server/ai/tools";
import ExcelJS from "exceljs";
import { deleteReportTool, getReportTool, listReportIdeasTool, listReportsTool, runReportTool, saveReportTool } from "@/lib/server/ai/tools/reports";
import { lookFor, sheetProblem, sheetScreen, type Input as SheetInput } from "@/lib/server/ai/tools/sheets";
import { copyReportFor, keepReportIdeaFor, reportDetailsFor, reportFormFor, shareReportFor, updateReportHeadFor } from "@/lib/server/ai/reports";
import { REPORT_IDEAS } from "@/lib/domain/reportIdeas";
import { TRACKER_LV_TAB } from "@/lib/domain/tabs";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-11-03T08:00:00Z"), todayISO: "2026-11-03", conversationId: 3, automationId: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.aiReport.findMany.mockResolvedValue([h.report]);
  h.prisma.aiReport.findFirst.mockImplementation(async ({ where }: { where: { id: number } }) => (await h.prisma.aiReport.findMany()).find((r: { id: number }) => r.id === where.id) ?? null);
  h.prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(h.prisma));
  h.prisma.aiReport.create.mockImplementation(async ({ data }: { data: { name: string } }) => ({ id: 4, name: data.name }));
  h.prisma.aiReport.update.mockImplementation(async ({ where, data }: { where: { id: number }; data: { name: string } }) => ({ id: where.id, name: data.name }));
  h.prisma.aiReport.deleteMany.mockResolvedValue({ count: 1 });
  h.prisma.aiReport.updateMany.mockResolvedValue({ count: 1 });
  h.prisma.aiReportForm.count.mockResolvedValue(0);
  h.prisma.aiReportForm.findFirst.mockResolvedValue(null);
  h.prisma.aiReportForm.upsert.mockResolvedValue({});
  h.prisma.aiReportForm.deleteMany.mockResolvedValue({ count: 0 });
  h.makeWorkbook.mockResolvedValue({ ok: true, text: JSON.stringify({ file: "monthly-material.xlsx", rows: 9, download: "/api/ai/files/42", pdf: "/api/ai/files/42/pdf" }), links: [], fileId: 42 });
});

describe("save_report", () => {
  it("checks each sheet as make_excel does, then keeps the report for the person", async () => {
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "query" }] })).toEqual({ ok: false, error: expect.stringContaining("Sheet 1: A query sheet needs") });
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "plan_tracker", q: "a" }] })).toEqual({ ok: false, error: expect.stringContaining("does not take q") });
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "plan_tracker" }], period: "lastYear" })).toMatchObject({ ok: false });
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "plan_tracker" }], style: { theme: "pink" } })).toMatchObject({ ok: false });
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "attached", file: 2 }] })).toEqual({ ok: false, error: expect.stringContaining("attached file") });
    h.prisma.aiReport.findMany.mockResolvedValue([]);
    expect(await saveReportTool.run({ name: "Welding pack", sheets: [{ sheet: "consumables_limits" }], shared: true }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("Only an admin") });
    const r = await saveReportTool.run({ name: " Welding pack ", about: "Thursday", sheets: [{ sheet: "daily_log", tab: "Log", dept: "Welding" }], period: "lastWeek", instruction: "In Arabic.", shared: true }, ctxOf({ user: user({ isAdmin: true }) }));
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('Saved report #4 "Welding pack" (excel file), shared') });
    expect(h.prisma.aiReport.create.mock.calls[0][0].data).toEqual({
      userId: 7, name: "Welding pack", about: "Thursday", shared: true,
      spec: { sheets: [{ sheet: "daily_log", tab: "Log", dept: "Welding" }], period: "lastWeek", instruction: "In Arabic." },
    });
  });

  it("refuses a second report of the same name, rewrites one by its id, and only the person's own", async () => {
    expect(await saveReportTool.run({ name: "monthly  MATERIAL", sheets: [{ sheet: "consumables_limits" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining('already have a report called "Monthly material" (#3)') });
    expect(await saveReportTool.run({ id: 3, name: "Monthly material v2", sheets: [{ sheet: "consumables_limits" }] }, ctxOf())).toMatchObject({ ok: true, text: expect.stringContaining("#3") });
    expect(h.prisma.aiReport.update.mock.calls[0][0]).toMatchObject({ where: { id: 3 }, data: { name: "Monthly material v2", spec: { sheets: [{ sheet: "consumables_limits" }] } } });
    // what it was is kept under what the assistant changed, to be put back
    expect(h.prisma.aiReportVersion.create.mock.calls[0][0].data).toMatchObject({ reportId: 3, name: "Monthly material", note: "Changed by the assistant: sheets" });
    expect(await saveReportTool.run({ id: 9, name: "Theirs", sheets: [{ sheet: "consumables_limits" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("not yours") });
  });
});

describe("list_reports and run_report", () => {
  it("lists the person's own and the shared ones, with their sheets", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([h.report, { ...h.report, id: 5, userId: 2, name: "Plant pack", shared: true, user: { name: "Omar" } }]);
    const r = await listReportsTool.run({}, ctxOf());
    expect(JSON.parse(r.text)).toEqual([
      { id: 3, name: "Monthly material", about: "nesting vs used", makes: "Excel file", sheets: ["Log (daily_log)", "Stock (consumables_limits)"], period: "lastMonth", owner: "mine", shared: false },
      { id: 5, name: "Plant pack", about: "nesting vs used", makes: "Excel file", sheets: ["Log (daily_log)", "Stock (consumables_limits)"], period: "lastMonth", owner: "Omar", shared: true },
    ]);
    expect(h.prisma.aiReport.findMany.mock.calls[0][0].where).toEqual({ OR: [{ userId: 7 }, { shared: true }] });
    // the chat's tile reads the names alone
    const { quickReportsOf } = await import("@/lib/server/ai/reports");
    expect(await quickReportsOf(7)).toEqual([{ id: 3, name: "Monthly material" }, { id: 5, name: "Plant pack" }]);
    expect(h.prisma.aiReport.findMany.mock.calls.at(-1)![0]).toEqual({ where: { OR: [{ userId: 7 }, { shared: true }] }, select: { id: true, name: true, userId: true } });
  });

  it("makes the report's file for its period read against today, and hands back its instruction", async () => {
    const r = await runReportTool.run({ name: "monthly material" }, ctxOf());
    expect(r).toMatchObject({ ok: true, fileId: 42 });
    expect(JSON.parse(r.text)).toMatchObject({ report: "Monthly material", id: 3, period: "2026-10-01 – 2026-10-31", instruction: "Summary in Arabic, a chart per department.", file: "monthly-material.xlsx" });
    expect(h.makeWorkbook).toHaveBeenCalledWith({
      name: "Monthly material",
      style: { title: "Material" },
      sheets: [{ sheet: "daily_log", tab: "Log", line: "TR", from: "2026-10-01", to: "2026-10-31" }, { sheet: "consumables_limits", tab: "Stock" }],
    }, expect.objectContaining({ todayISO: "2026-11-03" }));
    // a period given now, or exact dates, replace the saved one
    await runReportTool.run({ id: 3, period: "last7" }, ctxOf());
    expect(h.makeWorkbook.mock.calls[1][0].sheets[0]).toMatchObject({ from: "2026-10-28", to: "2026-11-03" });
    await runReportTool.run({ id: 3, from: "2026-09-01", to: "2026-09-15" }, ctxOf());
    expect(h.makeWorkbook.mock.calls[2][0].sheets[0]).toMatchObject({ from: "2026-09-01", to: "2026-09-15" });
    // a report saved without a period, run without one: each sheet reads as it fixes it
    h.prisma.aiReport.findMany.mockResolvedValue([{ ...h.report, spec: { sheets: [{ sheet: "consumables_limits" }] } }]);
    const open = await runReportTool.run({ id: 3 }, ctxOf());
    expect(JSON.parse(open.text)).toMatchObject({ period: "as each sheet fixes it" });
    expect(h.makeWorkbook.mock.calls[3][0].sheets).toEqual([{ sheet: "consumables_limits" }]);
    expect(checkToolInput(runReportTool, { id: 3, period: "last7", from: "2026-09-01" })).toMatchObject({ ok: false });
    expect(checkToolInput(runReportTool, {})).toMatchObject({ ok: false });
  });

  it("names a report it cannot find, and passes make_excel's refusal on", async () => {
    expect(await runReportTool.run({ name: "nothing" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining('No saved report is called "nothing"') });
    h.makeWorkbook.mockResolvedValue({ ok: false, text: "That screen is not opened for this person, so its sheet cannot be made for them." });
    expect(await runReportTool.run({ id: 3 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("not opened") });
  });
});

describe("a model file's look", () => {
  /** A model workbook attached in the chat: a blue header, a framed row. */
  async function model() {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Plan");
    ws.getRow(1).values = ["SOI", "Qty"];
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF203864" } };
    ws.getRow(2).values = ["S-1", 4];
    const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
    return { id: 12, userId: 7, conversationId: 3, name: "atc-plan.xlsx", kind: "excel", size: data.length, data };
  }

  it("is kept alone under a name as a format, used by make_excel's like, and stays with a report rewritten by its id", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([]);
    h.prisma.aiFile.findUnique.mockResolvedValue(await model());
    expect(checkToolInput(saveReportTool, { name: "ATC plan" })).toEqual({ ok: false, error: expect.stringContaining("for a format alone, the model workbook (like)") });
    const r = await saveReportTool.run({ name: "ATC plan", like: { file: 12 } }, ctxOf());
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('Saved the format #4 "ATC plan": the look of "atc-plan.xlsx" — its headings, in order: SOI, Qty') });
    const spec = h.prisma.aiReport.create.mock.calls[0][0].data.spec;
    expect(spec).toMatchObject({ sheets: [], style: { look: { from: "atc-plan.xlsx", headerRow: 1, columns: [{ name: "SOI", header: { fill: "FF203864" } }, { name: "Qty" }] } } });

    // kept: listed as a format, never "run", and its look found by name
    const kept = { ...h.report, id: 4, name: "ATC plan", spec };
    h.prisma.aiReport.findMany.mockResolvedValue([kept]);
    expect(JSON.parse((await listReportsTool.run({}, ctxOf())).text)[0]).toMatchObject({ makes: "Excel format (a look for other files)", look: expect.stringContaining("like {report}") });
    expect(JSON.parse((await runReportTool.run({ name: "atc plan" }, ctxOf())).text).note).toContain('like {report: "ATC plan"}');
    expect(h.makeWorkbook).not.toHaveBeenCalled();
    expect(await lookFor({ report: "atc plan" }, ctxOf())).toMatchObject({ from: "atc-plan.xlsx" });
    expect(await lookFor({ report: "nope" }, ctxOf())).toEqual({ error: expect.stringContaining("No saved report or format") });

    // rewritten with sheets and no new model: the look it has stays
    await saveReportTool.run({ id: 4, name: "ATC plan", sheets: [{ sheet: "consumables_limits" }] }, ctxOf());
    expect(h.prisma.aiReport.update.mock.calls[0][0].data.spec).toMatchObject({ sheets: [{ sheet: "consumables_limits" }], style: { look: { from: "atc-plan.xlsx" } } });
  });

  it("is not kept with a query that reads an attached file — the file is the chat's alone", () => {
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "query", sql: "SELECT 1", files: [{ file: 2 }] }] })).toEqual({ ok: false, error: expect.stringContaining("cannot read an attached file") });
  });
});

describe("delete_report", () => {
  it("deletes the person's own report alone", async () => {
    expect(await deleteReportTool.run({ id: 3 }, ctxOf())).toEqual({ ok: true, text: "Deleted report #3.", changed: "reports" });
    expect(h.prisma.aiReport.deleteMany).toHaveBeenCalledWith({ where: { id: 3, userId: 7 } });
    h.prisma.aiReport.deleteMany.mockResolvedValue({ count: 0 });
    expect(await deleteReportTool.run({ id: 5 }, ctxOf())).toMatchObject({ ok: false });
  });
});

describe("get_report and a change in part", () => {
  it("reads a report whole, as save_report takes it", async () => {
    const r = await getReportTool.run({ name: "monthly material" }, ctxOf());
    expect(JSON.parse(r.text)).toEqual({
      id: 3, name: "Monthly material", about: "nesting vs used", makes: "Excel file", owner: "mine", shared: false,
      change: expect.stringContaining("only the parts that change"),
      spec: h.report.spec,
    });
    expect(checkToolInput(getReportTool, {})).toMatchObject({ ok: false });
    expect(await getReportTool.run({ id: 9 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("no saved report #9") });
    // another person's shared report is read, never rewritten
    // Omar's, shared: among the ones the person may run, not among their own
    h.prisma.aiReport.findMany.mockImplementation(async (q?: { where?: { userId?: number } }) => (q?.where?.userId === 7 ? [] : [{ ...h.report, userId: 2, shared: true, user: { name: "Omar" } }]));
    expect(JSON.parse((await getReportTool.run({ id: 3 }, ctxOf())).text)).toMatchObject({ owner: "Omar", change: expect.stringContaining("copy") });
    // changed by its id: the person's own copy, the original left as it is
    const copy = await saveReportTool.run({ id: 3, name: "Monthly material", period: "lastWeek" }, ctxOf());
    expect(copy).toMatchObject({ ok: true, text: expect.stringContaining("a changed copy of Omar's shared report #3, which stays as it is") });
    expect(h.prisma.aiReport.update).not.toHaveBeenCalled();
    expect(h.prisma.aiReport.create.mock.calls[0][0].data).toEqual({ userId: 7, name: "Monthly material", about: "nesting vs used", spec: { ...h.report.spec, period: "lastWeek" } });
  });

  it("changes only the parts given by the id, and drops a part named to go", async () => {
    const r = await saveReportTool.run({ id: 3, name: "Monthly material", period: "lastWeek" }, ctxOf());
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining("as changed — it now keeps: 2 sheets (Log, Stock), the period last week, an instruction") });
    expect(h.prisma.aiReport.update.mock.calls[0][0]).toEqual({ where: { id: 3 }, data: { name: "Monthly material", about: "nesting vs used", spec: { ...h.report.spec, period: "lastWeek" } } });

    await saveReportTool.run({ id: 3, name: "Monthly material", about: "weekly now", layout: "# Material\n## Used", remove: ["instruction", "period"] }, ctxOf());
    expect(h.prisma.aiReport.update.mock.calls[1][0].data).toEqual({ name: "Monthly material", about: "weekly now", spec: { sheets: h.report.spec.sheets, style: { title: "Material" }, layout: "# Material\n## Used" } });

    // a report kept in a way that cannot be read is replaced by what is given, not refused as someone else's
    h.prisma.aiReport.findMany.mockResolvedValue([{ ...h.report, spec: { sheets: "broken" } }]);
    expect(await saveReportTool.run({ id: 3, name: "Monthly material", sheets: [{ sheet: "consumables_limits" }] }, ctxOf())).toMatchObject({ ok: true });
    expect(h.prisma.aiReport.update.mock.calls[2][0].data.spec).toEqual({ sheets: [{ sheet: "consumables_limits" }] });
    expect(await updateReportHeadFor(7, 3, { name: "Monthly material" })).toEqual({ ok: false, error: expect.stringContaining("cannot be read as it is kept") });
    h.prisma.aiReport.findMany.mockResolvedValue([h.report]);

    // nothing left to make: refused, the report stays
    expect(await saveReportTool.run({ id: 3, name: "Monthly material", remove: ["sheets"] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("needs its sheets") });
    expect(checkToolInput(saveReportTool, { name: "x", sheets: [{ sheet: "consumables_limits" }], remove: ["layout"] })).toEqual({ ok: false, error: expect.stringContaining("give the report's id") });
    expect(checkToolInput(saveReportTool, { id: 3, name: "x", remove: ["everything"] })).toMatchObject({ ok: false });
  });
});

describe("the ready-made reports", () => {
  it("are each a file make_excel can make, from screens they name", () => {
    for (const idea of REPORT_IDEAS) {
      for (const s of idea.spec.sheets) {
        expect(sheetProblem(s as SheetInput), `${idea.key}: ${s.sheet}`).toBeNull();
        const screen = sheetScreen(s.sheet)!;
        expect(screen.admin, `${idea.key}: ${s.sheet}`).toBe(false);
        expect(idea.tabs, `${idea.key}: ${s.sheet}`).toContain(screen.tab);
        // the LV line's Plan Tracker is a screen of its own
        if (s.sheet === "plan_tracker" && s.line === "LV") expect(idea.tabs, idea.key).toContain(TRACKER_LV_TAB);
      }
      expect(checkToolInput(saveReportTool, { name: idea.name, idea: idea.key })).toMatchObject({ ok: true });
    }
    expect(sheetScreen("nope")).toBeNull();
  });

  it("are listed for the person less the ones they keep, and kept by their key", async () => {
    const all = JSON.parse((await listReportIdeasTool.run({}, ctxOf())).text);
    expect(all).toHaveLength(REPORT_IDEAS.length);
    expect(all[0]).toEqual({ key: "daily-production-pack", name: "Daily production pack", holds: expect.any(String), group: "Production", makes: "Excel file", period: "yesterday", sheets: ["Log TR", "Log LV", "Machine stops", "Attendance"] });
    // a closed screen and a report already kept are left out
    h.prisma.aiReport.findMany.mockResolvedValue([{ ...h.report, name: "Plan status pack" }]);
    const some = JSON.parse((await listReportIdeasTool.run({}, ctxOf({ hidden: new Set(["shifts", "closeout"]) }))).text).map((i: { key: string }) => i.key);
    expect(some).toEqual(["monthly-material-report", "monthly-consumables-review"]);

    h.prisma.aiReport.findMany.mockResolvedValue([]);
    const kept = await saveReportTool.run({ name: "Weekly close-out", idea: "weekly-closeout-close-out", period: "last7" }, ctxOf());
    expect(kept).toMatchObject({ ok: true, text: expect.stringContaining('Saved report #4 "Weekly close-out" (excel file)') });
    const idea = REPORT_IDEAS.find((i) => i.key === "weekly-closeout-close-out")!;
    expect(h.prisma.aiReport.create.mock.calls[0][0].data).toEqual({ userId: 7, name: "Weekly close-out", about: idea.about, spec: { ...idea.spec, period: "last7" } });
    expect(await saveReportTool.run({ name: "x", idea: "nope" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("no ready-made report") });
    expect(await saveReportTool.run({ name: "x", idea: "monthly-consumables-review" }, ctxOf({ hidden: new Set(["consumables"]) }))).toEqual({ ok: false, text: expect.stringContaining("not opened") });
    expect(await saveReportTool.run({ name: "x", idea: "weekly-closeout-close-out" }, ctxOf({ hidden: new Set(["closeout"]) }))).toEqual({ ok: false, text: expect.stringContaining("not opened") });
    expect(checkToolInput(saveReportTool, { id: 3, name: "x", idea: "monthly-consumables-review" })).toMatchObject({ ok: false });
  });
});

describe("the Reports pane's store", () => {
  it("reads each report with what it keeps, the person's own first", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([{ ...h.report, id: 5, userId: 2, name: "Plant pack", shared: true, user: { name: "Omar" }, spec: { sheets: [], layout: "# Plant" } }, h.report]);
    expect(await reportDetailsFor(7)).toMatchObject([
      { id: 3, mine: true, kind: "file", layout: "", instruction: "Summary in Arabic, a chart per department.", period: "lastMonth" },
      { id: 5, mine: false, kind: "written", layout: "# Plant", ownerName: "Omar", shared: true },
    ]);
  });

  it("renames a report and sets its period, the rest of it kept — the person's own alone", async () => {
    expect(await updateReportHeadFor(7, 3, { name: " Material — monthly ", about: "", period: null })).toEqual({ ok: true, id: 3, name: "Material — monthly" });
    const rest: Record<string, unknown> = { ...h.report.spec };
    delete rest.period;
    expect(h.prisma.aiReport.update.mock.calls[0][0]).toEqual({ where: { id: 3 }, data: { name: "Material — monthly", about: "", spec: rest } });
    // the report as it was goes to its history first, to be put back
    expect(h.prisma.aiReportVersion.create).toHaveBeenCalledWith({ data: { reportId: 3, name: h.report.name, about: h.report.about, spec: h.report.spec, note: "Name, description or period changed" } });
    const sql = h.prisma.$executeRaw.mock.calls.map((c: unknown[]) => (c[0] as string[]).join("?"));
    // the row locked first, so a change made at the same time starts from this one
    expect(sql[0]).toContain("FOR UPDATE");
    expect(sql.some((q: string) => q.includes('DELETE FROM "AiReportVersion"'))).toBe(true);
    // what it is for stays when it is left out
    await updateReportHeadFor(7, 3, { name: "Monthly material", period: "last30" });
    expect(h.prisma.aiReport.update.mock.calls[1][0].data).toEqual({ name: "Monthly material", about: "nesting vs used", spec: { ...h.report.spec, period: "last30" } });
    // the period left alone when none is given
    await updateReportHeadFor(7, 3, { name: "Monthly material" });
    expect(h.prisma.aiReport.update.mock.calls[2][0].data.spec).toEqual(h.report.spec);

    expect(await updateReportHeadFor(7, 9, { name: "x" })).toEqual({ ok: false, error: expect.stringContaining("not yours") });
    expect(await updateReportHeadFor(7, 3, { name: " " })).toEqual({ ok: false, error: expect.stringContaining("name") });
    h.prisma.aiReport.findMany.mockResolvedValue([h.report, { ...h.report, id: 6, name: "Welding pack" }]);
    expect(await updateReportHeadFor(7, 3, { name: "welding  PACK" })).toEqual({ ok: false, error: expect.stringContaining('already have a report called "Welding pack" (#6)') });
    // a save that changes nothing keeps nothing to undo
    h.prisma.aiReportVersion.create.mockClear();
    h.prisma.aiReport.findMany.mockResolvedValue([h.report]);
    h.prisma.aiReport.findFirst.mockResolvedValue(h.report);
    await updateReportHeadFor(7, 3, { name: h.report.name, about: h.report.about });
    expect(h.prisma.aiReportVersion.create).not.toHaveBeenCalled();
  });

  it("shares the person's own report, copies one they may run and keeps a ready-made one — under a free name", async () => {
    expect(await shareReportFor(7, 3, true)).toBe(true);
    expect(h.prisma.aiReport.updateMany).toHaveBeenCalledWith({ where: { id: 3, userId: 7 }, data: { shared: true } });
    h.prisma.aiReport.updateMany.mockResolvedValue({ count: 0 });
    expect(await shareReportFor(7, 5, true)).toBe(false);

    // a copy of their own report takes the next free name, unshared
    expect(await copyReportFor(7, 3)).toEqual({ ok: true, id: 4, name: "Monthly material (2)" });
    expect(h.prisma.aiReport.create.mock.calls[0][0].data).toEqual({ userId: 7, name: "Monthly material (2)", about: "nesting vs used", spec: h.report.spec });
    expect(await copyReportFor(7, 9)).toEqual({ ok: false, error: expect.stringContaining("no saved report #9") });

    const idea = REPORT_IDEAS[0];
    expect(await keepReportIdeaFor(7, idea)).toEqual({ ok: true, id: 4, name: idea.name });
    expect(h.prisma.aiReport.create.mock.calls[1][0].data).toEqual({ userId: 7, name: idea.name, about: idea.about, spec: idea.spec });

    // at the limit nothing more is kept
    h.prisma.aiReport.findMany.mockResolvedValue(Array.from({ length: 40 }, (_, n) => ({ ...h.report, id: n + 1, name: `R${n}` })));
    expect(await keepReportIdeaFor(7, idea)).toEqual({ ok: false, error: expect.stringContaining("40 saved reports") });
  });
});

describe("a form kept with a report", () => {
  /** The person's own form, attached in the chat: a label, a framed box for the day. */
  async function attached(o: Record<string, unknown> = {}) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Daily");
    ws.getCell("A1").value = "DAILY REPORT";
    ws.getCell("A2").value = "Date";
    ws.getCell("B2").border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
    const data = new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
    return { id: 12, userId: 7, conversationId: 3, name: "Daily_Report.xlsx", kind: "excel", size: data.length, data, ...o };
  }
  const map = "Daily!B2: the day (YYYY-MM-DD). Daily!A5:D14: output by department — get_production for the day.";

  it("is saved from the workbook attached in the chat, with its filling map, and is not a report of sheets", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([]);
    const file = await attached();
    h.prisma.aiFile.findUnique.mockResolvedValue(file);
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 }, sheets: [{ sheet: "daily_log" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("takes no sheets") });
    expect(h.prisma.aiReport.create).not.toHaveBeenCalled();
    expect(checkToolInput(saveReportTool, { name: "Daily form", form: { file: 12 }, idea: "plan-status-pack" })).toMatchObject({ ok: false });
    const r = await saveReportTool.run({ name: "Daily form", about: "The office's daily sheet", form: { file: 12 }, layout: map, period: "yesterday" }, ctxOf());
    expect(r).toMatchObject({ ok: true, changed: "reports", text: expect.stringContaining('Saved the form #4 "Daily form": the workbook "Daily_Report.xlsx" is kept with it, with its filling map, filled for yesterday') });
    expect(h.prisma.aiReport.create.mock.calls[0][0].data).toEqual({ userId: 7, name: "Daily form", about: "The office's daily sheet", spec: { sheets: [], period: "yesterday", layout: map, form: { name: "Daily_Report.xlsx" } } });
    // the workbook's bytes, as attached, in a row of their own
    const form = h.prisma.aiReportForm.upsert.mock.calls[0][0];
    expect(form).toMatchObject({ where: { reportId: 4 }, create: { reportId: 4, name: "Daily_Report.xlsx", size: file.size }, update: { name: "Daily_Report.xlsx", size: file.size } });
    expect(Buffer.from(form.create.data).equals(Buffer.from(file.data))).toBe(true);
    // saved with no map: said, so the next run is not left to guess
    expect(await saveReportTool.run({ name: "Bare form", form: { file: 12 } }, ctxOf())).toMatchObject({ ok: true, text: expect.stringContaining("It has NO filling map") });
  });

  it("is refused when it is not a workbook that can be filled, not in this chat, or one form too many", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([]);
    h.prisma.aiFile.findUnique.mockResolvedValue(await attached({ name: "sheet.csv", kind: "csv" }));
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("only an Excel workbook (.xlsx) keeps a form") });
    // an .xlsx that does not open as a workbook
    h.prisma.aiFile.findUnique.mockResolvedValue(await attached({ data: new Uint8Array([1, 2, 3]), size: 3 }));
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("could not be opened as a workbook") });
    // a macro workbook is filled in a chat, never kept
    h.prisma.aiFile.findUnique.mockResolvedValue(await attached({ name: "Daily_Report.xlsm" }));
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("only an .xlsx is") });
    h.prisma.aiFile.findUnique.mockResolvedValue(await attached({ conversationId: 9 }));
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("No file #12 in this chat") });
    h.prisma.aiFile.findUnique.mockResolvedValue(await attached());
    h.prisma.aiReportForm.count.mockResolvedValue(10);
    expect(await saveReportTool.run({ name: "Daily form", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("10 saved forms") });
    expect(h.prisma.aiReportForm.count).toHaveBeenCalledWith({ where: { report: { userId: 7 } } });
    expect(h.prisma.aiReport.create).not.toHaveBeenCalled();
    expect(h.prisma.aiReportForm.upsert).not.toHaveBeenCalled();
  });

  const kept = { ...h.report, id: 6, name: "Daily form", about: "The office's daily sheet", spec: { sheets: [], period: "yesterday", layout: map, form: { name: "Daily_Report.xlsx" } } };

  it("stays with its report through a change in part, and is replaced by a new workbook", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([kept]);
    const r = await saveReportTool.run({ id: 6, name: "Daily form", period: "today" }, ctxOf());
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('it now keeps: the form "Daily_Report.xlsx", its filling map, the period today') });
    expect(h.prisma.aiReport.update.mock.calls[0][0].data.spec).toEqual({ ...kept.spec, period: "today" });
    expect(h.prisma.aiReportForm.upsert).not.toHaveBeenCalled();
    expect(h.prisma.aiReportForm.deleteMany).not.toHaveBeenCalled();
    // the pane's rename keeps it too
    await updateReportHeadFor(7, 6, { name: "Daily office form" });
    expect(h.prisma.aiReport.update.mock.calls[1][0].data.spec).toEqual(kept.spec);
    expect(h.prisma.aiReportForm.deleteMany).not.toHaveBeenCalled();

    // a new workbook for the same report: its bytes replace the old ones, and it counts as no new form
    const file = await attached({ name: "Daily_Report_v2.xlsx" });
    h.prisma.aiFile.findUnique.mockResolvedValue(file);
    h.prisma.aiReportForm.count.mockResolvedValue(10);
    expect(await saveReportTool.run({ id: 6, name: "Daily form", form: { file: 12 } }, ctxOf())).toMatchObject({ ok: true });
    expect(h.prisma.aiReport.update.mock.calls[2][0].data.spec).toEqual({ ...kept.spec, form: { name: "Daily_Report_v2.xlsx" } });
    expect(h.prisma.aiReportForm.upsert.mock.calls[0][0]).toMatchObject({ where: { reportId: 6 }, update: { name: "Daily_Report_v2.xlsx", size: file.size } });
    // the workbook it replaces goes to the form's history first, to be put back, and the form counts the change
    const kept1 = h.prisma.$executeRaw.mock.calls.find((c: unknown[]) => (c[0] as string[]).join("?").includes('INSERT INTO "AiReportFormVersion"'));
    expect(kept1?.slice(1)).toEqual(["Replaced by Daily_Report_v2.xlsx", kept.spec.layout ?? "", 6]);
    expect(h.prisma.aiReportForm.upsert.mock.calls[0][0].update.rev).toEqual({ increment: 1 });

    // a form takes no sheets, and a report of sheets takes no form: neither would ever be made beside the other
    expect(await saveReportTool.run({ id: 6, name: "Daily form", sheets: [{ sheet: "daily_log" }] }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("takes no sheets") });
    h.prisma.aiReport.findMany.mockResolvedValue([h.report]);
    expect(await saveReportTool.run({ id: 3, name: "Monthly material", form: { file: 12 } }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("takes no sheets") });
    expect(h.prisma.aiReport.update).toHaveBeenCalledTimes(3);
  });

  it("is listed as a form and run by filling the kept workbook, never made from sheets", async () => {
    h.prisma.aiReport.findMany.mockResolvedValue([kept]);
    expect(JSON.parse((await listReportsTool.run({}, ctxOf())).text)[0]).toMatchObject({ id: 6, makes: "Excel form (filled in)", form: "Daily_Report.xlsx", period: "yesterday" });
    // read whole: the workbook is named apart, never as save_report's form
    const whole = JSON.parse((await getReportTool.run({ id: 6 }, ctxOf())).text);
    expect(whole.spec).toEqual({ sheets: [], period: "yesterday", layout: map });
    expect(whole.keepsForm).toContain('"Daily_Report.xlsx"');
    const r = await runReportTool.run({ id: 6 }, ctxOf({ conversationId: null, automationId: 5 }));
    expect(JSON.parse(r.text)).toEqual({
      report: "Daily form", id: 6, makes: "Excel form (filled in)", form: "Daily_Report.xlsx", period: "2026-11-02 – 2026-11-02", fillingMap: map,
      how: expect.stringContaining("fill_excel with reportId 6"), instruction: expect.any(String),
    });
    expect(h.makeWorkbook).not.toHaveBeenCalled();
  });

  it("is read back for whoever may run the report, and copied with it in the database", async () => {
    const data = new Uint8Array([1, 2, 3]);
    h.prisma.aiReport.findFirst.mockResolvedValue({ name: "Daily form", form: { name: "Daily_Report.xlsx", size: 3, data } });
    expect(await reportFormFor(7, 6)).toEqual({ name: "Daily_Report.xlsx", kind: "excel", size: 3, data });
    // one read, of a report the person may run: their own, or shared
    expect(h.prisma.aiReport.findFirst).toHaveBeenCalledWith({ where: { id: 6, OR: [{ userId: 7 }, { shared: true }] }, select: { name: true, form: { select: { name: true, size: true, data: true } } } });
    h.prisma.aiReport.findFirst.mockResolvedValue(null);
    expect(await reportFormFor(7, 9)).toEqual({ error: expect.stringContaining("no saved report #9") });
    h.prisma.aiReport.findFirst.mockResolvedValue({ name: "Monthly material", form: null });
    expect(await reportFormFor(7, 3)).toEqual({ error: expect.stringContaining("keeps no form") });

    // a copy takes the workbook with it — copied row to row, its bytes never read
    h.prisma.aiReport.findFirst.mockImplementation(async ({ where }: { where: { id: number } }) => (await h.prisma.aiReport.findMany()).find((r: { id: number }) => r.id === where.id) ?? null);
    h.prisma.aiReport.findMany.mockResolvedValue([kept]);
    h.prisma.aiReportForm.findFirst.mockResolvedValue({ reportId: 6, name: "Daily_Report.xlsx" });
    expect(await copyReportFor(7, 6)).toEqual({ ok: true, id: 4, name: "Daily form (2)" });
    expect(h.prisma.aiReportForm.findFirst).toHaveBeenCalledWith({ where: { reportId: 6, report: { OR: [{ userId: 7 }, { shared: true }] } }, select: { reportId: true, name: true } });
    expect(h.prisma.aiReport.create.mock.calls[0][0].data.spec).toEqual(kept.spec);
    const [sql, to, from] = h.prisma.$executeRaw.mock.calls[0];
    expect(sql.join("?")).toContain('INSERT INTO "AiReportForm"');
    expect([to, from]).toEqual([4, 6]);
    expect(h.prisma.aiReportForm.upsert).not.toHaveBeenCalled();
    // the workbook gone: the copy is refused rather than kept without it
    h.prisma.aiReportForm.findFirst.mockResolvedValue(null);
    expect(await copyReportFor(7, 6)).toEqual({ ok: false, error: expect.stringContaining("form is not kept any more") });
  });
});

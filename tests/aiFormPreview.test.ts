import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

// A kept form drawn for the Reports pane: the workbook read as it looks, by
// whoever may run the report that keeps it — and by no one else.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return { user: fn(), visible: fn(), view: fn(), fileFor: fn(), undoForm: fn(), undoReport: fn(), reportFor: fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.user, hiddenTabsOf: () => new Set() }));
vi.mock("@/lib/server/ai/access", () => ({ aiVisibleFor: h.visible }));
vi.mock("@/lib/server/ai/panel", () => ({}));
vi.mock("@/lib/server/ai/stores", () => ({}));
vi.mock("@/lib/server/ai/reports", () => ({ undoFormFor: h.undoForm, undoReportFor: h.undoReport, reportFor: h.reportFor }));
vi.mock("@/lib/server/ai/reportView", () => ({ reportView: h.view }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: async () => "TR" }));
vi.mock("@/lib/server/ai/fileAccess", () => ({ aiFileFor: h.fileFor }));

import { previewForm } from "@/lib/server/ai/formPreview";
import { loadFilePreview, loadReportView } from "@/app/ai/panel/actions";
import { undoReportChange } from "@/app/ai/reports/actions";
import { FORM_PREVIEW_LIMITS, type PreviewSheet } from "@/lib/domain/formPreview";

const thin = { style: "thin" as const, color: { argb: "FF1F2937" } };
const frame = { top: thin, bottom: thin, left: thin, right: thin };
/** 1×1 transparent PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** A form as an office keeps one: a merged title, a logo, a framed head row in a theme colour, a date to fill, a hidden helper column, a right-to-left sheet and a hidden one. */
async function form(build?: (wb: ExcelJS.Workbook) => void): Promise<{ name: string; data: Uint8Array }> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daily");
  ws.columns = [{ width: 6 }, { width: 28 }, { width: 14 }, { width: 10, hidden: true }, { width: 14 }];
  ws.mergeCells("B1:E2");
  ws.getCell("B1").value = "DAILY PRODUCTION REPORT";
  ws.getCell("B1").font = { bold: true, size: 18, color: { argb: "FF1A8150" } };
  ws.getCell("B1").alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 30;
  ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: "png" }), { tl: { col: 0, row: 0 }, ext: { width: 40, height: 30 } });
  ws.getCell("B4").value = "Date";
  ws.getCell("C4").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
  ws.getCell("C4").border = frame;
  ["#", "Item", "Target", "helper", "Share"].forEach((head, i) => {
    const c = ws.getCell(6, i + 1);
    c.value = head;
    c.fill = { type: "pattern", pattern: "solid", fgColor: { theme: 4 } };
    c.font = { bold: true, color: { theme: 0 } };
    c.border = frame;
  });
  ws.getCell("A7").value = 1;
  ws.getCell("B7").value = "Tanks";
  ws.getCell("C7").value = 1250;
  ws.getCell("C7").numFmt = "#,##0";
  ws.getCell("E7").value = { formula: "C7/1000", result: 0.25 };
  ws.getCell("E7").numFmt = "0%";
  ws.getRow(8).hidden = true;
  ws.getCell("B8").value = "hidden row";
  const ar = wb.addWorksheet("حضور", { views: [{ rightToLeft: true, showGridLines: false }] });
  ar.getCell("A1").value = "الاسم";
  wb.addWorksheet("Lists", { state: "hidden" }).getCell("A1").value = "Day";
  build?.(wb);
  return { name: "Daily form.xlsx", data: new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer) };
}

const styleOf = (s: PreviewSheet, text: string) => {
  const cell = s.cells.find((c) => c.text === text);
  return cell?.style === undefined ? undefined : s.styles[cell.style];
};

describe("a kept form as it looks", () => {
  it("draws the sheets that show, each with its cells, sizes and picture", async () => {
    const p = await previewForm(await form());
    if ("error" in p) throw new Error(p.error);
    expect(p.name).toBe("Daily form.xlsx");
    // the hidden sheet is left out
    expect(p.sheets.map((s) => s.name)).toEqual(["Daily", "حضور"]);
    expect(p.moreSheets).toBe(0);
    const s = p.sheets[0];
    // the hidden column and row are left out: four columns, six rows shown of seven
    expect(s.widths).toEqual([47, 201, 103, 103]);
    expect(s.heights).toHaveLength(7);
    expect(s.heights[0]).toBe(40);
    expect(s.cells.some((c) => c.text === "helper" || c.text === "hidden row")).toBe(false);
    // the title: one block over the columns shown, in its own font
    expect(s.cells.find((c) => c.text === "DAILY PRODUCTION REPORT")).toMatchObject({ row: 0, col: 1, rowSpan: 2, colSpan: 3 });
    expect(styleOf(s, "DAILY PRODUCTION REPORT")).toMatchObject({ bold: true, size: 18, ink: "#1A8150", align: "center", valign: "middle" });
    // a head in the theme's colour — the workbook's own theme (this writer's accent 1), not Office's default — white on it, framed
    expect(styleOf(s, "Item")).toMatchObject({ fill: "#4F81BD", ink: "#FFFFFF", bold: true, end: { w: 1, line: "solid", ink: "#1F2937" } });
    // a figure and a formula's kept result, each in its format
    expect(s.cells.some((c) => c.text === "1,250")).toBe(true);
    expect(s.cells.some((c) => c.text === "25%")).toBe(true);
    // the place to fill: its fill, no text
    expect(s.cells.find((c) => c.row === 3 && c.col === 2)).toMatchObject({ text: "" });
    expect(s.styles[s.cells.find((c) => c.row === 3 && c.col === 2)!.style!]).toMatchObject({ fill: "#FFF2CC" });
    expect(s.images).toHaveLength(1);
    expect(s.images[0]).toMatchObject({ x: 0, y: 0, width: 40, height: 30 });
    expect(s.images[0].src.startsWith("data:image/png;base64,")).toBe(true);
    expect(s.cut).toBe(false);
    // a right-to-left sheet with no grid
    expect(p.sheets[1]).toMatchObject({ rtl: true });
    expect(p.sheets[1].styles).toContainEqual({ end: null, bottom: null, top: null, start: null });
  });

  it("draws a white fill as a fill: the grid is hidden under it", async () => {
    const p = await previewForm(await form((wb) => {
      const ws = wb.addWorksheet("Paper");
      for (const ref of ["A1", "B1", "A2", "B2"]) ws.getCell(ref).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      ws.getCell("A1").value = "Remarks";
    }));
    if ("error" in p) throw new Error(p.error);
    const paper = p.sheets.find((s) => s.name === "Paper")!;
    expect(styleOf(paper, "Remarks")).toMatchObject({ fill: "#FFFFFF", end: null, bottom: null });
  });

  it("shows a merged block whose first cell is hidden", async () => {
    const p = await previewForm(await form((wb) => {
      const ws = wb.addWorksheet("Folded");
      ws.columns = [{ width: 8, hidden: true }, { width: 10 }, { width: 10 }];
      ws.mergeCells("A1:C1");
      ws.getCell("A1").value = "WEEKLY PLAN";
      ws.getCell("A1").font = { bold: true };
      ws.getCell("A2").value = "helper";
      ws.getCell("C2").value = "Shift";
    }));
    if ("error" in p) throw new Error(p.error);
    const folded = p.sheets.find((s) => s.name === "Folded")!;
    expect(folded.widths).toEqual([75, 75]);
    expect(folded.cells.find((c) => c.text === "WEEKLY PLAN")).toMatchObject({ row: 0, col: 0, colSpan: 2 });
    expect(styleOf(folded, "WEEKLY PLAN")).toMatchObject({ bold: true });
    expect(folded.cells.some((c) => c.text === "helper")).toBe(false);
  });

  it("draws the first rows of a long sheet, and says it is cut", async () => {
    const p = await previewForm(await form((wb) => {
      const ws = wb.addWorksheet("Long");
      for (let r = 1; r <= FORM_PREVIEW_LIMITS.rows + 20; r++) ws.getCell(r, 1).value = `row ${r}`;
    }));
    if ("error" in p) throw new Error(p.error);
    const long = p.sheets.find((s) => s.name === "Long")!;
    expect(long.heights).toHaveLength(FORM_PREVIEW_LIMITS.rows);
    expect(long.cut).toBe(true);
  });

  it("says a file that is no workbook cannot be shown", async () => {
    expect(await previewForm({ name: "broken.xlsx", data: new Uint8Array([1, 2, 3]) })).toEqual({ error: expect.stringContaining("could not be opened") });
  });
});

describe("a report's look on the Reports pane", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.user.mockResolvedValue({ id: 7, name: "Sara" });
    h.visible.mockResolvedValue(true);
  });

  it("shows a report the person may run, as of the factory's day and the line they are on", async () => {
    const view = { name: "Daily form", kind: "form", mine: true, layout: "C4: the day.", sheets: [], period: null, preview: null, note: null, undoable: 2, last: "Title in green" };
    h.view.mockResolvedValue(view);
    expect(await loadReportView(3)).toEqual({ ok: true, view });
    const [user, id, o] = h.view.mock.calls[0];
    expect([user.id, id, o.line]).toEqual([7, 3, "TR"]);
    expect(o.todayISO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("shows nothing to someone signed out, or the assistant is not opened to", async () => {
    h.user.mockResolvedValueOnce(null);
    expect(await loadReportView(3)).toMatchObject({ ok: false });
    h.visible.mockResolvedValueOnce(false);
    expect(await loadReportView(3)).toMatchObject({ ok: false });
    expect(h.view).not.toHaveBeenCalled();
  });

  it("refuses a report the person may not run without saying whose it is, and says why a workbook cannot be drawn", async () => {
    h.view.mockResolvedValue(null);
    expect(await loadReportView(9)).toEqual({ ok: false, error: "This report is not kept any more — refresh the page." });
    h.view.mockResolvedValue({ error: '"Daily.xlsx" could not be opened to show it.' });
    expect(await loadReportView(9)).toEqual({ ok: false, error: '"Daily.xlsx" could not be opened to show it.' });
    expect(await loadReportView(0)).toMatchObject({ ok: false });
    expect(await loadReportView(1.5)).toMatchObject({ ok: false });
  });
});

describe("a filled copy shown beside the chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.user.mockResolvedValue({ id: 7, name: "Sara" });
    h.visible.mockResolvedValue(true);
  });

  it("draws an Excel file the person may open", async () => {
    const f = await form();
    h.fileFor.mockResolvedValue({ name: "Daily form 2026-11-19.xlsx", kind: "excel", data: f.data });
    const r = await loadFilePreview(12);
    expect(h.fileFor).toHaveBeenCalledWith(7, 12, { name: true, kind: true, data: true });
    expect(r).toMatchObject({ ok: true, preview: { name: "Daily form 2026-11-19.xlsx" } });
  });

  it("shows nothing of a file that is not theirs, that is gone, or that is no workbook", async () => {
    h.fileFor.mockResolvedValue(null);
    expect(await loadFilePreview(12)).toMatchObject({ ok: false });
    h.fileFor.mockResolvedValue({ name: "report.pdf", kind: "pdf", data: new Uint8Array([1]) });
    expect(await loadFilePreview(12)).toEqual({ ok: false, error: expect.stringContaining(".xlsx") });
    expect(await loadFilePreview(-1)).toMatchObject({ ok: false });
    h.visible.mockResolvedValueOnce(false);
    h.fileFor.mockClear();
    expect(await loadFilePreview(12)).toMatchObject({ ok: false });
    expect(h.fileFor).not.toHaveBeenCalled();
  });
});

describe("Undo beside the chat", () => {
  const fd = (id: string) => { const f = new FormData(); f.set("id", id); return f; };
  beforeEach(() => {
    vi.clearAllMocks();
    h.user.mockResolvedValue({ id: 7, name: "Sara" });
    h.visible.mockResolvedValue(true);
  });

  it("puts a form back through its workbook's history, any other report through its own", async () => {
    h.reportFor.mockResolvedValue({ id: 3, ownerId: 7, spec: { sheets: [], form: { name: "Daily.xlsx" } } });
    h.undoForm.mockResolvedValue({ ok: true, note: "Title in green", undoable: 1 });
    expect(await undoReportChange(fd("3"))).toEqual({ ok: true });
    expect(h.undoForm).toHaveBeenCalledWith(7, 3);
    h.reportFor.mockResolvedValue({ id: 2, ownerId: 7, spec: { sheets: [{ sheet: "daily_log" }], layout: "# Daily" } });
    h.undoReport.mockResolvedValue({ ok: false, error: "There is no earlier state of this report to put back." });
    expect(await undoReportChange(fd("2"))).toEqual({ ok: false, error: "There is no earlier state of this report to put back." });
    expect(h.undoReport).toHaveBeenCalledWith(7, 2);
  });

  it("puts back nothing of someone else's shared report", async () => {
    h.reportFor.mockResolvedValue({ id: 3, ownerId: 9, spec: { sheets: [], layout: "# x" } });
    expect(await undoReportChange(fd("3"))).toEqual({ ok: false, error: "Report #3 is not one of your own." });
    expect(h.undoForm).not.toHaveBeenCalled();
    expect(h.undoReport).not.toHaveBeenCalled();
  });

  it("puts back one of the person's own that cannot be read as kept, through its own history — which says whose it is", async () => {
    h.reportFor.mockResolvedValue(null);
    h.undoReport.mockResolvedValue({ ok: true, note: "Changed by the assistant: layout", undoable: 0 });
    expect(await undoReportChange(fd("3"))).toEqual({ ok: true });
    expect(h.undoReport).toHaveBeenCalledWith(7, 3);
    h.undoReport.mockResolvedValue({ ok: false, error: "Report #3 is not one of your own." });
    expect(await undoReportChange(fd("3"))).toEqual({ ok: false, error: "Report #3 is not one of your own." });
  });

  it("does nothing for someone signed out, the assistant is closed to, or a report that is no number", async () => {
    expect(await undoReportChange(fd("x"))).toMatchObject({ ok: false });
    h.user.mockResolvedValueOnce(null);
    expect(await undoReportChange(fd("3"))).toMatchObject({ ok: false });
    h.visible.mockResolvedValueOnce(false);
    expect(await undoReportChange(fd("3"))).toMatchObject({ ok: false });
    expect(h.reportFor).not.toHaveBeenCalled();
  });
});

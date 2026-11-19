import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

// A saved report as the Reports pane shows it: a form drawn as kept, an
// Excel report's file made for its period with the person's own rights, a
// written report's layout.

const h = vi.hoisted(() => ({ viewFor: vi.fn(), bytes: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set(["consumables"]), hasPerm: () => false }));
vi.mock("@/lib/server/ai/reports", () => ({ reportViewFor: h.viewFor }));
vi.mock("@/lib/server/ai/tools/sheets", () => ({ workbookBytes: h.bytes }));
vi.mock("@/lib/server/ai/tools/reports", async () => {
  // the report's file input, as run_report builds it — without the tool module's own imports
  const { sheetForPeriod } = await import("@/lib/domain/aiReports");
  return {
    reportFileInput: (r: { name: string; spec: { sheets: { sheet: string }[]; fileName?: string } }, p: { from: string; to: string } | null) =>
      ({ name: r.spec.fileName || r.name, sheets: r.spec.sheets.map((s) => (p ? sheetForPeriod(s, ["from", "to"], p as never) : s)) }),
  };
});

import type { User } from "@prisma/client";
import { reportView } from "@/lib/server/ai/reportView";

const sara = { id: 7, name: "Sara", perms: "" } as unknown as User;
const day = { now: new Date("2026-11-19T08:00:00Z"), todayISO: "2026-11-19", line: "TR" as const };

async function xlsx(): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Log").getCell("A1").value = "BOM";
  return new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
}
const kept = (spec: Record<string, unknown>, o: Record<string, unknown> = {}) => ({ name: "Daily Production Report", spec: { sheets: [], ...spec }, form: null, mine: true, undoable: 1, last: "Changed by the assistant: layout", ...o });

beforeEach(() => vi.clearAllMocks());

describe("a saved report as it looks", () => {
  it("makes an Excel report's file for its period, with the person's rights, and draws it — nothing kept", async () => {
    h.viewFor.mockResolvedValue(kept({ sheets: [{ sheet: "daily_log", tab: "Log" }], period: "yesterday" }));
    h.bytes.mockResolvedValue({ data: await xlsx() });
    const v = await reportView(sara, 2, day);
    if (!v || "error" in v) throw new Error("no view");
    expect(v).toMatchObject({ name: "Daily Production Report", kind: "file", mine: true, sheets: ["Log"], period: "Yesterday (2026-11-18)", note: null, undoable: 1, last: "Changed by the assistant: layout" });
    expect(v.preview?.name).toBe("Daily Production Report.xlsx");
    expect(v.preview?.sheets.map((s) => s.name)).toEqual(["Log"]);
    // the sheets read yesterday, as the person — the screens closed to them stay closed
    const [input, ctx] = h.bytes.mock.calls[0];
    expect(input.sheets[0]).toMatchObject({ sheet: "daily_log", from: "2026-11-18", to: "2026-11-18" });
    expect(ctx).toMatchObject({ user: { id: 7 }, todayISO: "2026-11-19", line: "TR", conversationId: null, automationId: null });
    expect(ctx.hidden.has("consumables")).toBe(true);
  });

  it("says why no file is drawn: a period with nothing in it, a screen closed to the person", async () => {
    h.viewFor.mockResolvedValue(kept({ sheets: [{ sheet: "daily_log" }], period: "yesterday" }));
    h.bytes.mockResolvedValue({ empty: "Log: Daily log — nothing to show" });
    expect(await reportView(sara, 2, day)).toMatchObject({ preview: null, note: expect.stringContaining("Nothing to show for Yesterday") });
    h.bytes.mockResolvedValue({ error: "The Consumables screen is not opened for this person." });
    expect(await reportView(sara, 2, day)).toMatchObject({ preview: null, note: "The Consumables screen is not opened for this person." });
  });

  it("writes out a written report's layout, and makes no file for it", async () => {
    h.viewFor.mockResolvedValue(kept({ sheets: [{ sheet: "daily_log" }], layout: "# Daily production\n| BOM | Item | Qty |" }));
    expect(await reportView(sara, 2, day)).toMatchObject({ kind: "both", layout: "# Daily production\n| BOM | Item | Qty |", preview: null, note: null });
    h.viewFor.mockResolvedValue(kept({ layout: "# Weekly" }));
    expect(await reportView(sara, 2, day)).toMatchObject({ kind: "written", preview: null, period: null });
    expect(h.bytes).not.toHaveBeenCalled();
  });

  it("draws a form as its workbook is kept", async () => {
    h.viewFor.mockResolvedValue(kept({ form: { name: "Daily.xlsx" }, layout: "C4: the day." }, { form: { name: "Daily.xlsx", data: await xlsx() } }));
    const v = await reportView(sara, 6, day);
    expect(v).toMatchObject({ kind: "form", layout: "C4: the day.", note: null, preview: { name: "Daily.xlsx" } });
    expect(h.bytes).not.toHaveBeenCalled();
  });

  it("says a format makes nothing by itself, and there is no report the person may not run", async () => {
    h.viewFor.mockResolvedValue(kept({ style: { look: { from: "Plan.xlsx", titles: [], headerRow: 1, columns: [{ name: "BOM", header: {}, body: {} }], frozen: false, freezeColumns: 0, filter: false } } }));
    expect(await reportView(sara, 4, day)).toMatchObject({ kind: "format", preview: null, note: expect.stringContaining("format") });
    h.viewFor.mockResolvedValue(null);
    expect(await reportView(sara, 9, day)).toBeNull();
  });
});

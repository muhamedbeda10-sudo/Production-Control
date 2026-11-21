import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// The plan import (/import): the AI read's route (app/api/ai/plan-import) asks
// until nothing is open and then shows the importer's DRY RUN only; the action
// (app/orders/importActions.ts) holds whatever it is sent to the checks and the
// kind's own import key; the import itself (lib/server/planImport.ts) raises
// the usual events — against a stubbed database and model.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      aiUsage: { create: fn(), update: fn() },
      plan: { findMany: fn() },
      masterOrder: { groupBy: fn() },
    },
    me: fn(),
    aiStatus: fn(),
    create: fn(),
    emitEvent: fn(),
    importMonthlyPlan: fn(),
    importWeeklyPlan: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, hasPerm: (u: { isAdmin: boolean; perms: string[] }, k: string) => u.perms.includes(k) }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: h.aiStatus, apiKeyOf: () => "sk-test" }));
vi.mock("@/lib/server/events", () => ({
  emitEvent: h.emitEvent,
  listed: (items: readonly string[], max = 3) => (items.length <= max ? items.join(", ") : `${items.slice(0, max).join(", ")} +${items.length - max} more`),
}));
vi.mock("@/lib/server/importMonthly", () => ({ importMonthlyPlan: h.importMonthlyPlan }));
vi.mock("@/lib/server/import", () => ({ importWeeklyPlan: h.importWeeklyPlan }));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error { status?: number }
  class Anthropic {
    static APIError = APIError;
    messages = { create: h.create };
  }
  return { default: Anthropic };
});

import { POST } from "@/app/api/ai/plan-import/route";
import { runPlanImportAction } from "@/app/orders/importActions";
import { runPlanImport } from "@/lib/server/planImport";

/** A small workbook: one sheet named "week-29". */
function workbook(): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Weekly plan"], [], [], [], ["BOM", "SOI", "MO"], ["B1", "S1", "MO/1"]]), "week-29");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([buf], "Plan 29.xlsx");
}
const reply = (o: Record<string, unknown>) => ({
  stop_reason: "end_turn",
  usage: { input_tokens: 100, output_tokens: 20 },
  content: [{ type: "text", text: JSON.stringify({ kind: "weekly_tr", sheet: "week-29", month: "", planNo: 29, startDate: "2026-11-28", understood: "خطة أسبوعية رقم 29", questions: [], ...o }) }],
});
const request = (turns: unknown[] = []) => {
  const fd = new FormData();
  fd.set("file", workbook());
  fd.set("turns", JSON.stringify(turns));
  return new Request("http://x/api/ai/plan-import", { method: "POST", body: fd });
};
const ADMIN = { id: 1, isAdmin: true, perms: ["plans.import", "lv.import"] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-11-21T10:00:00Z"), toFake: ["Date"] });
  h.me.mockResolvedValue(ADMIN);
  h.aiStatus.mockResolvedValue({ ok: true });
  h.prisma.aiUsage.create.mockResolvedValue({ id: 7 });
  h.prisma.aiUsage.update.mockResolvedValue({});
  h.prisma.plan.findMany.mockResolvedValue([{ planNo: 28, startDate: new Date("2026-11-21T00:00:00Z") }]);
  h.prisma.masterOrder.groupBy.mockResolvedValue([{ line: "TR", sheetMonth: "November 2026" }]);
  h.importWeeklyPlan.mockResolvedValue({ ok: true, preview: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
});

describe("the AI read (route)", () => {
  it("asks what is open and runs nothing", async () => {
    h.create.mockResolvedValue(reply({ planNo: 0, questions: ["رقم الخطة كام؟"] }));
    const res = await POST(request());
    const body = await res.json();
    expect(body).toMatchObject({ params: null, outcome: null, questions: ["رقم الخطة كام؟"] });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();
    // the digest and the plans already in go to the model; the read is counted on the person
    const sent = h.create.mock.calls[0][0];
    expect(sent.messages[0].content).toContain('=== Sheet "week-29"');
    expect(sent.system).toContain("plan 28 from 2026-11-21");
    expect(sent.output_config.format.type).toBe("json_schema");
    expect(h.prisma.aiUsage.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7 } }));
  });

  it("once nothing is open, shows the importer's dry run — never a real import", async () => {
    h.create.mockResolvedValue(reply({}));
    const turns = [{ role: "assistant", text: "{}" }, { role: "user", text: "دي خطة 29 وبتبدأ 28/11" }];
    const body = await (await POST(request(turns))).json();
    expect(body.params).toEqual({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" });
    expect(h.importWeeklyPlan).toHaveBeenCalledTimes(1);
    expect(h.importWeeklyPlan.mock.calls[0][4]).toBe(true); // preview
    expect(h.emitEvent).not.toHaveBeenCalled();
    // the conversation goes back in order after the digest
    expect(h.create.mock.calls[0][0].messages.slice(1)).toEqual([{ role: "assistant", content: "{}" }, { role: "user", content: "دي خطة 29 وبتبدأ 28/11" }]);
  });

  it("runs no dry run of a plan the person may not import", async () => {
    h.me.mockResolvedValue({ ...ADMIN, perms: ["lv.import"] });
    h.create.mockResolvedValue(reply({}));
    const body = await (await POST(request())).json();
    expect(body.denied).toContain("may not import");
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();
  });

  it("refuses someone who imports no plan, a conversation out of order, and the assistant switched off", async () => {
    h.me.mockResolvedValue({ ...ADMIN, perms: [] });
    expect((await POST(request())).status).toBe(403);
    h.me.mockResolvedValue(ADMIN);
    expect((await POST(request([{ role: "user", text: "x" }]))).status).toBe(400);
    h.aiStatus.mockResolvedValue({ ok: false, reason: "off" });
    expect((await POST(request())).status).toBe(403);
    expect(h.create).not.toHaveBeenCalled();
  });
});

describe("the import (action)", () => {
  const form = (params: Record<string, unknown>, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("file", workbook());
    fd.set("params", JSON.stringify(params));
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  it("imports for real what the checks hold, under the kind's own key", async () => {
    h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
    const r = await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }));
    expect(r).toMatchObject({ kind: "weekly", result: { ok: true } });
    expect(h.importWeeklyPlan.mock.calls[0][4]).toBe(false);
    expect(h.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "plan.imported", data: { kind: "weekly", planNo: 29, startDate: "2026-11-28" } }));
  });

  it("refuses parameters the checks do not hold, and a kind without its key", async () => {
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: -3, startDate: "2026-11-28" }))).toMatchObject({ kind: "error" });
    h.me.mockResolvedValue({ ...ADMIN, perms: ["plans.import"] });
    expect(await runPlanImportAction(form({ kind: "monthly_lv_panels", sheet: "week-29", month: "2026-12" }))).toEqual({ kind: "error", error: expect.stringContaining("may not import") });
    h.me.mockResolvedValue({ ...ADMIN, isAdmin: false });
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }))).toMatchObject({ kind: "error" });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();
    expect(h.importMonthlyPlan).not.toHaveBeenCalled();
  });

  it("passes a monthly plan's line, plan, month, sheet and the take-out choice to the importer", async () => {
    h.importMonthlyPlan.mockResolvedValue({ ok: true, preview: true, added: 0 });
    await runPlanImportAction(form({ kind: "monthly_lv_mb", sheet: "week-29", month: "2026-12" }, { preview: "on", missing: "takeOut" }));
    expect(h.importMonthlyPlan).toHaveBeenCalledWith(expect.any(ArrayBuffer), "December 2026", true, "LV", "MB", { keepMissing: false, sheet: "week-29" });
  });
});

describe("runPlanImport — the monthly import's events", () => {
  const params = { kind: "monthly_tr" as const, sheet: "Plan", month: "2026-10" };
  it("records the import and, as a close, the orders it took out with history behind them", async () => {
    h.importMonthlyPlan.mockResolvedValue({
      ok: true, added: 3, updatedMos: 1, preview: false,
      removed: [{ mo: "SF01/MO/7", action: "closed" }, { mo: "SF01/MO/8", action: "deleted" }, { mo: "SF01/MO/9", action: "closed" }],
    });
    await runPlanImport(new ArrayBuffer(1), params, { preview: false, keepMissing: false });
    expect(h.emitEvent).toHaveBeenCalledTimes(2);
    expect(h.emitEvent.mock.calls[0][0]).toMatchObject({ type: "plan.imported", data: { kind: "monthly", month: "October 2026", removed: 3 } });
    expect(h.emitEvent.mock.calls[1][0]).toEqual({
      type: "order.closed",
      subject: "SF01/MO/7, SF01/MO/9",
      summary: "Closed SF01/MO/7, SF01/MO/9 — not on the October 2026 plan any more",
      data: { mos: ["SF01/MO/7", "SF01/MO/9"], reason: "import" },
    });
  });

  it("records no close when nothing was closed, and nothing at all for a dry run", async () => {
    h.importMonthlyPlan.mockResolvedValue({ ok: true, added: 1, updatedMos: 0, preview: false, removed: [{ mo: "SF01/MO/8", action: "deleted" }] });
    await runPlanImport(new ArrayBuffer(1), params, { preview: false });
    expect(h.emitEvent).toHaveBeenCalledTimes(1);
    h.emitEvent.mockClear();
    h.importMonthlyPlan.mockResolvedValue({ ok: true, added: 1, preview: true, removed: [{ mo: "SF01/MO/7", action: "closed" }] });
    await runPlanImport(new ArrayBuffer(1), params, { preview: true });
    expect(h.emitEvent).not.toHaveBeenCalled();
  });
});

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
      aiUsage: { create: fn(), update: fn(), count: fn() },
      $transaction: fn(),
      plan: { findMany: fn() },
      masterOrder: { groupBy: fn() },
      importFile: { findMany: fn(), create: fn(), update: fn() },
    },
    me: fn(),
    aiStatus: fn(),
    create: fn(),
    importMonthlyPlan: fn(),
    importWeeklyPlan: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, hasPerm: (u: { isAdmin: boolean; perms: string[] }, k: string) => u.perms.includes(k) }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: h.aiStatus, apiKeyOf: () => "sk-test" }));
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
const request = (turns: unknown[] = [], extra: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.set("file", workbook());
  fd.set("turns", JSON.stringify(turns));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return new Request("http://x/api/ai/plan-import", { method: "POST", body: fd });
};
const ADMIN = { id: 1, name: "Beda", isAdmin: true, perms: ["plans.import", "lv.import"] };
/** An earlier import of this very file (whatever hash is asked for). */
const importedBefore = () =>
  h.prisma.importFile.findMany.mockImplementation(async (q: { where: { sha256: { in: string[] } } }) => [
    { id: 4, sha256: q.where.sha256.in[0], createdAt: new Date("2026-11-20T09:00:00Z"), by: "Ali", about: "Weekly delivery schedule · plan 29", lines: 12, again: false },
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-11-21T10:00:00Z"), toFake: ["Date"] });
  h.me.mockResolvedValue(ADMIN);
  h.aiStatus.mockResolvedValue({ ok: true });
  h.prisma.aiUsage.create.mockResolvedValue({ id: 7 });
  h.prisma.aiUsage.count.mockResolvedValue(0);
  // the per-person lock and the reserved read (lib/server/ai/chatReservation.ts reserveRead)
  h.prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({ $queryRaw: async () => [], aiUsage: h.prisma.aiUsage }));
  h.prisma.aiUsage.update.mockResolvedValue({});
  h.prisma.plan.findMany.mockResolvedValue([{ planNo: 28, startDate: new Date("2026-11-21T00:00:00Z") }]);
  h.prisma.masterOrder.groupBy.mockResolvedValue([{ line: "TR", sheetMonth: "November 2026" }]);
  h.importWeeklyPlan.mockResolvedValue({ ok: true, preview: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
  h.prisma.importFile.findMany.mockResolvedValue([]);
  h.prisma.importFile.create.mockResolvedValue({ id: 9 });
  // the AI's read is off unless the server turns it on (lib/server/aiImports.ts)
  vi.stubEnv("AI_IMPORTS", "1");
});

describe("the AI read (route)", () => {
  it("reads nothing while the AI's imports are off — the import is by hand", async () => {
    vi.stubEnv("AI_IMPORTS", "");
    const res = await POST(request());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/turned off/);
    expect(h.create).not.toHaveBeenCalled();
  });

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

  it("reads one file at a time per person, and charges a read that failed for what it may have used", async () => {
    h.prisma.aiUsage.count.mockResolvedValueOnce(1);
    const busy = await POST(request());
    expect(busy.status).toBe(429);
    expect(h.create).not.toHaveBeenCalled();
    h.create.mockRejectedValue(new Error("Request timed out."));
    await POST(request());
    const charged = h.prisma.aiUsage.update.mock.calls.at(-1)![0].data;
    expect(charged.costUsd).toBeGreaterThan(0);
    expect(charged.error).toContain("timed out");
  });

  it("once nothing is open, shows the importer's dry run — never a real import", async () => {
    h.create.mockResolvedValue(reply({}));
    const turns = [{ role: "assistant", text: "{}" }, { role: "user", text: "دي خطة 29 وبتبدأ 28/11" }];
    const body = await (await POST(request(turns))).json();
    expect(body.params).toEqual({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" });
    expect(h.importWeeklyPlan).toHaveBeenCalledTimes(1);
    expect(h.importWeeklyPlan.mock.calls[0][4]).toBe(true); // preview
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

describe("a file already imported (route)", () => {
  it("says who imported it and when, and asks the AI nothing", async () => {
    importedBefore();
    const body = await (await POST(request())).json();
    expect(body.duplicate).toEqual([expect.objectContaining({ id: 4, by: "Ali", lines: 12 })]);
    expect(h.prisma.importFile.findMany.mock.calls[0][0].where).toMatchObject({ kind: "plan", sha256: { in: [expect.stringMatching(/^[0-9a-f]{64}$/)] } });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.prisma.aiUsage.create).not.toHaveBeenCalled();
  });

  it("is read again once the planner chose to", async () => {
    importedBefore();
    h.create.mockResolvedValue(reply({}));
    const body = await (await POST(request([], { again: "1" }))).json();
    expect(body.duplicate).toBeUndefined();
    expect(body.params).toMatchObject({ kind: "weekly_tr", planNo: 29 });
    expect(h.create).toHaveBeenCalledTimes(1);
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
    // the file is kept by its hash, with who imported it and as what
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({
      kind: "plan", sha256: expect.stringMatching(/^[0-9a-f]{64}$/), fileName: "Plan 29.xlsx", line: "TR", lines: 1, again: false, byId: 1, by: "Beda",
      about: expect.stringContaining("plan 29"),
    });
  });

  it("refuses a file already imported until importing it again is chosen — a dry run is never refused or kept", async () => {
    importedBefore();
    const params = { kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" };
    const refused = await runPlanImportAction(form(params));
    expect(refused).toEqual({ kind: "error", error: expect.stringContaining("already imported") });
    expect(refused).toEqual({ kind: "error", error: expect.stringContaining("by Ali") });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();

    expect(await runPlanImportAction(form(params, { preview: "on" }))).toMatchObject({ kind: "weekly", result: { ok: true } });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();

    h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
    expect(await runPlanImportAction(form(params, { again: "on" }))).toMatchObject({ kind: "weekly", result: { ok: true } });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "plan", again: true });
  });

  it("keeps no file of an import that failed", async () => {
    h.importWeeklyPlan.mockResolvedValue({ ok: false, error: "No order rows found." });
    await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }));
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();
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

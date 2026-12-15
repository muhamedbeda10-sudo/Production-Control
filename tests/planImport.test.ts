import { beforeEach, describe, expect, it, vi } from "vitest";
import { xlsxOf } from "./xlsxOf";

// The weekly plan import (the API's propose_weekly_plan card; the Orders screen left 15-12): importWeekly
// (lib/server/planImport.ts) holds the picks to the checks and the import key, keeps the file by its hash and
// refuses a file imported before unless asked again. No AI reads the file (#591). Against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      importFile: { findMany: fn(), create: fn(), update: fn() },
    },
    me: fn(),
    importWeeklyPlan: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, hasPerm: (u: { isAdmin: boolean; perms: string[] }, k: string) => u.perms.includes(k) }));
vi.mock("@/lib/server/import", () => ({ importWeeklyPlan: h.importWeeklyPlan }));

import { importWeekly } from "@/lib/server/planImport";

/** A small workbook: one sheet named "week-29". */
const PLAN_BYTES = await xlsxOf({ "week-29": [["Weekly plan"], [], [], [], ["BOM", "SOI", "MO"], ["B1", "S1", "MO/1"]] });
const workbook = () => new File([PLAN_BYTES], "Plan 29.xlsx");
const ADMIN = { id: 1, name: "Beda", isAdmin: true, perms: ["plans.import"] };
/** An earlier import of this very file (whatever hash is asked for). */
const importedBefore = () =>
  h.prisma.importFile.findMany.mockImplementation(async (q: { where: { sha256: { in: string[] } } }) => [
    { id: 4, sha256: q.where.sha256.in[0], createdAt: new Date("2026-11-20T09:00:00Z"), by: "Ali", about: "Weekly delivery schedule · plan 29", lines: 12, again: false },
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-11-21T10:00:00Z"), toFake: ["Date"] });
  h.me.mockResolvedValue(ADMIN);
  h.importWeeklyPlan.mockResolvedValue({ ok: true, preview: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
  h.prisma.importFile.findMany.mockResolvedValue([]);
  h.prisma.importFile.create.mockResolvedValue({ id: 9 });
});

describe("the import", () => {
  type Who = { id: number; name: string; isAdmin: boolean; perms: string[] };
  /** importWeekly as the card runs it, answered as { ok, data } or the refusal's words and code. */
  const runPlanImport = async (params: Record<string, unknown>, o: { preview?: boolean; again?: boolean } = {}) => {
    try {
      const { kind, result } = await importWeekly((await h.me()) as Who as never, PLAN_BYTES.slice().buffer as ArrayBuffer, workbook().name, params, { preview: !!o.preview, again: o.again });
      return { ok: true, data: { kind, result } };
    } catch (e) {
      const u = e as { message: string; code?: string };
      return { ok: false, code: u.code ?? "invalid", error: u.message };
    }
  };

  it("imports for real what the checks hold, under the kind's own key", async () => {
    h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
    const r = await runPlanImport({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" });
    expect(r).toMatchObject({ ok: true, data: { kind: "weekly", result: { ok: true } } });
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
    const refused = await runPlanImport(params);
    expect(refused).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("already imported") });
    expect(refused).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("by Ali") });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();

    expect(await runPlanImport(params, { preview: true })).toMatchObject({ ok: true, data: { kind: "weekly", result: { ok: true } } });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();

    h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
    expect(await runPlanImport(params, { again: true })).toMatchObject({ ok: true, data: { kind: "weekly", result: { ok: true } } });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "plan", again: true });
  });

  it("keeps no file of an import that failed", async () => {
    h.importWeeklyPlan.mockResolvedValue({ ok: false, error: "No order rows found." });
    // a real import that failed is refused with its sentence
    expect(await runPlanImport({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" })).toEqual({ ok: false, code: "invalid", error: "No order rows found." });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();
  });

  it("refuses parameters the checks do not hold, a monthly plan (it comes in through the API), and someone without the key", async () => {
    expect(await runPlanImport({ kind: "weekly_tr", sheet: "week-29", planNo: -3, startDate: "2026-11-28" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await runPlanImport({ kind: "monthly_lv_panels", sheet: "week-29", month: "2026-12" })).toEqual({ ok: false, code: "invalid", error: expect.stringContaining("الـ API") });
    h.me.mockResolvedValue({ ...ADMIN, perms: ["lv.import"] });
    expect(await runPlanImport({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" })).toEqual({ ok: false, code: "forbidden", error: expect.stringContaining("may not import") });
    h.me.mockResolvedValue({ ...ADMIN, isAdmin: false });
    expect(await runPlanImport({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" })).toEqual({ ok: false, code: "forbidden", error: "You may not import plans." });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();
  });
});

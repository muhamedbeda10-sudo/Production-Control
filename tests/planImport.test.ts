import { beforeEach, describe, expect, it, vi } from "vitest";
import { xlsxOf } from "./xlsxOf";

// The weekly plan import (Orders › Weekly): the file's sheets and its imports before (planFileSheets), then the
// action (app/orders/importActions.ts) holds the planner's picks to the checks and the import key; the import
// itself (lib/server/planImport.ts) raises the usual events. No AI reads the file (#591). Against a stubbed database.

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

import { planFileSheets, runPlanImportAction } from "@/app/orders/importActions";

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

describe("ADR 0077: the weekly plan file is picked by hand, no AI reads it (action)", () => {
  const form = () => { const fd = new FormData(); fd.set("file", workbook()); return fd; };

  it("names the sheets to pick from, and says who imported the same file before", async () => {
    expect(await planFileSheets(form())).toEqual({ ok: true, data: { sheets: ["week-29"], prior: [] } });
    importedBefore();
    const r = await planFileSheets(form());
    expect(r).toMatchObject({ ok: true, data: { prior: [expect.objectContaining({ id: 4, by: "Ali", lines: 12 })] } });
    expect(h.prisma.importFile.findMany.mock.calls.at(-1)![0].where).toMatchObject({ kind: "plan", sha256: { in: [expect.stringMatching(/^[0-9a-f]{64}$/)] } });
  });

  it("refuses someone who imports no plan", async () => {
    h.me.mockResolvedValue({ ...ADMIN, isAdmin: false });
    expect(await planFileSheets(form())).toEqual({ ok: false, code: "forbidden", error: "You may not import plans." });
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
    const refused = await runPlanImportAction(form(params));
    expect(refused).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("already imported") });
    expect(refused).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("by Ali") });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();

    expect(await runPlanImportAction(form(params, { preview: "on" }))).toMatchObject({ ok: true, data: { kind: "weekly", result: { ok: true } } });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();

    h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 29, orderCount: 1, scheduleCount: 0 });
    expect(await runPlanImportAction(form(params, { again: "on" }))).toMatchObject({ ok: true, data: { kind: "weekly", result: { ok: true } } });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "plan", again: true });
  });

  it("keeps no file of an import that failed", async () => {
    h.importWeeklyPlan.mockResolvedValue({ ok: false, error: "No order rows found." });
    // a real import that failed is refused with its sentence
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }))).toEqual({ ok: false, code: "invalid", error: "No order rows found." });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();
  });

  it("refuses parameters the checks do not hold, a monthly plan (it comes in on the Plan Tracker), and someone without the key", async () => {
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: -3, startDate: "2026-11-28" }))).toMatchObject({ ok: false, code: "invalid" });
    expect(await runPlanImportAction(form({ kind: "monthly_lv_panels", sheet: "week-29", month: "2026-12" }))).toEqual({ ok: false, code: "invalid", error: expect.stringContaining("Plan Tracker") });
    h.me.mockResolvedValue({ ...ADMIN, perms: ["lv.import"] });
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }))).toEqual({ ok: false, code: "forbidden", error: expect.stringContaining("may not import") });
    h.me.mockResolvedValue({ ...ADMIN, isAdmin: false });
    expect(await runPlanImportAction(form({ kind: "weekly_tr", sheet: "week-29", planNo: 29, startDate: "2026-11-28" }))).toEqual({ ok: false, code: "forbidden", error: "You may not import plans." });
    expect(h.importWeeklyPlan).not.toHaveBeenCalled();
  });
});

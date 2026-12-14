import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TrackInputs } from "@/lib/tracking/engine";
import type { ImportLine } from "@/lib/domain/importPlan";
import { weeklyPlanRows } from "@/lib/tracking/weeklyRows";
import { utcMsToSerial } from "@/lib/domain/dates";

// The week's cutting plan against the weekly sheet (#527) on a real PostgreSQL: the sheet the plan cuts for is picked
// by its days, the plan's units read from its lines, the library's cut set and an unknown plan id refused.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("#527: the week's plans side by side on a real database", () => {
  let W: typeof import("@/lib/server/weekPlans");
  let db: typeof import("@/lib/db").prisma;
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const serial = (iso: string) => utcMsToSerial(day(iso).getTime());
  let planId = 0;
  // its own rows only: the library and the plans of the other database tests stay as they are
  const clean = async () => {
    await db.cutPlan.deleteMany({ where: { plannerPath: "90_Plans/test-527.xlsx" } });
    await db.libCutPart.deleteMany({ where: { partId: "ZB1-1" } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    const T = await import("@/lib/server/tracking");
    W = await import("@/lib/server/weekPlans");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
    await clean();
    const inp: TrackInputs = JSON.parse(gunzipSync(readFileSync(new globalThis.URL("fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString());
    await T.saveInputs(inp, "file", "Test");
    // two weekly sheets imported (ADR 0084: their one store is the engine's weekly rows)
    const line = (mo: string, bom: string, requiredQty: number, cells: ImportLine["cells"]): ImportLine => ({ bom, soi: null, mo, description: null, requiredQty, remark: null, cells });
    const by = { id: null, name: "Test" };
    await T.saveWeeklyPlan(90, weeklyPlanRows([line("ZMO-1", "ZB1", 4, [{ item: "CF", dayOffset: 3, qty: 4 }]), line("ZMO-2", "ZB2", 3, [{ item: "TN", dayOffset: 4, qty: 3 }])], 90, serial("2027-06-13")), by, "w90.xlsx");
    // a later sheet the plan does not cut for
    await T.saveWeeklyPlan(91, weeklyPlanRows([line("ZMO-9", "ZB1", 1, [])], 91, serial("2027-06-20")), by, "w91.xlsx");
    await db.libCutPart.create({ data: { partId: "ZB1-1", ord: 1, modelId: "ZB1", planGroup: "laser", partName: "Fin", qtyPerAssy: 1, qtyPerUnit: 1, inCutSet: " Yes" } });
    planId = (await db.cutPlan.create({ data: {
      plannerPath: "90_Plans/test-527.xlsx", name: "Test plan", firstDay: day("2027-06-13"), lastDay: day("2027-06-15"),
      lines: { create: [
        { day: day("2027-06-13"), dayLabel: "13-Dec", kind: "sheet", planMachine: "BOD1", model: "ZB1", mo: "ZMO-1", item: "CF", part: "Fin", units: 4, qtyPcs: 4 },
        { day: day("2027-06-15"), dayLabel: "15-Dec", kind: "sheet", planMachine: "BOD1", model: "ZB3", mo: "ZMO-3", item: "TC", part: "Cover", units: 2, qtyPcs: 2 },
      ] },
    } })).id;
  }, 120_000);
  afterAll(async () => { await clean(); await db?.$disconnect(); });

  it("sets the plan against the sheet it cuts for, with the library's reason", async () => {
    const c = await W.compareWeekPlansNow(null, planId);
    if (typeof c === "string") throw new Error(c);
    expect(c.week).toBe(90);
    expect(c.sameWeek).toBe(true);
    const by = Object.fromEntries(c.rows.map((r) => [r.mo, r]));
    expect(by["ZMO-1"]).toMatchObject({ sheet: 4, planned: 4, kind: "same", lastCut: "2027-06-13" });
    expect(by["ZMO-2"]).toMatchObject({ sheet: 3, planned: 0, kind: "notPlanned" });
    expect(by["ZMO-2"].why.join()).toMatch(/no cut parts in the Planning library/);
    expect(by["ZMO-3"]).toMatchObject({ planned: 2, kind: "notOnSheet" });
  });
  it("names an asked week; refuses an unknown plan", async () => {
    const c = await W.compareWeekPlansNow(91, planId);
    if (typeof c === "string") throw new Error(c);
    expect(c.sameWeek).toBe(false);
    expect(await W.compareWeekPlansNow(null, 999)).toMatch(/No Machine plan 999/);
  });
});

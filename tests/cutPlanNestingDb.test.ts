import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The nesting of an accepted plan brought onto the machines after the plan itself (#429, ADR 0046; #566): Planning
// answers both with the PLAN's id, so two CutPlan rows hold one plannerPlanId (the plan, then its nesting, which
// replaces it). Against a real PostgreSQL, because the mocked import tests cannot see a unique index.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
const h = vi.hoisted(() => ({ planner: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/plannerApi", () => ({
  planner: h.planner,
  plannerAccepted: vi.fn(),
  plannerActuals: (path: string) => h.planner(`/api/plan/actuals?path=${encodeURIComponent(path)}`).catch(() => null),
}));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/tracking", () => ({ reportFor: async () => null, engineTracker: async () => null }));

const row = (part: string, qty: number) => ({ Day: "08-Dec Tue", Machine: "Bodor 1", "Model (BOM)": "B-1", MO: "MO-1", Assy: "TC", Part: part, Units: 4, "Qty (pcs)": qty });
const PLAN = "90_Plans/W50/Cutting_Plan.xlsx", NEST = "90_Plans/W50-nest/Cutting_Plan.xlsx";

describe.skipIf(!URL)("#566: a plan and then its nesting on the machines, on a real database", () => {
  let C: typeof import("@/lib/server/cutPlan");
  let db: typeof import("@/lib/db").prisma;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    C = await import("@/lib/server/cutPlan");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "CutPlan", "CutPlanLine", "AuditLog" RESTART IDENTITY CASCADE`);
    // both paths answer for the accepted plan R9 (runner._accepted): the nesting has the plan's id
    h.planner.mockImplementation(async (url: string) =>
      url.startsWith("/api/plan/actuals")
        ? { accepted: true, plan_id: "R9", rows: [] }
        : { path: decodeURIComponent(url.split("path=")[1]), name: url.includes("nest") ? "W50 nesting" : "W50", days: ["08-Dec Tue"], bodor: [row("cover", 4), row("arm", 8)] });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("the nesting comes in after its plan and replaces it; both count for the plan", async () => {
    const plan = await C.importPlannerPlan(PLAN, "Test");
    const nest = await C.importPlannerPlan(NEST, "Test");
    expect(nest).toMatchObject({ lines: 2, replaced: ["W50"] });
    const rows = await db.cutPlan.findMany({ where: { plannerPlanId: "R9" }, orderBy: { id: "asc" }, select: { id: true, active: true, replacedById: true } });
    expect(rows).toEqual([{ id: plan.id, active: false, replacedById: nest.id }, { id: nest.id, active: true, replacedById: null }]);
  });
});

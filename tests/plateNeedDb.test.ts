import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The plate the plans on the machines still need (#528) on a real PostgreSQL: the days from today on, a replaced plan
// until its replacement's days, the planner's day tables mocked. Runs only with TRACKING_TEST_DATABASE_URL set to an
// EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: async () => ({ date: new Date("2027-07-14T00:00:00Z") }) }));
const row = (thk: number, issue: number) => [{ machine: "Bodor 1", material: "MS HR", thk, size: "1220 x 2440", issue, net: issue }];
const FILES: Record<string, Record<string, ReturnType<typeof row>>> = {
  "old-528.xlsx": { "13-Jul Tue": row(3, 9), "14-Jul Wed": row(3, 2), "15-Jul Thu": row(3, 4), "16-Jul Fri": row(3, 50) },
  "new-528.xlsx": { "16-Jul Fri": row(5, 1), "17-Jul Sat": row(5, 3) },
};
vi.mock("@/lib/server/plannerApi", () => ({ planner: async (path: string) => ({ issue: FILES[decodeURIComponent(path.split("path=")[1])] }) }));

describe.skipIf(!URL)("#528: the plate of the plans on the machines on a real database", () => {
  let P: typeof import("@/lib/server/plateNeed");
  let db: typeof import("@/lib/db").prisma;
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const clean = () => db.cutPlan.deleteMany({ where: { plannerPath: { in: Object.keys(FILES) } } });
  let oldId = 0;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    P = await import("@/lib/server/plateNeed");
    db = (await import("@/lib/db")).prisma;
    await clean();
    const nu = await db.cutPlan.create({ data: { plannerPath: "new-528.xlsx", name: "New", firstDay: day("2027-07-16"), lastDay: day("2027-07-17"), importedAt: day("2027-07-15") } });
    oldId = (await db.cutPlan.create({ data: { plannerPath: "old-528.xlsx", name: "Old", firstDay: day("2027-07-13"), lastDay: day("2027-07-16"), active: false, replacedById: nu.id, importedAt: day("2027-07-10") } })).id;
  });
  afterAll(async () => { await clean(); await db?.$disconnect(); });

  it("sums the days from today on: the replaced plan until the window of its replacement (from its import day), then the new one", async () => {
    const n = await P.planPlateNeed();
    if (typeof n === "string") throw new Error(n);
    expect(n.days).toEqual(["2027-07-14", "2027-07-16", "2027-07-17"]); // the new plan's window starts on its import day, 15-07
    expect(n.rows.map((r) => [r.thkMm, r.sheets])).toEqual([[3, 2], [5, 4]]);
  });
  it("gives one plan's own days from today on when asked by id", async () => {
    const n = await P.planPlateNeed(oldId);
    if (typeof n === "string") throw new Error(n);
    expect(n.rows.map((r) => [r.thkMm, r.sheets])).toEqual([[3, 56]]);
    expect(await P.planPlateNeed(999_999)).toMatch(/No Machine plan/);
  });
});

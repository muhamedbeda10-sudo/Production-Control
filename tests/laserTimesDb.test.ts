import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// How long the lasers really take (#526, ADR 0066) on a real PostgreSQL: a laser's paper rows per day, its shift hours
// (overtime from its crew's attendance paper), its stops, the fit, and the card's write to Plant setup. The papers and
// the planner's timing are mocked. Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database: skipped
// otherwise. It writes and removes its own machine and laser parameter rows only.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: async () => ({ date: new Date("2027-07-20T00:00:00Z") }) }));
const CODE = "TLZ1", ASSET = "TL-526";
const serial = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000) + 25569;
const DAYS = Array.from({ length: 12 }, (_, i) => `2027-07-${String(i + 1).padStart(2, "0")}`);
const row = (day: string, no: number) => ({ at: 0, day: serial(day), shift: "Day", machine: `Laser T (${ASSET})`, bom: "B-526", item: "TN", parts: [no], qty: 2, mo: "", placed: [] });
vi.mock("@/lib/server/cutPlan", () => ({
  paperFeed: async () => ({
    // four timed rows a day, and on the first day one more with a part # the parts map does not name
    rows: [...DAYS.flatMap((d) => [1, 1, 1, 1].map((n) => row(d, n))), row(DAYS[0], 9), { ...row("2027-08-01", 1) }],
    ctx: { planCodeOf: (m: string) => (m.includes(ASSET) ? CODE : null), partNames: (_b: string, _i: string, no: number) => (no === 1 ? ["tankbase"] : []), bomOfMo: () => null },
    // the lasers' crew worked overtime every day but the last, which has no attendance paper
    inp: { att: DAYS.slice(0, -1).map((d) => [serial(d), "Day", "Laser Cutting TX", 2, 0, 0, 0, 2, "", ""]) },
  }),
}));
// a row's pieces: 50 min of cutting at 100 %, 5 min of piercing, 2.5 sheets
vi.mock("@/lib/server/plannerApi", () => ({
  plannerPost: async (_p: string, body: { rows: unknown[] }) => ({ rows: body.rows.map(() => ({ found: true, travel_min: 50, pierce_min: 5, sheets: 2.5, how: [] })) }),
}));

describe.skipIf(!URL)("#526: the lasers' real times on a real database", () => {
  let L: typeof import("@/lib/server/laserTimes");
  let db: typeof import("@/lib/db").prisma;
  const clean = async () => {
    await db.machine.deleteMany({ where: { code: ASSET } });
    await db.libLaserCutParam.deleteMany({ where: { machineCode: CODE } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    L = await import("@/lib/server/laserTimes");
    db = (await import("@/lib/db")).prisma;
    await clean();
    await db.libLaserCutParam.create({ data: { ord: 9526, machineCode: CODE, material: "Carbon", thkMm: 5, cutSpeedMmS: 40 } });
    const m = await db.machine.create({ data: { code: ASSET, name: "Laser T", dept: "Cut", planCode: CODE, cutSpeedPct: 35 } });
    // a 1-hour stop on the second day
    await db.machineDowntime.create({ data: { date: new Date(`${DAYS[1]}T00:00:00Z`), machineId: m.id, hours: 1, reasonCode: "MECH" } });
  });
  afterAll(async () => { if (db) { await clean(); await db.$disconnect(); } });

  it("reads each day's pieces, shift hours and stops, and fits the handling per sheet", async () => {
    const v = await L.laserTimes({ from: "2027-07-01", to: "2027-07-31" });
    if (typeof v === "string") throw new Error(v);
    const l = v.lasers.find((x) => x.code === CODE)!;
    expect(l.days.map((d) => d.day)).toEqual(DAYS);                                     // 01-08 is outside the period
    expect(l.days[0]).toMatchObject({ shifts: 1, workMin: 660, stopMin: 0, travelMin: 200, pierceMin: 20, sheets: 10, rows: 5, untimed: 1, noAttendance: 0 });
    expect(l.days[1].stopMin).toBe(60);
    expect(l.days[11].noAttendance).toBe(1);
    expect(l.fit.left.map((x) => x.day)).toEqual([DAYS[0], DAYS[11]]);                // 1 of 5 rows untimed; no attendance paper
    // (660 - 20 - 200 / 0.35) / 10 = 6.86 min a sheet a full day, 0.86 the day of the stop: 6.26 over the ten, to the half minute
    expect(l.fit.used).toBe(10);
    expect(l.fit.propose).toEqual({ speedPct: 35, handlingMin: 6.5 });
  });

  it("puts the figures in Plant setup only while the machine is as it was read", async () => {
    const m = (await db.machine.findUnique({ where: { code: ASSET } }))!;
    expect(await L.setLaserFigures(m.id, { speedPct: 35, handlingMin: 6.5 }, new Date(0).toISOString())).toBe("stale");
    expect(await L.setLaserFigures(m.id, { speedPct: 35, handlingMin: 6.5 }, m.updatedAt.toISOString())).toBeNull();
    expect((await db.machine.findUnique({ where: { id: m.id } }))!.handlingMinPerSheet).toBe(6.5);
    // past Plant setup's bounds: the database's check refuses it
    await expect(L.setLaserFigures(m.id, { speedPct: 35, handlingMin: 500 }, (await db.machine.findUnique({ where: { id: m.id } }))!.updatedAt.toISOString())).rejects.toThrow();
  });
});

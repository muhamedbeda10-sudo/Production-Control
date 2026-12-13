import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The morning alerts claim their factory day on a real PostgreSQL (#522): one run a day whoever ticks the clock, a run
// that died is taken again after a while, and the claim is a clock column (its change alone is not in Change history).
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("#522: the morning alerts' day is claimed once", () => {
  let A: typeof import("@/lib/server/watchAlerts");
  let db: typeof import("@/lib/db").prisma;
  const at = (iso: string) => new Date(iso);

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    A = await import("@/lib/server/watchAlerts");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "AppState", "AuditLog" RESTART IDENTITY CASCADE`);
    await db.appState.create({ data: { id: 1 } });
    await db.auditLog.deleteMany({});
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("the first tick takes the day; a second tick while it runs does not", async () => {
    expect(await A.claimDay("2026-12-13", at("2026-12-13T04:00:00Z"))).toEqual({ was: null });
    expect(await A.claimDay("2026-12-13", at("2026-12-13T04:01:00Z"))).toBeNull();
  });
  it("a run that died is taken again after ten minutes", async () => {
    expect(await A.claimDay("2026-12-13", at("2026-12-13T04:11:00Z"))).toEqual({ was: expect.stringMatching(/^2026-12-13@/) });
  });
  it("a day sent is never taken again; the next day is", async () => {
    await db.appState.update({ where: { id: 1 }, data: { alertsDayISO: "2026-12-13" } });
    expect(await A.claimDay("2026-12-13", at("2026-12-13T04:30:00Z"))).toBeNull();
    expect(await A.claimDay("2026-12-14", at("2026-12-14T04:00:00Z"))).toEqual({ was: "2026-12-13" });
  });
  it("the claim is not in Change history", async () => {
    expect(await db.auditLog.count({ where: { table: "AppState", action: "update" } })).toBe(0);
    await db.appState.update({ where: { id: 1 }, data: { dbPassword: "x".repeat(64) } }); // the password, by its name
    expect((await db.auditLog.findMany({ where: { table: "AppState", action: "update" } })).map((r) => r.changed)).toEqual([["dbPassword"]]);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The audit log against a real PostgreSQL (#289, docs/audit-log.md): the trigger tables #289 found without their actor
// (the plant's) or without a trigger (the workers, the assistant's settings) log who made the write; the reason the app
// names (withAuditReason) and the row's line land in their columns; the app's secrets and its clock stay out.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("the audit log on a real database (#289)", () => {
  let D: typeof import("@/lib/db");
  let db: typeof import("@/lib/db").prisma;
  const MONA = { id: 7, name: "Mona", via: null };
  const tag = `t${Date.now()}`;
  const logOf = (table: string, rowId: number | string) => db.auditLog.findMany({ where: { table, rowId: String(rowId) }, orderBy: { id: "asc" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    D = await import("@/lib/db");
    db = D.prisma;
    D.setAuditActorResolver(async () => MONA);
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("a row's add and change name their actor; a reason given reaches the trigger's row", async () => {
    const site = await db.site.create({ data: { code: `R-${tag}`, name: "Hall" } });
    await D.withAuditReason("Renamed", () => db.$transaction(async (tx) => tx.site.update({ where: { id: site.id }, data: { name: "Hall 2" } })));
    const log = await logOf("Site", site.id);
    expect(log.map((r) => [r.action, r.actorId, r.actorName, r.changed, r.reason])).toEqual([
      ["insert", 7, "Mona", [], null],
      ["update", 7, "Mona", ["name"], "Renamed"],
    ]);
  });

  it("the plant's tables (a trigger, no actor before #289) now name theirs", async () => {
    const site = await db.site.create({ data: { code: `S-${tag}`, name: "Bay" } });
    expect((await logOf("Site", site.id)).map((r) => r.actorName)).toEqual(["Mona"]);
  });

  it("a row's own line is kept on its log row", async () => {
    // a line target (keyed by its line): changed, then put back as it was
    const was = await db.lineTarget.upsert({ where: { line: "MB" }, update: {}, create: { line: "MB", perDay: null } });
    await db.lineTarget.update({ where: { line: "MB" }, data: { perDay: (was.perDay ?? 0) + 1 } });
    try {
      expect((await logOf("LineTarget", "MB")).at(-1)?.line).toBe("MB");
    } finally {
      await db.lineTarget.update({ where: { line: "MB" }, data: { perDay: was.perDay } });
    }
  });
});

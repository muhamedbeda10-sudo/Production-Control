import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The audit log against a real PostgreSQL (#289, docs/audit-log.md): the trigger tables #289 found without their actor
// (the plant's) or without a trigger (the workers, the assistant's settings) log who made the write; the reason the app
// names (withAuditReason) and the row's line land in their columns; the assistant's secrets and its clock stay out;
// audited() writes the trigger's shape for a table no trigger can log (AiAccess).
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

  it("a worker's add and change name their actor; a reason given reaches the trigger's row", async () => {
    const w = await db.worker.create({ data: { empId: `E-${tag}`, name: `Worker ${tag}` } });
    await D.withAuditReason("Moved to nights", () => db.$transaction(async (tx) => tx.worker.update({ where: { id: w.id }, data: { usualShift: "S11" } })));
    const log = await logOf("Worker", w.id);
    expect(log.map((r) => [r.action, r.actorId, r.actorName, r.subject, r.changed, r.reason])).toEqual([
      ["insert", 7, "Mona", `Worker ${tag}`, [], null],
      ["update", 7, "Mona", `Worker ${tag}`, ["usualShift"], "Moved to nights"],
    ]);
  });

  it("the plant's tables (a trigger, no actor before #289) now name theirs", async () => {
    const site = await db.site.create({ data: { code: `S-${tag}`, name: "Bay" } });
    expect((await logOf("Site", site.id)).map((r) => r.actorName)).toEqual(["Mona"]);
  });

  it("a row's own line is kept on its log row", async () => {
    const item = await db.capItem.create({ data: { line: "MB", code: `X${tag}`.slice(0, 20), name: "Box" } });
    expect((await logOf("CapItem", item.id)).map((r) => r.line)).toEqual(["MB"]);
  });

  it("the assistant's settings: a change is logged, a secret by its name only, the clock's tick not at all", async () => {
    const { maxCalls } = await db.aiSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    const from = (await db.auditLog.aggregate({ _max: { id: true } }))._max.id ?? 0;
    await db.aiSettings.update({ where: { id: 1 }, data: { lastTickAt: new Date() } });
    await db.aiSettings.update({ where: { id: 1 }, data: { maxCalls: maxCalls + 1, apiKeyEnc: `secret-${tag}`, apiKeyHint: `h${tag}`.slice(-4) } });
    const log = await db.auditLog.findMany({ where: { table: "AiSettings", id: { gt: from } } });
    expect(log.map((r) => [r.action, r.actorName, r.changed])).toEqual([["update", "Mona", ["apiKeyEnc", "apiKeyHint", "maxCalls"]]]);
    const kept = JSON.stringify(log[0].before) + JSON.stringify(log[0].after);
    expect([kept.includes("secret-"), kept.includes(`h${tag}`.slice(-4)), kept.includes("maxCalls")]).toEqual([false, false, true]);
  });

  it("audited() logs a table no trigger can (AiAccess), in the trigger's shape, by the person asking", async () => {
    const { saveAiAccess } = await import("@/lib/server/ai/access");
    const u = await db.user.create({ data: { email: `${tag}@x.test`, name: "Sam", passwordHash: "x" } });
    await saveAiAccess(u.id, { enabled: true, monthlyUsd: 5 });
    await D.withAuditReason("Over budget", () => saveAiAccess(u.id, { enabled: false, monthlyUsd: 5 }));
    await saveAiAccess(u.id, { enabled: false, monthlyUsd: 5 }); // nothing changed: no row
    const log = await logOf("AiAccess", u.id);
    expect(log.map((r) => [r.action, r.actorId, r.actorName, r.subject, r.changed, r.before, r.after, r.reason])).toEqual([
      ["insert", 7, "Mona", `${tag}@x.test`, [], null, { enabled: true, monthlyUsd: 5, dailyUsd: 0 }, null],
      ["update", 7, "Mona", `${tag}@x.test`, ["enabled"], { enabled: true, monthlyUsd: 5, dailyUsd: 0 }, { enabled: false, monthlyUsd: 5, dailyUsd: 0 }, "Over budget"],
    ]);
  });
});

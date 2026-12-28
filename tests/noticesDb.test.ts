import { createECDH, randomBytes } from "node:crypto";
// @ts-expect-error web-push brings it, with no types
import ece from "http_ece";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Notice } from "@/lib/domain/notices";

// The notices of a phone (#1429, #1430, ADR 0149) against a real PostgreSQL, with a phone made here that opens what it is
// sent: each once a day, on working days, at its hour; a phone that is gone is forgotten; what is not asked for stays home.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
const plant = vi.hoisted(() => ({ off: false as boolean | null, broken: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("no request"); } }));
vi.mock("@/lib/server/tracking", async (real) => ({ ...(await real<object>()), engineDayOff: async () => plant.off, lastWorkingDayBefore: async () => "2026-12-27" }));
vi.mock("@/lib/server/assistant/owed", () => ({ owedShown: async () => { if (plant.broken) throw new Error("away"); return { day: "2026-12-27", rows: [{ dept: "Cutting", Day: "missing", Night: "in" }], machines: [] }; } }));
vi.mock("@/lib/server/assistant/morning", () => ({ morningOf: async () => ({ day: "2026-12-27", lines: [{ line: "TR", made: 5, target: 10, none: null }], late: null, owed: null }) }));

function phone(name: string) {
  const own = createECDH("prime256v1"), secret = randomBytes(16);
  own.generateKeys();
  return {
    address: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: own.getPublicKey("base64url"), auth: secret.toString("base64url") },
    opened: (body: Buffer): Notice => JSON.parse(ece.decrypt(body, { version: "aes128gcm", privateKey: own, authSecret: secret.toString("base64url") }).toString()),
  };
}
/** The factory's clock on Monday 28-12, Riyadh. */
const at = (hhmm: string, day = "2026-12-28") => new Date(`${day}T${hhmm}:00+03:00`);

describe.skipIf(!URL)("the notices of a phone, sent", () => {
  let db: typeof import("@/lib/db").prisma, N: typeof import("@/lib/server/notices");
  let owner: number;
  const p = phone("one"), got: { to: string; body: Buffer; headers: Record<string, string> }[] = [];
  let answers = 201;
  const send = async (to: string, m: { headers: Record<string, string>; body: Buffer }) => { got.push({ to, body: m.body, headers: m.headers }); return answers; };
  const fresh = () => db.pushDevice.updateMany({ data: { papersDay: "", morningDay: "" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    db = (await import("@/lib/db")).prisma;
    N = await import("@/lib/server/notices");
    owner = (await db.user.findFirst({ where: { isOwner: true } }) ?? await db.user.create({ data: { email: `owner-n${Date.now()}@x.co`, name: "Owner", passwordHash: "x:y", isOwner: true, isAdmin: true } })).id;
  });
  beforeEach(async () => {
    await db.pushDevice.deleteMany({}); await db.userPref.deleteMany({ where: { userId: owner, key: "new:notices" } });
    got.length = 0; answers = 201; plant.off = false; plant.broken = false;
    await N.keepPhone(owner, p.address, false, send);
  });
  afterAll(async () => { await db?.pushDevice.deleteMany({}); await db?.$disconnect(); });

  it("says it is on, in a message only that phone opens, and keeps the key out of Change history", async () => {
    expect(await N.keepPhone(owner, p.address, true, send)).toEqual({ sent: true });
    expect(p.opened(got[0].body)).toMatchObject({ tag: "on", url: "/ask" });
    expect(got[0].body.toString("latin1")).not.toContain("tag");
    expect(await db.pushDevice.count()).toBe(1);
    const { pushPrivate } = await db.appState.findUniqueOrThrow({ where: { id: 1 } });
    expect(pushPrivate).not.toBe("");
    const lines = JSON.stringify(await db.auditLog.findMany({ where: { table: { in: ["AppState", "PushDevice"] } } }));
    expect(lines).not.toContain(pushPrivate); expect(lines).not.toContain(p.address.auth); expect(lines).not.toContain(p.address.endpoint);
    await expect(N.keepPhone(owner, { ...p.address, endpoint: "https://127.0.0.1/x" }, true, send)).rejects.toThrow(/no address/);
  });
  it("sends the morning at its hour and the papers at theirs, each once", async () => {
    await fresh();
    expect(await N.sendDue(at("06:59"), send)).toBe(0);
    expect(await N.sendDue(at("07:00"), send)).toBe(1);
    expect(await N.sendDue(at("07:01"), send)).toBe(0);
    expect(p.opened(got[0].body).tag).toBe("morning");
    expect((await Promise.all([N.sendDue(at("10:00"), send), N.sendDue(at("10:00"), send)])).reduce((a, b) => a + b)).toBe(1);
    expect(p.opened(got[1].body)).toMatchObject({ tag: "papers", url: "/ask?ready=owed&day=2026-12-27" });
    expect(got).toHaveLength(2);
  });
  it("is quiet on a day off, when it is turned off, and on the day a phone said yes", async () => {
    await db.pushDevice.deleteMany({}); vi.useFakeTimers({ now: at("08:00"), toFake: ["Date"] });
    try { await N.keepPhone(owner, p.address, false, send); } finally { vi.useRealTimers(); }
    expect(await db.pushDevice.findFirstOrThrow()).toMatchObject({ morningDay: "2026-12-28", papersDay: "" });
    await fresh();
    plant.off = true; expect(await N.sendDue(at("07:00"), send)).toBe(0);
    plant.off = null; expect(await N.sendDue(at("07:00"), send)).toBe(0);
    plant.off = false;
    await db.userPref.create({ data: { userId: owner, key: "new:notices", value: JSON.stringify({ morning: null, papers: "11:30" }) } });
    expect(await N.sendDue(at("07:00"), send)).toBe(0);
    expect(await N.sendDue(at("10:00"), send)).toBe(0);
    expect(await N.sendDue(at("11:30"), send)).toBe(1);
  });
  it("tries again what could not be read, and forgets a phone that is gone or put away for a month", async () => {
    await fresh();
    plant.broken = true; expect(await N.sendDue(at("10:00"), send)).toBe(0);
    plant.broken = false; expect(await N.sendDue(at("10:01"), send)).toBe(1);
    await fresh(); await db.pushDevice.updateMany({ data: { seenAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await N.sendDue(at("10:00"), send)).toBe(0);
    await db.pushDevice.updateMany({ data: { seenAt: new Date() } });
    answers = 503; expect(await N.sendDue(at("10:00"), send)).toBe(0); expect((await db.pushDevice.findFirstOrThrow()).papersDay).toBe("");
    // no answer in time may be a notice that was taken: it is not rung again
    const slow = async () => { throw Object.assign(new Error("slow"), { name: "TimeoutError" }); };
    expect(await N.sendDue(at("10:00"), slow)).toBe(0); expect(await N.sendDue(at("10:01"), send)).toBe(0);
    await db.pushDevice.updateMany({ data: { papersDay: "" } });
    answers = 410; expect(await N.sendDue(at("10:00"), send)).toBe(0);
    expect(await db.pushDevice.count()).toBe(0);
  });
  it("tells a phone nothing more once the account's password changed", async () => {
    const u = await db.user.create({ data: { email: `n${Date.now()}@x.co`, name: "N", passwordHash: "x:y" } });
    await N.keepPhone(u.id, phone("two").address, false, send);
    await (await import("@/lib/server/users")).setAccountPassword(u.id, "x:z");
    expect(await db.pushDevice.count({ where: { userId: u.id } })).toBe(0);
    await db.user.delete({ where: { id: u.id } });
  });
  it("tells of an answer asked on the phone that had papers or took its time", async () => {
    const talk = await db.assistantTalk.create({ data: { userId: owner, title: "t" } }), now = new Date();
    const asked = async (d: { place?: string; files?: object[]; took?: number; state?: string; answer?: object }) => { const { took = 1, ...x } = d; const a = await db.assistantAsk.create({ data: { talkId: talk.id, question: "سجل", place: "/ask", state: "done", createdAt: new Date(now.getTime() - took * 1000), doneAt: now, ...x } }); got.length = 0; await N.tellAnswer(a.id, send); return got.map((g) => p.opened(g.body).title); };
    expect(await asked({})).toEqual([]);
    expect(await asked({ took: 25 })).toEqual(["إجابة المساعد جاهزة"]);
    expect(await asked({ files: [{ id: 1 }], answer: { cards: [4] } })).toEqual(["الورق اتقرا ومستني تأكيدك"]);
    expect(await asked({ took: 25, state: "failed" })).toEqual(["المساعد ما قدرش يجاوب"]);
    expect(await asked({ took: 25, state: "stopped" })).toEqual([]);
    expect(await asked({ took: 25, place: "/orders" })).toEqual([]);
    await db.userPref.create({ data: { userId: owner, key: "new:notices", value: JSON.stringify({ answer: false }) } });
    expect(await asked({ took: 25 })).toEqual([]);
    await db.assistantTalk.delete({ where: { id: talk.id } });
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The owner's cards over the app's own setup (ADR 0080, #605) against a real PostgreSQL: an account made, its access
// changed, closed, given a password and deleted; a flag switched; the shift hours set — each a card first, saved on
// Approve by the screens' own functions as the owner, in Change history marked as made through the assistant. The
// owner's account keeps its standing; a password is never kept as typed; a card made on an account that moved since is
// stale; nobody but the owner gets the accounts' and the flags' tools.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("no request"); } }));

describe.skipIf(!URL)("ADR 0080: the owner's cards over accounts, flags and shift hours", () => {
  let db: typeof import("@/lib/db").prisma;
  let auth: typeof import("@/lib/server/auth");
  let tools: typeof import("@/lib/server/ai/tools");
  let A: typeof import("@/lib/server/ai/actions");
  let ownerId: number, adminId: number;
  const tag = `t${Date.now()}`;
  const PASSWORD = "Factory-2026!";

  type Ran = { ok: boolean; text: string; action?: { id: number } };
  /** A tool run as the account, as the API runs it: the input checked (and parsed) first. */
  async function run(userId: number, name: string, input: Record<string, unknown>): Promise<Ran> {
    return (await auth.actingAs(userId, async (user) => {
      const tool = tools.toolsFor({ hidden: auth.hiddenTabsOf(user), user }).find((t) => t.name === name);
      if (!tool) return { ok: false, text: `no tool ${name}` };
      const checked = tools.checkToolInput(tool, input);
      if (!checked.ok) return { ok: false, text: checked.error };
      return tool.run(checked.input, { user, hidden: auth.hiddenTabsOf(user), now: new Date(), todayISO: new Date().toISOString().slice(0, 10), toolUseId: `api_${tag}` });
    }))!;
  }
  async function approve(userId: number, card: number) {
    return (await auth.actingAs(userId, (user) => A.decideAiAction(user, card, true, tools.AI_ACTIONS)))!;
  }
  /** A card made and approved: its status and result. */
  async function made(name: string, input: Record<string, unknown>) {
    const r = await run(ownerId, name, input);
    expect(r.ok, r.text).toBe(true);
    const d = await approve(ownerId, r.action!.id);
    if (!d.ok) throw new Error(d.error);
    return d.card;
  }
  const userBy = (email: string) => db.user.findUniqueOrThrow({ where: { email } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    db = (await import("@/lib/db")).prisma;
    auth = await import("@/lib/server/auth");
    tools = await import("@/lib/server/ai/tools");
    A = await import("@/lib/server/ai/actions");
    const owner = await db.user.findFirst({ where: { isOwner: true } })
      ?? await db.user.create({ data: { email: `owner-${tag}@x.co`, name: "Owner", passwordHash: "x:y", isOwner: true, isAdmin: true } });
    ownerId = owner.id;
    adminId = (await db.user.create({ data: { email: `admin-${tag}@x.co`, name: "Admin", passwordHash: "x:y", isAdmin: true } })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("gives the accounts' and the flags' tools to the owner alone; the shift hours to an admin too", async () => {
    const names = async (id: number) => (await auth.actingAs(id, async (user) => tools.toolsFor({ hidden: auth.hiddenTabsOf(user), user }).map((t) => t.name)))!;
    const owner = await names(ownerId), admin = await names(adminId);
    for (const t of ["get_accounts", "propose_account_create", "propose_account_access", "get_feature_flags", "propose_feature_flag", "propose_shift_hours"]) expect(owner, t).toContain(t);
    for (const t of ["get_accounts", "propose_account_create", "propose_account_delete", "get_feature_flags", "propose_feature_flag"]) expect(admin, t).not.toContain(t);
    expect(admin).toContain("propose_shift_hours");
    expect((await run(adminId, "propose_account_create", { email: "a@b.co", name: "A", password: PASSWORD })).text).toBe("no tool propose_account_create");
  });

  it("makes an account on its card; the password is hashed in the card and works to sign in", async () => {
    const email = `sara-${tag}@x.co`;
    const r = await run(ownerId, "propose_account_create", { email: email.toUpperCase(), name: " Sara ", password: PASSWORD, keys: ["report.record"], screens: ["log", "tracker"], whatsapp: "+966 50 123 4567" });
    expect(r.ok, r.text).toBe(true);
    const card = await db.aiAction.findUniqueOrThrow({ where: { id: r.action!.id } });
    expect(JSON.stringify(card)).not.toContain(PASSWORD);
    expect((card.input as { password: string }).password).toMatch(/^hash:[0-9a-f]{32}:[0-9a-f]{128}:[0-9a-f]{64}$/);
    expect(await db.user.findUnique({ where: { email } })).toBeNull(); // nothing made before the tap
    const d = await approve(ownerId, r.action!.id);
    expect(d.ok && d.card.status).toBe("executed");
    const sara = await userBy(email);
    expect(sara).toMatchObject({ name: "Sara", isAdmin: false, isOwner: false, perms: "report.record", whatsapp: "966501234567" });
    expect(sara.hiddenTabs.split(",")).not.toContain("log");
    expect(sara.hiddenTabs.split(",")).toContain("shifts");
    expect(await auth.verifyPassword(PASSWORD, sara.passwordHash)).toBe(true);
    const log = await db.auditLog.findMany({ where: { table: "User", rowId: String(sara.id) } });
    expect(log.map((l) => [l.action, l.actorId, l.via])).toEqual([["insert", ownerId, "ai"]]);
    expect(JSON.stringify(log)).not.toContain(PASSWORD);
    // the same email again: refused before a card
    expect((await run(ownerId, "propose_account_create", { email, name: "Sara 2", password: PASSWORD })).text).toBe(`An account with ${email} already exists.`);
    expect((await run(ownerId, "propose_account_create", { email: `x-${tag}@x.co`, name: "X", password: "short" })).text).toMatch(/8 to 200 characters/);
    // a hash sent from outside (a password chosen around the rule) is refused; the card's own reads the same again
    const kept = (card.input as { password: string }).password;
    const forged = `hash:${"a".repeat(32)}:${"b".repeat(128)}:${"c".repeat(64)}`;
    expect((await run(ownerId, "propose_account_password", { id: sara.id, password: forged })).text).toBe("Send the password itself.");
    expect((await run(ownerId, "propose_account_password", { id: sara.id, password: `hash:${kept.slice(5, kept.lastIndexOf(":"))}:${"0".repeat(64)}` })).text).toBe("Send the password itself.");
    expect((await run(ownerId, "propose_account_create", { email: `x-${tag}@x.co`, name: "X", password: PASSWORD, keys: ["no.such"] })).text).toMatch(/No such key: no\.such/);
  });

  it("changes an account's access as named, the rest kept; stale when the account moved since the card", async () => {
    const email = `sara-${tag}@x.co`;
    await made("propose_account_access", { id: (await userBy(email)).id, add_keys: ["planLibrary.edit"], show_screens: ["shifts"], hide_screens: ["log"] });
    const sara = await userBy(email);
    expect(sara.perms.split(",").sort()).toEqual(["planLibrary.edit", "report.record"]);
    const hidden = sara.hiddenTabs.split(",");
    expect(hidden).toContain("log");
    expect(hidden).not.toContain("shifts");
    expect(hidden).not.toContain("tracker");
    expect(sara.whatsapp).toBe("966501234567");
    expect((await run(ownerId, "propose_account_access", { id: sara.id, add_keys: ["report.record"] })).text).toMatch(/^Nothing changes/);
    const r = await run(ownerId, "propose_account_access", { id: sara.id, admin: true });
    await db.user.update({ where: { id: sara.id }, data: { name: "Sara M" } });
    const d = await approve(ownerId, r.action!.id);
    expect(d.ok && d.card.status).toBe("stale");
    expect((await userBy(email)).isAdmin).toBe(false);
  });

  it("keeps the owner's account: never closed, deleted, made no admin, nor its password set on a card", async () => {
    expect((await run(ownerId, "propose_account_active", { id: ownerId, active: false })).text).toBe("The owner's account cannot be deactivated.");
    expect((await run(ownerId, "propose_account_delete", { id: ownerId })).text).toBe("The owner's account cannot be deleted.");
    expect((await run(ownerId, "propose_account_access", { id: ownerId, admin: false })).text).toBe("The owner's account keeps its admin standing.");
    expect((await run(ownerId, "propose_account_password", { id: ownerId, password: PASSWORD })).text).toMatch(/^The owner's password is set by the owner/);
    expect((await run(ownerId, "propose_account_access", { id: ownerId, whatsapp: "+201001234567" })).text).toMatch(/^The owner's WhatsApp number is set by the owner/);
    expect(await db.user.findUniqueOrThrow({ where: { id: ownerId } })).toMatchObject({ isOwner: true, active: true });
  });

  it("closes an account (signed out), sets its password (signed out), deletes it", async () => {
    const sara = await userBy(`sara-${tag}@x.co`);
    await db.session.create({ data: { id: `s-${tag}`, userId: sara.id, expiresAt: new Date(Date.now() + 86_400_000) } });
    await made("propose_account_active", { id: sara.id, active: false });
    expect((await userBy(sara.email)).active).toBe(false);
    expect(await db.session.count({ where: { userId: sara.id } })).toBe(0);
    await made("propose_account_password", { id: sara.id, password: "Another-pass-1" });
    expect(await auth.verifyPassword("Another-pass-1", (await userBy(sara.email)).passwordHash)).toBe(true);
    await made("propose_account_delete", { id: sara.id });
    expect(await db.user.findUnique({ where: { id: sara.id } })).toBeNull();
    expect((await db.auditLog.findMany({ where: { table: "User", rowId: String(sara.id) }, orderBy: { id: "asc" } })).map((l) => l.action).at(-1)).toBe("delete");
  });

  it("switches a flag and sets the shift hours on their cards", async () => {
    const r = await run(ownerId, "propose_feature_flag", { key: "whatsapp", state: "users", user_ids: [adminId], note: "Trial" });
    expect(r.ok, r.text).toBe(true);
    expect((await approve(ownerId, r.action!.id)).ok).toBe(true);
    expect(await db.featureFlag.findUniqueOrThrow({ where: { key: "whatsapp" } })).toMatchObject({ state: "users", userIds: [adminId], note: "Trial" });
    expect((await run(ownerId, "propose_feature_flag", { key: "whatsapp", state: "users", user_ids: [] })).text).toMatch(/at least one open account/);
    await made("propose_feature_flag", { key: "whatsapp", state: "off" });
    expect(await db.featureFlag.findUniqueOrThrow({ where: { key: "whatsapp" } })).toMatchObject({ state: "off", userIds: [adminId], note: "Trial" });

    expect((await run(ownerId, "propose_shift_hours", { day_shift: 0, night_shift: 11, day_overtime: 3 })).ok).toBe(false);
    const day = (await db.settings.findUnique({ where: { id: 1 } }))?.shiftShortH === 9.5 ? 9.25 : 9.5;
    await made("propose_shift_hours", { day_shift: day, night_shift: 11, day_overtime: 3 });
    expect(await db.settings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ shiftShortH: day, shiftLongH: 11, overtimeH: 3 });
    expect((await run(ownerId, "propose_shift_hours", { day_shift: day, night_shift: 11, day_overtime: 3 })).text).toBe("The shift hours already read so.");
    const viaAdmin = await run(adminId, "propose_shift_hours", { day_shift: 9, night_shift: 11, day_overtime: 3 });
    expect(viaAdmin.ok, viaAdmin.text).toBe(true);
    // the plant's days off on the same card (ADR 0083), by name; every day off is refused
    const was = (await db.settings.findUniqueOrThrow({ where: { id: 1 } })).offDays;
    try {
      await made("propose_shift_hours", { day_shift: day, night_shift: 11, day_overtime: 3, days_off: ["Friday", "Saturday"] });
      expect((await db.settings.findUniqueOrThrow({ where: { id: 1 } })).offDays).toBe("0000110");
      const all = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      expect((await run(ownerId, "propose_shift_hours", { day_shift: day, night_shift: 11, day_overtime: 3, days_off: [...all, "Sunday"] })).ok).toBe(false);
    } finally {
      await db.settings.update({ where: { id: 1 }, data: { offDays: was } });
    }
  });
});

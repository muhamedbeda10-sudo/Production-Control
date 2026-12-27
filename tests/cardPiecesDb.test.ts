import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { factoryDayISO } from "@/lib/domain/dates";

// What a card holds (#1370) against a real PostgreSQL: a list set on its card, in Change history with its reason, sent
// again to go back, and put back as it came; a card made before another change is refused.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("no request"); } }));

describe.skipIf(!URL)("what a card holds, kept", () => {
  let db: typeof import("@/lib/db").prisma;
  let auth: typeof import("@/lib/server/auth");
  let tools: typeof import("@/lib/server/ai/tools");
  let A: typeof import("@/lib/server/ai/actions");
  let lists: typeof import("@/lib/server/cardPieces").cardLists;
  let ownerId: number;
  const tag = `c${Date.now()}`;

  async function run(name: string, input: Record<string, unknown>): Promise<{ ok: boolean; text: string; action?: { id: number } }> {
    return (await auth.actingAs(ownerId, async (user) => {
      const hidden = auth.hiddenTabsOf(user), tool = tools.toolsFor({ hidden, user }).find((t) => t.name === name)!, checked = tools.checkToolInput(tool, input);
      if (!checked.ok) return { ok: false, text: checked.error };
      return tool.run(checked.input, { user, hidden, now: new Date(), todayISO: factoryDayISO(new Date()), toolUseId: `api_${tag}` });
    }))!;
  }
  const propose = async (input: Record<string, unknown>) => { const r = await run("propose_card_pieces", { kind: "machine", reason: "as Beda asked", ...input }); expect(r.ok, r.text).toBe(true); return r.action!.id; };
  const approve = async (id: number) => { const d = (await auth.actingAs(ownerId, (user) => A.decideAiAction(user, id, true, tools.AI_ACTIONS)))!; if (!d.ok) throw new Error(d.error); return d.card; };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    db = (await import("@/lib/db")).prisma;
    auth = await import("@/lib/server/auth");
    tools = await import("@/lib/server/ai/tools");
    A = await import("@/lib/server/ai/actions");
    lists = (await import("@/lib/server/cardPieces")).cardLists;
    ownerId = (await db.user.findFirst({ where: { isOwner: true } }) ?? await db.user.create({ data: { email: `owner-${tag}@x.co`, name: "Owner", passwordHash: "x:y", isOwner: true, isAdmin: true } })).id;
    await db.cardList.deleteMany({});
  });
  afterEach(async () => { await db.cardList.deleteMany({}); });
  afterAll(async () => { await db?.$disconnect(); });

  it("sets a list, keeps it with its reason, and goes back", async () => {
    const pieces = [{ id: "made", most: 6 }, { id: "lead" }];
    expect((await approve(await propose({ pieces }))).status).toBe("executed");
    expect(await lists()).toEqual({ machine: pieces });
    const line = await db.auditLog.findFirstOrThrow({ where: { table: "CardList" }, orderBy: { id: "desc" } });
    expect(line).toMatchObject({ action: "insert", subject: "machine", reason: "as Beda asked" });
    expect((await run("get_card_pieces", {})).text).toContain('"kind":"machine"');
    await approve(await propose({ as_it_came: true }));
    expect(await lists()).toEqual({});
  });
  it("turns the cards off and on for this account (#1380)", async () => {
    await db.userPref.deleteMany({ where: { userId: ownerId, key: "new:cards" } });
    const turn = async (show: boolean) => { const r = await run("propose_cards_shown", { show }); expect(r.ok, r.text).toBe(true); return approve(r.action!.id); };
    expect((await run("propose_cards_shown", { show: true })).text).toMatch(/on already/);
    expect((await turn(false)).status).toBe("executed");
    expect((await run("get_card_pieces", {})).text).toContain('"shown":false');
    expect((await turn(true)).status).toBe("executed");
    expect((await run("get_card_pieces", {})).text).toContain('"shown":true');
    await db.userPref.deleteMany({ where: { userId: ownerId, key: "new:cards" } });
  });
  it("refuses a piece the card has not, a change to nothing, and one made before another change", async () => {
    expect((await run("propose_card_pieces", { kind: "machine", reason: "x", pieces: [{ id: "road" }] })).text).toMatch(/no piece "road"/);
    expect((await run("propose_card_pieces", { kind: "machine", reason: "x" })).text).toMatch(/send pieces/);
    expect((await run("propose_card_pieces", { kind: "machine", reason: "x", as_it_came: true })).text).toMatch(/nothing to change/);
    const first = await propose({ pieces: [{ id: "lead" }] }), second = await propose({ pieces: [{ id: "made" }] });
    await approve(second);
    expect((await approve(first)).status).not.toBe("executed");
    expect(await lists()).toEqual({ machine: [{ id: "made" }] });
  });
});

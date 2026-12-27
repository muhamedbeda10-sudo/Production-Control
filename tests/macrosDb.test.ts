import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Macro } from "@/lib/domain/macros";

// A person's macros (#1367) on a real PostgreSQL: kept one at a time, two hands at once, each account its own, the older
// one kept again as the way back. Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
const macro = (id: string, name: string): Macro => ({ id, name, steps: [{ do: "open", label: "Today", to: "/today" }] });

describe.skipIf(!URL)("the macros of an account on a real database", () => {
  let M: typeof import("@/lib/server/macros"), db: typeof import("@/lib/db").prisma, a = 0, b = 0;
  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    M = await import("@/lib/server/macros");
    db = (await import("@/lib/db")).prisma;
  }, 60_000);
  beforeEach(async () => {
    await db.$executeRawUnsafe(`TRUNCATE "User" RESTART IDENTITY CASCADE`);
    [a, b] = await Promise.all(["a", "b"].map(async (n) => (await db.user.create({ data: { name: n, email: `${n}@example.com`, passwordHash: "x" } })).id));
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("keeps, renames, removes and brings back", async () => {
    await M.keepMacro(a, macro("m1", "Morning"));
    await M.keepMacro(a, macro("m1", "Early"));
    expect((await M.macrosOf(a)).map((m) => m.name)).toEqual(["Early"]);
    expect(await M.macrosOf(b)).toEqual([]);
    expect(await M.removeMacro(a, "m1")).toEqual([]);
    expect(await M.keepMacro(a, macro("m1", "Early"))).toHaveLength(1);
  });
  it("loses none of three made at once", async () => {
    await Promise.all(["m1", "m2", "m3"].map((id) => M.keepMacro(a, macro(id, id))));
    expect((await M.macrosOf(a)).map((m) => m.id).sort()).toEqual(["m1", "m2", "m3"]);
  });
  it("refuses a name kept already and leaves the list", async () => {
    await M.keepMacro(a, macro("m1", "Morning"));
    await expect(M.keepMacro(a, macro("m2", "morning"))).rejects.toThrow(/already/);
    expect(await M.macrosOf(a)).toHaveLength(1);
  });
  it("leaves what a later version kept in the text", async () => {
    await db.userPref.create({ data: { userId: a, key: "macros", value: JSON.stringify([{ id: "z", kind: "later" }]) } });
    await M.keepMacro(a, macro("m1", "Morning"));
    expect(JSON.parse((await db.userPref.findFirstOrThrow({ where: { userId: a } })).value)).toHaveLength(2);
  });
});

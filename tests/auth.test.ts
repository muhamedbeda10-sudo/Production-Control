import { describe, it, expect, vi } from "vitest";
import type { User } from "@prisma/client";

// auth.ts pulls in server-only, next/headers and the Prisma client at module
// load. None are needed by the pure crypto / permission helpers under test, so
// stub them out to keep these unit tests hermetic (no cookie store, no DB).
// `server-only` throws unless bundled under React's react-server condition,
// which vitest does not set — so it must be mocked away.
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { hashPassword, verifyPassword, hasPerm, userPerms, sessionEnd, sessionEndDue } from "@/lib/server/auth";

function mkUser(over: Partial<User> = {}): User {
  return {
    id: 1,
    email: "user@example.com",
    name: "Test User",
    passwordHash: "",
    isAdmin: false,
    perms: "",
    active: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...over,
  } as User;
}

describe("password hashing (scrypt, stored as salt:hash hex)", () => {
  it("round-trips the correct password", async () => {
    const stored = await hashPassword("s3cret-pw");
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/); // 16-byte salt : 64-byte hash
    expect(await verifyPassword("s3cret-pw", stored)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const stored = await hashPassword("right-password");
    expect(await verifyPassword("wrong-password", stored)).toBe(false);
  });

  it("is salted — the same password hashes to a different value each time", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("still checks a password stored by the old synchronous hash (same format, same parameters)", async () => {
    const { scryptSync } = await import("node:crypto");
    const stored = `00112233445566778899aabbccddeeff:${scryptSync("old-pw", "00112233445566778899aabbccddeeff", 64).toString("hex")}`;
    expect(await verifyPassword("old-pw", stored)).toBe(true);
  });

  it("rejects malformed stored values instead of throwing", async () => {
    expect(await verifyPassword("x", "")).toBe(false); // no separator
    expect(await verifyPassword("x", "onlysalt")).toBe(false); // missing hash
    expect(await verifyPassword("x", "salt:")).toBe(false); // empty hash
  });
});

describe("ADR 0009: session lifetime (SEC-8): 14 days unused, 30 days at most", () => {
  const DAY = 86_400_000;
  const signIn = new Date("2026-12-01T08:00:00Z");
  it("ends 14 days after the last use, never past 30 days from the sign-in", () => {
    expect(sessionEnd(signIn, signIn).getTime()).toBe(signIn.getTime() + 14 * DAY);
    const day20 = new Date(signIn.getTime() + 20 * DAY);
    expect(sessionEnd(signIn, day20).getTime()).toBe(signIn.getTime() + 30 * DAY);
  });

  it("moves the end once a day at most, and brings an older 30-day session under the idle rule", () => {
    const now = new Date("2026-12-10T08:00:00Z"), fresh = new Date(now.getTime() - DAY); // signed in yesterday
    expect(sessionEndDue(new Date(now.getTime() + 14 * DAY), fresh, now)).toBe(false); // just moved
    expect(sessionEndDue(new Date(now.getTime() + 13.5 * DAY), fresh, now)).toBe(false); // moved today
    expect(sessionEndDue(new Date(now.getTime() + 12 * DAY), fresh, now)).toBe(true); // used again days later
    expect(sessionEndDue(new Date(now.getTime() + 29 * DAY), fresh, now)).toBe(true); // from before the rule
  });

  it("writes nothing more once the end stands at the 30-day cap (audit review: a write on every request)", () => {
    const day20 = new Date(signIn.getTime() + 20 * DAY), cap = new Date(signIn.getTime() + 30 * DAY);
    expect(sessionEndDue(cap, signIn, day20)).toBe(false);
    expect(sessionEndDue(cap, signIn, new Date(signIn.getTime() + 29 * DAY))).toBe(false);
    // the day the cap is first reached, from an end set 14 days after day 15: moved once, to the cap
    expect(sessionEndDue(new Date(signIn.getTime() + 29.5 * DAY), signIn, day20)).toBe(false); // under a day away
    expect(sessionEndDue(new Date(signIn.getTime() + 28 * DAY), signIn, day20)).toBe(true);
  });
});

describe("permission checks", () => {
  it("an admin follows their ticks like everyone else", () => {
    const admin = mkUser({ isAdmin: true, perms: "cut.edit" });
    expect(hasPerm(admin, "cut.edit")).toBe(true);
    // unticked: not allowed, admin or not
    expect(hasPerm(admin, "closeout.edit")).toBe(false);
  });

  it("a key outside the catalog (nothing to tick) stays admin-only", () => {
    expect(hasPerm(mkUser({ isAdmin: true, perms: "" }), "not.a.key")).toBe(true);
    expect(hasPerm(mkUser({ perms: "cut.edit" }), "not.a.key")).toBe(false);
  });

  it("a non-admin is gated strictly by their perms CSV", () => {
    const u = mkUser({ perms: "cut.edit,plans.import" });
    expect(hasPerm(u, "cut.edit")).toBe(true);
    expect(hasPerm(u, "plans.import")).toBe(true);
    expect(hasPerm(u, "closeout.edit")).toBe(false);
  });

  it("an old tracker-column key holds Fabrication's merged key; a removed screen's key holds nothing", () => {
    expect(hasPerm(mkUser({ perms: "tracker.cut" }), "cut.edit")).toBe(true);
    const u = mkUser({ perms: "tracker.weld,welding.edit,tracker.status" });
    expect(hasPerm(u, "cut.edit")).toBe(false);
    expect(hasPerm(u, "welding.edit")).toBe(false); // the Floor pages' record key is gone with them
  });

  it("userPerms drops unknown keys", () => {
    const set = userPerms(mkUser({ perms: "cut.edit,bogus.key" }));
    expect(set.has("cut.edit")).toBe(true);
    expect(set.has("bogus.key")).toBe(false);
  });

  it("userPerms drops the retired tracker.edit key (its successors left with the trackers' editing)", () => {
    expect([...userPerms(mkUser({ perms: "tracker.edit" }))]).toEqual([]);
  });
});

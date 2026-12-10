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

import { hashPassword, verifyPassword, hasPerm, canEditDept, userPerms, sessionEnd, sessionEndDue } from "@/lib/server/auth";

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

describe("session lifetime (SEC-8): 14 days unused, 30 days at most", () => {
  const DAY = 86_400_000;
  const signIn = new Date("2026-12-01T08:00:00Z");
  it("ends 14 days after the last use, never past 30 days from the sign-in", () => {
    expect(sessionEnd(signIn, signIn).getTime()).toBe(signIn.getTime() + 14 * DAY);
    const day20 = new Date(signIn.getTime() + 20 * DAY);
    expect(sessionEnd(signIn, day20).getTime()).toBe(signIn.getTime() + 30 * DAY);
  });

  it("moves the end once a day at most, and brings an older 30-day session under the idle rule", () => {
    const now = new Date("2026-12-10T08:00:00Z");
    expect(sessionEndDue(new Date(now.getTime() + 14 * DAY), now)).toBe(false); // just moved
    expect(sessionEndDue(new Date(now.getTime() + 13.5 * DAY), now)).toBe(false); // moved today
    expect(sessionEndDue(new Date(now.getTime() + 12 * DAY), now)).toBe(true); // used again days later
    expect(sessionEndDue(new Date(now.getTime() + 29 * DAY), now)).toBe(true); // from before the rule
  });
});

describe("permission checks", () => {
  it("an admin follows their ticks like everyone else", () => {
    const admin = mkUser({ isAdmin: true, perms: "cut.edit" });
    expect(hasPerm(admin, "cut.edit")).toBe(true);
    // unticked: not allowed, admin or not
    expect(hasPerm(admin, "tracker.delivered")).toBe(false);
    expect(canEditDept(admin, "Welding")).toBe(false);
  });

  it("the transformers' Delivered is a key like any other", () => {
    expect(hasPerm(mkUser({ isAdmin: true, perms: "" }), "tracker.delivered")).toBe(false);
    expect(hasPerm(mkUser({ isAdmin: true, perms: "tracker.delivered" }), "tracker.delivered")).toBe(true);
    expect(hasPerm(mkUser({ perms: "tracker.delivered" }), "tracker.delivered")).toBe(true);
  });

  it("a key outside the catalog (nothing to tick) stays admin-only", () => {
    expect(hasPerm(mkUser({ isAdmin: true, perms: "" }), "not.a.key")).toBe(true);
    expect(hasPerm(mkUser({ perms: "cut.edit" }), "not.a.key")).toBe(false);
  });

  it("a non-admin is gated strictly by their perms CSV", () => {
    const u = mkUser({ perms: "cut.edit,tracker.status" });
    expect(hasPerm(u, "cut.edit")).toBe(true);
    expect(hasPerm(u, "tracker.status")).toBe(true);
    expect(hasPerm(u, "painting.edit")).toBe(false);
  });

  it("an old tracker-column key holds its department's merged key", () => {
    const u = mkUser({ perms: "tracker.weld" });
    expect(hasPerm(u, "welding.edit")).toBe(true);
    expect(hasPerm(u, "cut.edit")).toBe(false);
  });

  it("canEditDept maps a dept to its <dept>.edit key", () => {
    const u = mkUser({ perms: "welding.edit" });
    expect(canEditDept(u, "Welding")).toBe(true); // welding.edit
    expect(canEditDept(u, "Cut")).toBe(false); // needs cut.edit
  });

  it("userPerms drops unknown keys", () => {
    const set = userPerms(mkUser({ perms: "cut.edit,bogus.key" }));
    expect(set.has("cut.edit")).toBe(true);
    expect(set.has("bogus.key")).toBe(false);
  });

  it("userPerms expands the retired tracker.edit key to its successors", () => {
    const set = userPerms(mkUser({ perms: "tracker.edit" }));
    expect(set.has("tracker.status")).toBe(true);
    expect(set.has("tracker.components")).toBe(true);
    expect(set.has("tracker.qty")).toBe(true);
  });
});

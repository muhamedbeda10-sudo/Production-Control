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

import { hashPassword, verifyPassword, hasPerm, canEditDept, userPerms } from "@/lib/server/auth";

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
  it("round-trips the correct password", () => {
    const stored = hashPassword("s3cret-pw");
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/); // 16-byte salt : 64-byte hash
    expect(verifyPassword("s3cret-pw", stored)).toBe(true);
  });

  it("rejects a wrong password", () => {
    const stored = hashPassword("right-password");
    expect(verifyPassword("wrong-password", stored)).toBe(false);
  });

  it("is salted — the same password hashes to a different value each time", () => {
    expect(hashPassword("same")).not.toBe(hashPassword("same"));
  });

  it("rejects malformed stored values instead of throwing", () => {
    expect(verifyPassword("x", "")).toBe(false); // no separator
    expect(verifyPassword("x", "onlysalt")).toBe(false); // missing hash
    expect(verifyPassword("x", "salt:")).toBe(false); // empty hash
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
    const u = mkUser({ perms: "cut.edit,tracker.prep" });
    expect(hasPerm(u, "cut.edit")).toBe(true);
    expect(hasPerm(u, "tracker.prep")).toBe(true);
    expect(hasPerm(u, "closeout.edit")).toBe(false);
  });

  it("an old tracker-column key holds Fabrication's merged key; a removed screen's key holds nothing", () => {
    expect(hasPerm(mkUser({ perms: "tracker.cut" }), "cut.edit")).toBe(true);
    const u = mkUser({ perms: "tracker.weld,welding.edit,tracker.status" });
    expect(hasPerm(u, "cut.edit")).toBe(false);
    expect(canEditDept(u, "Welding")).toBe(false); // the Floor pages' record key is gone with them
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

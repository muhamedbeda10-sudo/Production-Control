import { beforeEach, describe, expect, it, vi } from "vitest";

// Deleting an account from Users & Permissions (app/admin/users/actions.ts):
// refused while the assistant's changes name the person — the cascade
// would take the assistant's log with it — so the account is deactivated
// instead.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      user: { findUnique: fn(), delete: fn() },
      aiAction: { count: fn() },
    },
    requireOwner: fn(),
    me: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, requireOwner: h.requireOwner, hasPerm: () => false, hiddenTabsOf: () => new Set(), hashPassword: (s: string) => `hashed:${s}` }));

import { createUser, deleteUser } from "@/app/admin/users/actions";
import { forbiddenText } from "@/lib/server/access";

const form = (id: number) => { const fd = new FormData(); fd.set("id", String(id)); return fd; };

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 1, name: "Mohamed", isOwner: true });
  h.requireOwner.mockResolvedValue({ user: { id: 1, name: "Mohamed", isOwner: true } });
  h.prisma.user.findUnique.mockResolvedValue({ id: 7, name: "Sara", isOwner: false });
  h.prisma.aiAction.count.mockResolvedValue(0);
});

describe("deleteUser", () => {
  it("is the owner's alone: anyone else is told so, by what they tried (ADR 0035)", async () => {
    h.me.mockResolvedValue({ id: 2, name: "Sara", isOwner: false, isAdmin: true });
    expect(await deleteUser(form(7))).toEqual({ ok: false, code: "forbidden", error: forbiddenText("accounts.manage") });
    expect(h.prisma.user.delete).not.toHaveBeenCalled();
  });

  it("refuses an id that is not one before reading anything", async () => {
    expect(await deleteUser(form(0))).toMatchObject({ ok: false, code: "invalid", error: "Invalid user." });
    expect(h.prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("refuses while assistant changes name the person, with the count", async () => {
    h.prisma.aiAction.count.mockResolvedValue(2);
    expect(await deleteUser(form(7))).toEqual({
      ok: false,
      code: "invalid",
      error: "They are on 2 assistant change(s) — deactivate the account instead of deleting it, so that history keeps its person.",
    });
    expect(h.prisma.aiAction.count).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(h.prisma.user.delete).not.toHaveBeenCalled();
  });

  it("deletes an account nothing names", async () => {
    expect(await deleteUser(form(7))).toEqual({ ok: true, data: undefined });
    expect(h.prisma.user.delete).toHaveBeenCalledWith({ where: { id: 7 } });
  });

  it("still keeps the owner's and its own account, before any counting", async () => {
    h.prisma.user.findUnique.mockResolvedValue({ id: 1, name: "Mohamed", isOwner: true });
    expect(await deleteUser(form(1))).toEqual({ ok: false, code: "forbidden", error: "The owner's account cannot be deleted." });
    expect(h.prisma.aiAction.count).not.toHaveBeenCalled();
    expect(h.prisma.user.delete).not.toHaveBeenCalled();
  });
});

describe("createUser", () => {
  it("refuses text longer than its field rather than cutting it and saving another address", async () => {
    const fd = new FormData();
    fd.set("email", `${"a".repeat(320)}@x.co`);
    fd.set("name", "Sara");
    fd.set("password", "long enough");
    expect(await createUser(fd)).toMatchObject({ ok: false, code: "invalid", error: "The email is longer than 320 characters." });
  });
});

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
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ requireOwner: h.requireOwner, hashPassword: (s: string) => `hashed:${s}` }));

import { deleteUser } from "@/app/admin/users/actions";

const form = (id: number) => { const fd = new FormData(); fd.set("id", String(id)); return fd; };

beforeEach(() => {
  vi.clearAllMocks();
  h.requireOwner.mockResolvedValue({ user: { id: 1, name: "Mohamed", isOwner: true } });
  h.prisma.user.findUnique.mockResolvedValue({ id: 7, name: "Sara", isOwner: false });
  h.prisma.aiAction.count.mockResolvedValue(0);
});

describe("deleteUser", () => {
  it("refuses while assistant changes name the person, with the count", async () => {
    h.prisma.aiAction.count.mockResolvedValue(2);
    expect(await deleteUser(form(7))).toEqual({
      ok: false,
      error: "They are on 2 assistant change(s) — deactivate the account instead of deleting it, so that history keeps its person.",
    });
    expect(h.prisma.aiAction.count).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(h.prisma.user.delete).not.toHaveBeenCalled();
  });

  it("deletes an account nothing names", async () => {
    expect(await deleteUser(form(7))).toEqual({ ok: true });
    expect(h.prisma.user.delete).toHaveBeenCalledWith({ where: { id: 7 } });
  });

  it("still keeps the owner's and its own account, before any counting", async () => {
    h.prisma.user.findUnique.mockResolvedValue({ id: 1, name: "Mohamed", isOwner: true });
    expect(await deleteUser(form(1))).toEqual({ ok: false, error: "The owner's account cannot be deleted." });
    expect(h.prisma.aiAction.count).not.toHaveBeenCalled();
    expect(h.prisma.user.delete).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's tool for password resets — the owner's alone: who may,
// what the card says, the screen's own action with the fields its form
// posts, and the password made by the app — against stubbed actions.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      user: { findFirst: fn(), findMany: fn(), findUnique: fn() },
      session: { count: fn() },
    },
    snap: { readUserAccess: fn(), restoreUserAccess: fn() },
    users: { createUser: fn(), deleteUser: fn(), setUserActive: fn(), updateUserPerms: fn(), resetUserPassword: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/rowSnapshots", () => h.snap);
vi.mock("@/app/admin/users/actions", () => h.users);

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { checkToolInput } from "@/lib/server/ai/input";
import { PASSWORD_TOOLS, resetUserPasswordTool, temporaryPassword } from "@/lib/server/ai/tools/passwords";
import { ACCESS_PERM_KEYS } from "@/lib/domain/permissions";

const user = (o: Partial<User> = {}) => ({ id: 1, name: "Sara", isAdmin: false, isOwner: false, perms: "", hiddenTabs: "", ...o }) as User;
const ctxOf = (u: User): ToolCtx => ({ user: u, hidden: new Set(), now: new Date("2026-11-06T08:00:00Z"), todayISO: "2026-11-06", conversationId: 1, automationId: null });
const admin = ctxOf(user({ isAdmin: true, perms: ACCESS_PERM_KEYS.join(",") }));
const ownerUser = user({ id: 2, name: "Mohamed", isOwner: true, isAdmin: true, perms: ACCESS_PERM_KEYS.join(",") });
const owner = ctxOf(ownerUser);
const fdOf = (m: ReturnType<typeof vi.fn>, call = 0) => m.mock.calls[call][0] as FormData;
const parsed = <I,>(tool: Parameters<typeof checkToolInput<I>>[0], raw: unknown): I => {
  const c = checkToolInput<I>(tool, raw);
  if (!c.ok) throw new Error(c.error);
  return c.input;
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(h.users)) f.mockResolvedValue({ ok: true });
  h.prisma.user.findMany.mockResolvedValue([]);
});

describe("reset_user_password", () => {
  const ahmed = { id: 7, name: "Ahmed", email: "ahmed@atc.com", isOwner: false, active: true };

  it("is the owner's alone, never in an automation, and waits for a click", async () => {
    expect(PASSWORD_TOOLS.map((t) => t.name)).toEqual(["reset_user_password"]);
    for (const t of PASSWORD_TOOLS) expect(t.ownerOnly).toBe(true);
    for (const t of PASSWORD_TOOLS) expect(t.liveOnly).toBe(true);
    expect(resetUserPasswordTool.risk).toBe("destructive");
    expect(await resetUserPasswordTool.describe({ user: "ahmed@atc.com" }, admin)).toEqual({ error: "Only the owner manages users and permissions." });
  });

  it("takes no password from the chat — the schema has no field for one", () => {
    expect(Object.keys(resetUserPasswordTool.schema.properties ?? {})).toEqual(["user"]);
    expect(() => parsed(resetUserPasswordTool, { user: "ahmed@atc.com", password: "letmein123" })).toThrow();
  });

  it("makes a strong readable password itself, sets it through the screen's action and shows it once", async () => {
    h.prisma.user.findFirst.mockResolvedValue(ahmed);
    h.prisma.session.count.mockResolvedValue(2);
    const input = parsed(resetUserPasswordTool, { user: "ahmed@atc.com" });
    expect(await resetUserPasswordTool.describe(input, owner)).toMatchObject({
      title: "Reset Ahmed's password",
      changes: [{ label: "Ahmed — password" }, { label: "Ahmed — signed in", before: "2 sessions", after: "signed out" }],
      snapshot: { id: 7, email: "ahmed@atc.com", active: true },
    });
    const out = await resetUserPasswordTool.execute(input, owner);
    const fd = fdOf(h.users.resetUserPassword);
    const password = String(fd.get("password"));
    expect(fd.get("id")).toBe("7");
    expect(password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{4}-[A-HJ-NP-Za-km-np-z2-9]{4}-[A-HJ-NP-Za-km-np-z2-9]{4}$/);
    expect(out).toEqual({ ok: true, message: expect.not.stringContaining(password), secret: { label: "Ahmed's temporary password", value: password } });
    expect(out.message).toContain("signed out");
    expect(out.undo).toBeUndefined();
  });

  it("never resets the owner's own password", async () => {
    h.prisma.user.findFirst.mockResolvedValue({ id: 2, name: "Mohamed", email: "owner@atc.com", isOwner: true, active: true });
    expect(await resetUserPasswordTool.describe({ user: "owner@atc.com" }, owner)).toEqual({ error: expect.stringContaining("Your own password") });
    expect(await resetUserPasswordTool.execute({ user: "owner@atc.com" }, owner)).toMatchObject({ ok: false });
    expect(h.users.resetUserPassword).not.toHaveBeenCalled();
  });

  it("names an unknown or ambiguous account", async () => {
    h.prisma.user.findFirst.mockResolvedValue(null);
    h.prisma.user.findMany.mockResolvedValue([ahmed, { ...ahmed, id: 8 }]);
    expect(await resetUserPasswordTool.describe({ user: "Ahmed" }, owner)).toEqual({ error: "More than one account is called Ahmed — use the email." });
    h.prisma.user.findMany.mockResolvedValue([]);
    expect(await resetUserPasswordTool.describe({ user: "Nobody" }, owner)).toMatchObject({ error: expect.stringContaining("No account Nobody") });
  });

  it("the temporary passwords differ and are 14 characters", () => {
    const a = new Set(Array.from({ length: 50 }, temporaryPassword));
    expect(a.size).toBe(50);
    for (const p of a) expect(p).toHaveLength(14);
  });
});

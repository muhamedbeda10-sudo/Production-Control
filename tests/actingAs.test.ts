import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { code, sourceFiles } from "./guards/ratchet";

// A call from outside the browser acts as a person (ADR 0076): inside actingAs every gate and the audit log see
// that person and no session cookie is read; outside it nothing changes. Only the API, for the account of a valid
// token, may enter it.

const h = vi.hoisted(() => ({ findUser: vi.fn(), cookies: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: h.cookies }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: h.findUser }, session: { findUnique: vi.fn(async () => null) } } }));

const { actingAs, actingUser, getCurrentUser } = await import("@/lib/server/auth");
const { currentAuditActor, runViaAi } = await import("@/lib/server/auditActor");

const sara = { id: 7, name: "Sara", email: "s@x", isOwner: false, isAdmin: false, perms: "report.record", hiddenTabs: "", active: true };

describe("ADR 0076: acting as the account an API token proved", () => {
  it("makes that person the current user and the audit actor, without reading a session", async () => {
    h.cookies.mockReset();
    h.findUser.mockResolvedValue(sara);
    const seen = await actingAs(7, async (u) => ({ me: await getCurrentUser(), actor: await currentAuditActor(), viaAi: await runViaAi(currentAuditActor), u }));
    expect(seen?.me).toMatchObject({ id: 7, name: "Sara" });
    expect(seen?.u.id).toBe(7);
    expect(seen?.actor).toEqual({ id: 7, name: "Sara", via: null });
    expect(seen?.viaAi).toEqual({ id: 7, name: "Sara", via: "ai" });
    expect(h.cookies).not.toHaveBeenCalled();
    expect(actingUser()).toBeNull();
  });
  it("runs nothing for an account that is gone or deactivated", async () => {
    const fn = vi.fn();
    h.findUser.mockResolvedValueOnce(null);
    expect(await actingAs(7, fn)).toBeNull();
    h.findUser.mockResolvedValueOnce({ ...sara, active: false });
    expect(await actingAs(7, fn)).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });
  it("gives the owner every right, as a signed-in owner has", async () => {
    h.findUser.mockResolvedValue({ ...sara, isOwner: true, perms: "" });
    const me = await actingAs(1, async () => getCurrentUser());
    expect(me?.isAdmin).toBe(true);
    expect(me?.perms).toContain("report.record");
  });
  it("ADR 0113: is entered only by the API, for the account of a valid token, and by the assistant to prepare a card", () => {
    const callers = sourceFiles(["app", "lib", "components"]).filter((f) => /\bactingAs\s*\(/.test(code(f)));
    expect([...callers].sort()).toEqual(["lib/server/apiTokens.ts", "lib/server/assistant/cards.ts"]);
    // ADR 0142: for the person who asked alone, around a tool that prepares, and to compare the papers that wait beside a
    // new one again (#1419: it prepares too); the press runs as the signed-in person
    const cards = readFileSync("lib/server/assistant/cards.ts", "utf8");
    expect(cards.match(/\bactingAs\([^,]*,/g)).toEqual(["actingAs(d.userId,", "actingAs(d.userId,"]);
    expect(cards).toMatch(/actingAs\(d\.userId, \(user\) => relook\(user, /);
    expect(cards).toMatch(/actingAs\(d\.userId, async \(user\) => \{[^}]*return tool\.run\(/);
    // ADR 0076: the token's hash found, and only an active one (not revoked, not past its end) runs
    const api = readFileSync("lib/server/apiTokens.ts", "utf8");
    expect(api).toMatch(/where: \{ hash: hashOf\(token\) \}/);
    expect(api).toMatch(/apiTokenState\(row, now\) !== "active"/);
  });
});

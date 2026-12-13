import { describe, expect, it, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

// The API's gate (ADR 0076): a request runs as the account of a valid token, and nothing runs without one.

const h = vi.hoisted(() => ({ findToken: vi.fn(), updateToken: vi.fn(async () => ({})), findUser: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn(() => { throw new Error("no cookie is read"); }) }));
vi.mock("@/lib/db", () => ({
  prisma: { apiToken: { findUnique: h.findToken, update: h.updateToken }, user: { findUnique: h.findUser }, session: { findUnique: vi.fn() } },
}));

const { apiCall } = await import("@/lib/server/apiTokens");
const { getCurrentUser } = await import("@/lib/server/auth");

const TOKEN = `atc_${"0f".repeat(32)}`;
const req = (auth?: string) => new Request("https://atc.example/api/v1/me", { headers: auth ? { authorization: auth } : {} });
const sara = { id: 7, name: "Sara", email: "s@x", isOwner: false, isAdmin: false, perms: "report.record", hiddenTabs: "", active: true };
const tokenRow = (o: Partial<{ id: number; revokedAt: Date | null; expiresAt: Date; lastUsedAt: Date | null }> = {}) => ({
  id: 1, userId: 7, hash: createHash("sha256").update(TOKEN).digest("hex"), revokedAt: null, expiresAt: new Date(Date.now() + 86_400_000), lastUsedAt: null, ...o,
});
const whoAmI = async () => Response.json({ id: (await getCurrentUser())?.id });

beforeEach(() => {
  h.findToken.mockReset();
  h.findUser.mockReset();
  h.updateToken.mockClear();
});

describe("ADR 0076: the API's token", () => {
  it("refuses a request with no token, an unknown, a revoked or an ended one", async () => {
    const fn = vi.fn();
    expect((await apiCall(req(), fn)).status).toBe(401);
    h.findToken.mockResolvedValueOnce(null);
    expect((await apiCall(req(`Bearer ${TOKEN}`), fn)).status).toBe(401);
    h.findToken.mockResolvedValueOnce(tokenRow({ revokedAt: new Date() }));
    expect((await apiCall(req(`Bearer ${TOKEN}`), fn)).status).toBe(401);
    h.findToken.mockResolvedValueOnce(tokenRow({ expiresAt: new Date(Date.now() - 1) }));
    expect((await apiCall(req(`Bearer ${TOKEN}`), fn)).status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
  });
  it("looks the token up by its hash and runs as its account, noting its use", async () => {
    h.findToken.mockResolvedValueOnce(tokenRow({ id: 11 }));
    h.findUser.mockResolvedValueOnce(sara);
    const r = await apiCall(req(`Bearer ${TOKEN}`), whoAmI);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: 7 });
    expect(h.findToken).toHaveBeenCalledWith({ where: { hash: tokenRow().hash } });
    expect(h.updateToken).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 11 } }));
  });
  it("runs nothing for a deactivated account", async () => {
    h.findToken.mockResolvedValueOnce(tokenRow({ id: 12 }));
    h.findUser.mockResolvedValueOnce({ ...sara, active: false });
    const fn = vi.fn();
    expect((await apiCall(req(`Bearer ${TOKEN}`), fn)).status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
  });
  it("answers 429 past the calls a minute", async () => {
    h.findToken.mockResolvedValue(tokenRow({ id: 13, lastUsedAt: new Date() }));
    h.findUser.mockResolvedValue(sara);
    const codes: number[] = [];
    for (let i = 0; i < 121; i++) codes.push((await apiCall(req(`Bearer ${TOKEN}`), whoAmI)).status);
    expect(codes.filter((c) => c === 200)).toHaveLength(120);
    expect(codes.at(-1)).toBe(429);
  });
  it("answers 500, not the error, when the call throws", async () => {
    h.findToken.mockResolvedValueOnce(tokenRow({ id: 14 }));
    h.findUser.mockResolvedValueOnce(sara);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await apiCall(req(`Bearer ${TOKEN}`), async () => { throw new Error("secret detail"); });
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("secret detail");
    err.mockRestore();
  });
});

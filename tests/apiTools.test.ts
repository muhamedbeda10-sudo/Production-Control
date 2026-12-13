import { describe, expect, it, vi } from "vitest";

// The API is the assistant's tools (ADR 0076): only the ones open to the account, each input checked against its
// schema, the account's right on the input's line, and a proposal answered as its card.

const h = vi.hoisted(() => ({
  run: vi.fn(), allowed: vi.fn(() => true), decide: vi.fn(), settings: { enabled: true, actionsPaused: false },
  access: vi.fn(async (): Promise<unknown> => ({ enabled: true })), card: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { aiAction: { findFirst: h.card } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set<string>(), userPerms: () => new Set(["report.record"]) }));
vi.mock("@/lib/server/ai/access", () => ({ assistantFor: async () => ({ on: !!((await h.access()) as { enabled?: boolean } | null)?.enabled, settings: h.settings }) }));
vi.mock("@/lib/server/apiTokens", () => ({
  apiAnswer: (body: unknown, status = 200) => Response.json(body, { status }),
  apiRefusal: (status: number, code: string, error: string) => Response.json({ error, code }, { status }),
}));
const read = async (r: Response) => ({ status: r.status, body: await r.json() });
vi.mock("@/lib/server/ai/actions", () => ({ decideAiAction: h.decide }));
vi.mock("@/lib/server/ai/tools/types", () => ({ toolAllowed: h.allowed }));
vi.mock("@/lib/server/ai/tools", () => ({
  AI_ACTIONS: new Map(),
  checkToolInput: (_t: unknown, raw: Record<string, unknown>) => (typeof raw.day === "string" ? { ok: true, input: raw } : { ok: false, error: "day: required" }),
  toolsFor: () => [{ name: "get_day", kind: "read", title: "Day", description: "A day", schema: { type: "object" }, run: h.run }],
}));

const { apiRunTool, apiToolList, apiDecide } = await import("@/lib/server/ai/api");
const user = { id: 7, name: "Sara", isOwner: false } as never;

describe("ADR 0076: the API runs the assistant's tools", () => {
  it("lists the tools open to the account with their input schema", async () => {
    const r = await read(await apiToolList(user));
    expect(r.body).toEqual({ tools: [{ name: "get_day", kind: "read", title: "Day", description: "A day", domain: null, input: { type: "object" } }] });
  });
  it("refuses a tool not open to it, and an input its schema refuses", async () => {
    expect((await apiRunTool(user, "propose_secret", {}, null)).status).toBe(404);
    expect((await apiRunTool(user, "get_day", {}, null)).status).toBe(400);
    expect(h.run).not.toHaveBeenCalled();
  });
  it("refuses an input on a line the account has no right on", async () => {
    h.allowed.mockReturnValueOnce(false);
    expect((await apiRunTool(user, "get_day", { day: "2026-12-12" }, "MB")).status).toBe(403);
    expect(h.run).not.toHaveBeenCalled();
  });
  it("answers the tool's text, read as JSON when it is, with the line on screen", async () => {
    h.run.mockResolvedValueOnce({ ok: true, text: '{"units":3}', links: [{ label: "Log", href: "/log" }] });
    const r = await read(await apiRunTool(user, "get_day", { day: "2026-12-12" }, "LV"));
    expect(r).toEqual({ status: 200, body: { ok: true, text: '{"units":3}', data: { units: 3 }, links: [{ label: "Log", href: "/log" }], card: null } });
    expect(h.run.mock.calls[0][1]).toMatchObject({ user, conversationId: null, line: "LV" });
  });
  it("is closed while the assistant is off for the account", async () => {
    h.access.mockResolvedValueOnce({ enabled: false });
    expect((await apiToolList(user)).status).toBe(403);
    h.access.mockResolvedValueOnce(null);
    expect((await apiRunTool(user, "get_day", { day: "2026-12-12" }, null)).status).toBe(403);
  });
  it("marks a call's card as the API's, and answers a fixed sentence for a thrown error", async () => {
    h.run.mockResolvedValueOnce({ ok: true, text: "for the chat's model", action: { id: 9, title: "Void row 3" } });
    const r = await read(await apiRunTool(user, "get_day", { day: "2026-12-12" }, null));
    expect(h.run.mock.calls.at(-1)![1].toolUseId).toMatch(/^api_/);
    expect(r.body).toMatchObject({ card: { id: 9 }, text: expect.stringContaining("POST /api/v1/cards/9") });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    h.run.mockRejectedValueOnce(new Error("relation \"Secret\" does not exist"));
    const failed = await read(await apiRunTool(user, "get_day", { day: "2026-12-12" }, null));
    expect(JSON.stringify(failed.body)).not.toContain("Secret");
    err.mockRestore();
  });
  it("decides only the API's own cards, through the cards' own decision", async () => {
    h.card.mockResolvedValueOnce(null);
    expect((await apiDecide(user, 5, true)).status).toBe(404);
    h.card.mockResolvedValueOnce({ toolUseId: "toolu_chat" });
    expect((await apiDecide(user, 5, true)).status).toBe(403);
    expect(h.decide).not.toHaveBeenCalled();
    h.card.mockResolvedValueOnce({ toolUseId: "api_x" });
    h.decide.mockResolvedValueOnce({ ok: false, error: "The owner has paused the assistant's changes." });
    expect((await apiDecide(user, 5, true)).status).toBe(409);
    h.card.mockResolvedValueOnce({ toolUseId: "api_x" });
    h.decide.mockResolvedValueOnce({ ok: true, card: { id: 5, status: "executed" } });
    expect(await read(await apiDecide(user, 5, true))).toEqual({ status: 200, body: { card: { id: 5, status: "executed" } } });
    expect(h.decide).toHaveBeenCalledWith(user, 5, true, expect.any(Map));
  });
});

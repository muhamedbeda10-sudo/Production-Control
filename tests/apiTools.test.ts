import { describe, expect, it, vi } from "vitest";

// The API is the assistant's tools (ADR 0075): only the ones open to the account, each input checked against its
// schema, the account's right on the input's line, and a proposal answered as its card.

const h = vi.hoisted(() => ({ run: vi.fn(), allowed: vi.fn(() => true), decide: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set<string>(), userPerms: () => new Set(["report.record"]) }));
vi.mock("@/lib/server/ai/access", () => ({ getAiSettings: async () => ({ actionsPaused: false }) }));
vi.mock("@/lib/server/ai/actions", () => ({ decideAiAction: h.decide }));
vi.mock("@/lib/server/ai/tools/types", () => ({ toolAllowed: h.allowed }));
vi.mock("@/lib/server/ai/tools", () => ({
  AI_ACTIONS: new Map(),
  checkToolInput: (_t: unknown, raw: Record<string, unknown>) => (typeof raw.day === "string" ? { ok: true, input: raw } : { ok: false, error: "day: required" }),
  toolsFor: () => [{ name: "get_day", kind: "read", title: "Day", description: "A day", schema: { type: "object" }, run: h.run }],
}));

const { apiRunTool, apiToolList, apiDecide } = await import("@/lib/server/ai/api");
const user = { id: 7, name: "Sara" } as never;

describe("ADR 0075: the API runs the assistant's tools", () => {
  it("lists the tools open to the account with their input schema", async () => {
    const r = await apiToolList(user);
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
    const r = await apiRunTool(user, "get_day", { day: "2026-12-12" }, "LV");
    expect(r).toEqual({ status: 200, body: { ok: true, text: '{"units":3}', data: { units: 3 }, links: [{ label: "Log", href: "/log" }], card: null } });
    expect(h.run.mock.calls[0][1]).toMatchObject({ user, conversationId: null, line: "LV" });
  });
  it("answers a failed look-up as one, never a throw", async () => {
    h.run.mockRejectedValueOnce(new Error("planner down"));
    const r = await apiRunTool(user, "get_day", { day: "2026-12-12" }, null);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ ok: false, text: "The look-up failed: planner down" });
  });
  it("decides only through the cards' own decision", async () => {
    h.decide.mockResolvedValueOnce({ ok: false, error: "That card is not there any more." });
    expect(await apiDecide(user, 5, true)).toEqual({ status: 404, body: { error: "That card is not there any more.", code: "not-found" } });
    expect(h.decide).toHaveBeenCalledWith(user, 5, true, expect.any(Map));
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ chat: {} as Record<string, unknown>,
  reserve: vi.fn(), ask: vi.fn(), messages: vi.fn(), usage: vi.fn(), transaction: vi.fn(),
  message: vi.fn(), update: vi.fn(), find: vi.fn(), line: vi.fn(), hidden: new Set<string>(),
  unreported: vi.fn(), reported: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  aiUsage: { update: h.usage }, aiConversation: { update: h.update, findFirst: h.find }, aiMessage: { create: h.message }, aiAction: { updateMany: h.reported }, $transaction: h.transaction,
} }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => ({ id: 1, name: "Sara" }), hasPerm: () => false, hiddenTabsOf: () => h.hidden }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: h.line }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: async () => ({ ok: true }), apiKeyOf: () => "test", getAiSettings: async () => ({ maxCalls: 14, actionsPaused: false, ...h.chat }) }));
vi.mock("@/lib/server/ai/chatReservation", () => ({ reserveChatTurn: h.reserve }));
vi.mock("@/lib/server/ai/agent", () => ({ ask: h.ask, questionMessages: h.messages }));
vi.mock("@/lib/server/ai/tools", () => ({ toolsFor: () => [{ name: "query_database" }] }));
vi.mock("@/lib/server/ai/actions", () => ({ unreportedActions: h.unreported }));
import { POST } from "@/app/api/ai/chat/route";

beforeEach(() => {
  h.chat = {};
  vi.resetAllMocks();
  h.line.mockResolvedValue("LV");
  h.hidden.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.reserve.mockResolvedValue({ conversation: { id: 4, title: "Chat", model: "claude-opus-5-5" }, usage: { id: 5 } });
  h.messages.mockReturnValue([]);
  h.usage.mockResolvedValue({});
  h.ask.mockResolvedValue({ tokens: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 1, queries: 0, added: [], text: "Answer", firstTokenMs: 420, totalMs: 3100, costUsd: 0.0003 });
  h.transaction.mockResolvedValue([]);
  h.find.mockResolvedValue(null);
  h.unreported.mockResolvedValue({ note: null, ids: [] });
  h.reported.mockReturnValue("reported");
});
const ask = (body: object) => POST(new Request("http://localhost/api/ai/chat", { method: "POST", body: JSON.stringify(body) }));
function request() {
  return new Request("http://localhost/api/ai/chat", { method: "POST", body: JSON.stringify({ question: "إيه المتأخر هنا؟", page: { path: "/tracker", filters: { month: "October 2026", password: "not forwarded" } } }) });
}
async function events(response: Response) {
  return (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
}

describe("the AI chat route", () => {
  it("sends selected line and sanitized page context, and finishes only after saving", async () => {
    const response = await POST(request());
    const sent = await events(response);
    expect(sent.map((e) => e.type)).toEqual(["start", "done"]);
    expect(sent[1].error).toBeUndefined();
    expect(h.messages.mock.calls[0][1]).toContain("LV panels");
    expect(h.messages.mock.calls[0][2]).toEqual({ path: "/tracker", filters: { month: "October 2026" } });
    expect(h.transaction).toHaveBeenCalledTimes(1);
  });
  it("tells the model it changes nothing itself — only a card the person approves", async () => {
    await events(await POST(request()));
    expect(h.messages.mock.calls[0][1]).toContain("You change nothing yourself");
  });
  it("tells the model what the person decided on its cards, once, and streams a new card", async () => {
    h.unreported.mockResolvedValue({ note: "Since your last answer, your approval cards:\n- #3 Build the week plan: approved and done.", ids: [3] });
    h.ask.mockImplementation(async (o: { events: { action: (c: object) => void } }) => {
      o.events.action({ id: 9, title: "Accept plan X", status: "proposed" });
      return { tokens: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 1, queries: 1, added: [{ role: "user", content: "q" }, { role: "system", content: "ctx" }, { role: "assistant", content: "Card ready" }], text: "Card ready", firstTokenMs: 1, totalMs: 2, costUsd: 0.0001 };
    });
    const sent = await events(await POST(request()));
    expect(h.messages.mock.calls[0][1]).toContain("#3 Build the week plan: approved and done");
    expect(sent.find((e) => e.type === "action")).toMatchObject({ action: { id: 9, title: "Accept plan X" } });
    expect(h.reported).toHaveBeenCalledWith({ where: { id: { in: [3] } }, data: { reportedAt: expect.any(Date) } });
    expect(h.transaction.mock.calls[0][0]).toContain("reported");
  });
  it("keeps a decision untold when the question failed before its context was kept", async () => {
    h.unreported.mockResolvedValue({ note: "Since your last answer, your approval cards:\n- #3 Build: rejected by the person.", ids: [3] });
    h.ask.mockResolvedValue({ tokens: { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 0, queries: 0, added: [{ role: "user", content: "q" }], text: "", error: "The answer took too long or was stopped.", firstTokenMs: null, totalMs: 2, costUsd: 0.25 });
    await events(await POST(request()));
    expect(h.reported).not.toHaveBeenCalled();
    // what the stopped answer used is still charged, at the price the agent worked out
    expect(h.usage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ costUsd: 0.25 }) }));
  });
  it("runs a question on the chat's settings — Opus at medium effort until the owner sets them — and reserves the turn on it", async () => {
    h.chat = {};
    const sent = await events(await POST(request()));
    expect(h.reserve.mock.calls[0][0].model).toBe("claude-opus-5-5");
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-opus-5-5", effort: "medium", maxCalls: 14 });
    expect(sent[0]).toMatchObject({ type: "start", model: "claude-opus-5-5" });
  });
  it("takes the owner's model and effort for everyone, never one the person sends; extra-high effort gets more calls", async () => {
    h.chat = { chatModel: "claude-sonnet-5-5", chatEffort: "xhigh" };
    await events(await ask({ question: "Hi", model: "claude-haiku-5-5", effort: "low" }));
    expect(h.reserve.mock.calls[0][0].model).toBe("claude-sonnet-5-5");
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-sonnet-5-5", effort: "xhigh", maxCalls: 21 });
  });
  it("ignores files sent with a question — the chat takes none any more", async () => {
    h.chat = { chatModel: "claude-haiku-5-5", chatEffort: "low", fileModel: "claude-opus-5-5" };
    await events(await ask({ question: "Record these", fileIds: [12] }));
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-haiku-5-5", effort: "low" });
    expect(h.messages.mock.calls[0]).toHaveLength(3);
  });
  it("falls back to the defaults for a model or effort it does not offer", async () => {
    h.chat = { chatModel: "claude-3-retired", chatEffort: "ultra" };
    h.find.mockResolvedValue({ id: 4, title: "Chat", model: "claude-opus-5-5", messages: [] });
    await events(await ask({ conversationId: 4, question: "How many open orders?", model: "claude-3-retired", effort: "ultra" }));
    expect(h.reserve.mock.calls[0][0]).toMatchObject({ model: "claude-opus-5-5", existing: { id: 4, model: "claude-opus-5-5" } });
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-opus-5-5", effort: "medium", maxCalls: 14 });
    h.chat = {};
  });
  it("folds the old look-ups of a long chat before the model reads it, and keeps the timing", async () => {
    const big = JSON.stringify({ data: { rows: Array.from({ length: 300 }, (_, i) => [i]) }, source: { id: "r1" } });
    const turn = (q: string, id: string) => [
      { role: "user", content: [{ type: "text", text: q }] },
      { role: "assistant", content: [{ type: "tool_use", id, name: "query_database", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: big }] },
      { role: "assistant", content: [{ type: "text", text: "Ten." }] },
    ];
    h.find.mockResolvedValue({ id: 4, title: "Chat", model: "claude-opus-5-5", messages: ["a", "b", "c", "d", "e", "f"].flatMap((id, i) => turn(`Q${i + 1}?`, id)) });
    const sent = await events(await ask({ conversationId: 4, question: "Q7?" }));
    const history = h.ask.mock.calls[0][0].history;
    // the fold moves four questions at a time (AI_HISTORY_FOLD.foldStep): of six, the first four are folded
    for (const k of [0, 3]) expect(history[k * 4 + 2].content[0].content).toContain("omitted");
    expect(history[4 * 4 + 2].content[0].content).toBe(big);
    expect(history[5 * 4 + 2].content[0].content).toBe(big);
    expect(sent.at(-1)).toMatchObject({ type: "done", totalMs: 3100 });
    expect(h.usage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ firstTokenMs: 420, totalMs: 3100 }) }));
    // the person's Stop reaches the model
    expect(h.ask.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  });
  it("does not forward a hidden screen's context", async () => {
    h.hidden.add("tracker");
    await events(await POST(request()));
    expect(h.messages.mock.calls[0][2]).toBeNull();
  });
  it("rejects another running question before using the model", async () => {
    h.reserve.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(429);
    expect(h.ask).not.toHaveBeenCalled();
  });
  it("reports a failed save in the final event instead of claiming success", async () => {
    h.transaction.mockRejectedValue(new Error("Database disconnected"));
    const sent = await events(await POST(request()));
    expect(sent.at(-1).error).toContain("could not be saved");
    expect(h.usage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ finishedAt: expect.any(Date) }) }));
  });
  it("releases the reservation if startup fails before streaming", async () => {
    h.line.mockRejectedValue(new Error("Could not read the line"));
    expect((await POST(request())).status).toBe(503);
    expect(h.ask).not.toHaveBeenCalled();
    expect(h.usage).toHaveBeenCalledWith({ where: { id: 5 }, data: { error: "could not start", finishedAt: expect.any(Date) } });
  });
  it("finishes the usage record and emits a clear error if the runner throws", async () => {
    h.ask.mockRejectedValue(new Error("Runner failed"));
    expect((await events(await POST(request()))).at(-1).error).toContain("could not finish");
    expect(h.usage).toHaveBeenCalled();
  });
});

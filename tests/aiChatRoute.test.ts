import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ chat: {} as Record<string, unknown>, files: [] as { id: number; name: string; kind: string; size: number }[], keeps: vi.fn(),
  reserve: vi.fn(), ask: vi.fn(), messages: vi.fn(), link: vi.fn(), usage: vi.fn(), transaction: vi.fn(),
  message: vi.fn(), update: vi.fn(), outcomes: vi.fn(), find: vi.fn(), hidden: new Set<string>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  aiUsage: { update: h.usage }, aiConversation: { update: h.update, findFirst: h.find }, aiMessage: { create: h.message }, $transaction: h.transaction,
} }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => ({ id: 1, name: "Sara" }), hasPerm: () => false, hiddenTabsOf: () => h.hidden }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: async () => "LV" }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: async () => ({ ok: true }), apiKeyOf: () => "test", getAiSettings: async () => ({ maxCalls: 14, actionsPaused: false, ...h.chat }) }));
vi.mock("@/lib/server/ai/memory", () => ({ memoriesOf: async () => [{ id: 7, text: "Works in Welding" }] }));
vi.mock("@/lib/server/ai/chatReservation", () => ({ reserveChatTurn: h.reserve }));
vi.mock("@/lib/server/ai/agent", () => ({ ask: h.ask, questionMessages: h.messages }));
vi.mock("@/lib/server/ai/changes", () => ({ markOutcomesTold: h.outcomes, pendingOutcomes: async () => ({ ids: [], notes: [] }) }));
vi.mock("@/lib/server/ai/tools", () => ({ toolsFor: () => [] }));
vi.mock("@/lib/server/ai/playbook", () => ({ getPlaybookText: async () => "", plantContext: async () => ({ playbook: "", stores: "" }) }));
vi.mock("@/lib/server/ai/files", () => ({ questionFiles: async () => ({ ok: true, files: h.files }), chatKeepsFile: h.keeps, linkFiles: h.link, seenBlocks: () => [], fileExpander: () => undefined }));
import { POST } from "@/app/api/ai/chat/route";
import { attachmentNote } from "@/lib/domain/aiFiles";

beforeEach(() => {
  h.chat = {};
  h.files = [];
  vi.resetAllMocks();
  h.hidden.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.reserve.mockResolvedValue({ conversation: { id: 4, title: "Chat", model: "claude-opus-5-5" }, usage: { id: 5 } });
  h.messages.mockReturnValue([]);
  h.usage.mockResolvedValue({});
  h.outcomes.mockResolvedValue(undefined);
  h.ask.mockResolvedValue({ tokens: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 1, queries: 0, added: [], text: "Answer", firstTokenMs: 420, totalMs: 3100 });
  h.transaction.mockResolvedValue([]);
  h.find.mockResolvedValue(null);
  h.keeps.mockResolvedValue(false);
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
    expect(h.messages.mock.calls[0][4]).toEqual({ path: "/tracker", filters: { month: "October 2026" } });
    expect(h.transaction).toHaveBeenCalledTimes(1);
  });
  it("hands the assistant what it remembers about the person", async () => {
    await events(await POST(request()));
    expect(h.messages.mock.calls[0][1]).toContain("- [7] Works in Welding");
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
  it("answers a question sent with a file on the files' model, at the chat's effort", async () => {
    h.chat = { chatModel: "claude-haiku-5-5", chatEffort: "low", fileModel: "claude-opus-5-5" };
    h.files = [{ id: 12, name: "sheet.jpg", kind: "image", size: 900 }];
    const sent = await events(await ask({ question: "Record these", fileIds: [12] }));
    expect(h.reserve.mock.calls[0][0].model).toBe("claude-opus-5-5");
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-opus-5-5", effort: "low", maxCalls: 14 });
    expect(sent[0]).toMatchObject({ type: "start", model: "claude-opus-5-5" });
  });
  it("keeps a chat on the files' model for the questions after a file, while the file is kept — then goes back to the chat's", async () => {
    h.chat = { chatModel: "claude-haiku-5-5", chatEffort: "low", fileModel: "claude-sonnet-5-5" };
    const withFile = { role: "user", content: [{ type: "text", text: attachmentNote([{ id: 12, name: "plan.xlsx", kind: "excel", size: 900 }]) }, { type: "text", text: "Read it" }] };
    h.find.mockResolvedValue({ id: 4, title: "Chat", model: "claude-sonnet-5-5", messages: [withFile, { role: "assistant", content: [{ type: "text", text: "Done." }] }] });
    h.keeps.mockResolvedValue(true);
    await events(await ask({ conversationId: 4, question: "And the second sheet?" }));
    expect(h.keeps).toHaveBeenLastCalledWith(1, 4, [12]);
    expect(h.ask.mock.calls[0][0]).toMatchObject({ model: "claude-sonnet-5-5", effort: "low" });
    // the file cleared after its days: the chat's own model again
    h.keeps.mockResolvedValue(false);
    await events(await ask({ conversationId: 4, question: "How many open orders?" }));
    expect(h.ask.mock.calls[1][0]).toMatchObject({ model: "claude-haiku-5-5", effort: "low" });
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
    h.find.mockResolvedValue({ id: 4, title: "Chat", model: "claude-opus-5-5", messages: [...turn("One?", "a"), ...turn("Two?", "b"), ...turn("Three?", "c")] });
    const sent = await events(await ask({ conversationId: 4, question: "Four?" }));
    const history = h.ask.mock.calls[0][0].history;
    expect(history[2].content[0].content).toContain("omitted");
    expect(history[6].content[0].content).toBe(big);
    expect(history[10].content[0].content).toBe(big);
    expect(sent.at(-1)).toMatchObject({ type: "done", totalMs: 3100 });
    expect(h.usage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ firstTokenMs: 420, totalMs: 3100 }) }));
    // the person's Stop reaches the model
    expect(h.ask.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  });
  it("hands the tools the what-if this chat keeps, and tells the model — never to someone the what-ifs are closed to", async () => {
    const kept = { workFridays: true, queue: ["A|TN"] };
    h.find.mockResolvedValue({ id: 4, title: "Chat", model: "claude-opus-5-5", scenario: kept, messages: [] });
    await events(await ask({ conversationId: 4, question: "And one more welder?" }));
    expect(h.ask.mock.calls[0][0].ctx.working).toEqual({ scenario: kept });
    expect(h.messages.mock.calls[0][1]).toContain("This chat keeps a working what-if scenario");
    h.hidden.add("simulate");
    await events(await ask({ conversationId: 4, question: "And one more welder?" }));
    expect(h.ask.mock.calls[1][0].ctx.working).toEqual({ scenario: null });
    expect(h.messages.mock.calls[1][1]).not.toContain("working what-if");
  });
  it("does not forward a hidden screen's context", async () => {
    h.hidden.add("tracker");
    await events(await POST(request()));
    expect(h.messages.mock.calls[0][4]).toBeNull();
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
    h.link.mockRejectedValue(new Error("Could not link files"));
    expect((await POST(request())).status).toBe(503);
    expect(h.ask).not.toHaveBeenCalled();
    expect(h.usage).toHaveBeenCalledWith({ where: { id: 5 }, data: { error: "could not start", finishedAt: expect.any(Date) } });
  });
  it("finishes the usage record and emits a clear error if the runner throws", async () => {
    h.ask.mockRejectedValue(new Error("Runner failed"));
    expect((await events(await POST(request()))).at(-1).error).toContain("could not finish");
    expect(h.usage).toHaveBeenCalled();
  });
  it("does not misreport a bookkeeping failure as a failed save", async () => {
    h.outcomes.mockRejectedValue(new Error("Outcomes unavailable"));
    expect((await events(await POST(request()))).at(-1).error).toBeUndefined();
  });
});

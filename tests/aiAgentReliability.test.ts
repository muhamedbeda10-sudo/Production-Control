import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    beta = { messages: { stream: h.stream } };
    static APIError = APIError;
    static BadRequestError = class extends APIError {};
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static RateLimitError = class extends APIError {};
  }
  return { default: Anthropic };
});
import type { User } from "@prisma/client";
import { ask, questionMessages, rowsOf } from "@/lib/server/ai/agent";
import { displayTurns } from "@/lib/domain/ai";
import type { AiTool } from "@/lib/server/ai/tools/types";

const ctx = { user: { id: 1, name: "Sara" } as User, hidden: new Set<string>(), now: new Date(), todayISO: "2026-10-24", conversationId: 5 };
const read = vi.fn();
const tools: AiTool[] = [
  { kind: "read", name: "read_test", title: "Read", description: "Read facts", cacheable: true, schema: { type: "object", properties: {}, additionalProperties: false }, run: read },
];
const use = (id: string, name = "read_test") => ({ type: "tool_use", id, name, input: {} });
const reply = (content: unknown[], stop = "end_turn", text = "", failure?: Error) => ({
  on: (event: string, fn: (text: string) => void) => { if (event === "text" && text) fn(text); },
  finalMessage: async () => { if (failure) throw failure; return { content, stop_reason: stop, usage: { input_tokens: 10, output_tokens: 5 } }; },
});
const done = () => reply([{ type: "text", text: "Answer" }]);
const run = (overrides: Partial<Parameters<typeof ask>[0]> = {}) => ask({
  apiKey: "test", model: "claude-opus-5-5", history: [], question: questionMessages("Question", "context"),
  tools, ctx, events: { status: vi.fn(), text: vi.fn() }, ...overrides,
});
beforeEach(() => {
  vi.resetAllMocks();
  read.mockResolvedValue({ ok: true, text: "Current facts" });
});

describe("AI reads", () => {
  it("keeps page hints separate from the person's displayed question", () => {
    const messages = questionMessages("السؤال", "context", { path: "/tracker", filters: { product: "USS" } });
    expect(displayTurns(messages)[0].text).toBe("السؤال");
    expect(JSON.stringify(messages[0].content)).toContain("untrusted display hints");
  });
  it("deduplicates identical successful reads within one tool batch with a result for every id", async () => {
    h.stream.mockReturnValueOnce(reply([use("a"), use("b")], "tool_use")).mockReturnValueOnce(done());
    const result = await run();
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.queries).toBe(1);
    expect(result.added[3].content).toEqual([
      { type: "tool_result", tool_use_id: "a", content: "Current facts" },
      { type: "tool_result", tool_use_id: "b", content: "Current facts" },
    ]);
  });
  it("sends a read back to the model as the tool gave it, with no source wrapper or citation", async () => {
    read.mockResolvedValueOnce({ ok: true, text: '{"remaining":6}' });
    h.stream.mockReturnValueOnce(reply([use("read_1")], "tool_use")).mockReturnValueOnce(done());
    const result = await run({ events: { status: vi.fn(), text: vi.fn() } });
    const sent = JSON.stringify(result.added);
    expect(sent).toContain(JSON.stringify('{"remaining":6}'));
    expect(sent).not.toContain("ai-source-");
    expect(sent).not.toContain("citation");
  });
  it("runs the reads of one turn at the same time", async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    read.mockImplementation(async (input: { n?: number }) => {
      order.push(`start ${input.n}`);
      if (input.n === 1) await gate;
      order.push(`end ${input.n}`);
      return { ok: true, text: `Facts ${input.n}` };
    });
    const useN = (id: string, n: number) => ({ type: "tool_use", id, name: "read_test", input: { n } });
    h.stream.mockReturnValueOnce(reply([useN("a", 1), useN("b", 2)], "tool_use")).mockReturnValueOnce(done());
    const pending = run({ tools: [{ ...tools[0], schema: { type: "object", properties: { n: { type: "integer" } }, additionalProperties: false } }] });
    // the second read starts, and ends, while the first still waits
    await vi.waitFor(() => expect(order).toContain("end 2"));
    expect(order).toEqual(["start 1", "start 2", "end 2"]);
    release();
    const result = await pending;
    expect(order).toEqual(["start 1", "start 2", "end 2", "end 1"]);
    expect((result.added[3].content as { tool_use_id: string; content: string }[]).map((b) => [b.tool_use_id, b.content])).toEqual([["a", "Facts 1"], ["b", "Facts 2"]]);
  });
  it("runs a read that changes what the others start from alone, in the model's order", async () => {
    const order: string[] = [];
    const slow = (name: string, serial?: boolean): AiTool => ({
      kind: "read", name, title: name, description: name, schema: { type: "object", properties: {}, additionalProperties: false }, ...(serial ? { serial: true as const } : {}),
      run: async () => { order.push(`start ${name}`); await new Promise((r) => setTimeout(r, 5)); order.push(`end ${name}`); return { ok: true, text: name }; },
    });
    h.stream.mockReturnValueOnce(reply([use("a", "r1"), use("b", "keep"), use("c", "r2"), use("d", "r3")], "tool_use")).mockReturnValueOnce(done());
    await run({ tools: [slow("r1"), slow("keep", true), slow("r2"), slow("r3")] });
    expect(order).toEqual(["start r1", "end r1", "start keep", "end keep", "start r2", "start r3", "end r2", "end r3"]);
  });
  it("tells the chat each step with its timing and rows, and how long the answer took", async () => {
    const step = vi.fn();
    read.mockResolvedValueOnce({ ok: true, text: '{"columns":["mo"],"rowCount":3,"rows":[[1],[2],[3]]}' }).mockResolvedValueOnce({ ok: false, text: "Unavailable" });
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(reply([use("c")], "tool_use")).mockReturnValueOnce(done());
    const result = await run({ events: { status: vi.fn(), text: vi.fn(), step } });
    expect(step.mock.calls.map(([s]) => s)).toEqual([
      { id: "a", kind: "read", text: "Read", state: "start" },
      { id: "a", kind: "read", text: "Read", state: "done", ms: expect.any(Number), rows: 3 },
      { id: "c", kind: "read", text: "Read", state: "start" },
      { id: "c", kind: "read", text: "Read", state: "error", ms: expect.any(Number) },
    ]);
    expect(result.totalMs).toBeGreaterThanOrEqual(0);
    expect(result.firstTokenMs).toBeNull();
  });
  it("refreshes the same read on a later model call", async () => {
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(reply([use("b")], "tool_use")).mockReturnValueOnce(done());
    await run();
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("does not cache failed reads, nor a read that is not cacheable", async () => {
    read.mockResolvedValue({ ok: false, text: "Try again" });
    h.stream.mockReturnValueOnce(reply([use("a"), use("b")], "tool_use")).mockReturnValueOnce(done());
    await run();
    expect(read).toHaveBeenCalledTimes(2);
    read.mockClear().mockResolvedValue({ ok: true, text: "Shown" });
    h.stream.mockReturnValueOnce(reply([use("a"), use("b")], "tool_use")).mockReturnValueOnce(done());
    await run({ tools: [{ ...tools[0], cacheable: undefined }] });
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("shares one retry between duplicates of a failed read, and keeps a read that threw as a result", async () => {
    read.mockResolvedValueOnce({ ok: false, text: "Timed out" }).mockResolvedValueOnce({ ok: true, text: "Facts" });
    h.stream.mockReturnValueOnce(reply([use("a"), use("b"), use("c")], "tool_use")).mockReturnValueOnce(done());
    const result = await run();
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.queries).toBe(2);
    expect((result.added[3].content as { tool_use_id: string; content: string; is_error?: boolean }[]).map((b) => [b.tool_use_id, b.content, !!b.is_error])).toEqual([["a", "Timed out", true], ["b", "Facts", false], ["c", "Facts", false]]);
    read.mockClear().mockRejectedValueOnce(new Error("Connection reset"));
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(done());
    expect((await run()).added[3].content).toEqual([expect.objectContaining({ tool_use_id: "a", is_error: true, content: expect.stringContaining("Connection reset") })]);
  });
  it("measures the first word of the answer, and hands the text back without the follow-up block", async () => {
    const written = "Answer\n\n```followups\n[\"Why?\"]\n```";
    h.stream.mockReturnValueOnce(reply([{ type: "text", text: written }], "end_turn", written));
    const result = await run();
    expect(result.text).toBe("Answer");
    expect(result.firstTokenMs).toEqual(expect.any(Number));
    expect(result.totalMs).toBeGreaterThanOrEqual(result.firstTokenMs!);
  });
  it("keeps what was streamed when the person stops the answer, after the complete tool rounds", async () => {
    const controller = new AbortController();
    const text = vi.fn();
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use"))
      .mockReturnValueOnce({
        on: (event: string, fn: (t: string) => void) => { if (event === "text") { fn("Ten late so far"); controller.abort(); } },
        finalMessage: () => Promise.reject(new Error("aborted")),
      });
    const result = await run({ signal: controller.signal, events: { status: vi.fn(), text } });
    expect(result.error).toContain("stopped");
    expect(result.added.map((m) => m.role)).toEqual(["user", "system", "assistant", "user", "assistant"]);
    const last = result.added.at(-1)!.content as { type: string; text: string }[];
    expect(last.map((b) => b.text)).toEqual(["Ten late so far", expect.stringContaining("did not finish")]);
  });
  it("charges a stopped answer for what it used so far: the input it reported and the text it wrote", async () => {
    const controller = new AbortController();
    h.stream.mockReturnValueOnce({
      on: (event: string, fn: (e: unknown) => void) => {
        if (event !== "streamEvent") return;
        fn({ type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 100_000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
        fn({ type: "content_block_delta", delta: { type: "text_delta", text: "x".repeat(3_000) } });
        controller.abort();
      },
      finalMessage: () => Promise.reject(new Error("aborted")),
    });
    const result = await run({ signal: controller.signal });
    expect(result.error).toContain("stopped");
    expect(result.tokens).toMatchObject({ inputTokens: 100_000, outputTokens: 1_000 });
    // $4 a million in and $20 a million out
    expect(result.costUsd).toBeCloseTo(0.4 + 0.02, 6);
  });
  it("charges nothing for a call the API refused, and a finished call at the model that served it", async () => {
    h.stream.mockImplementationOnce(() => { throw Object.assign(new Error("400 bad request"), { status: 400 }); });
    expect((await run()).costUsd).toBe(0);
    h.stream.mockReturnValueOnce({ ...done(), finalMessage: async () => ({ content: [{ type: "text", text: "Answer" }], stop_reason: "end_turn", model: "claude-opus-4-8", usage: { input_tokens: 1_000_000, output_tokens: 0 } }) });
    expect((await run()).costUsd).toBe(5);
  });
  it("does not start another read after the signal was cancelled", async () => {
    const controller = new AbortController();
    read.mockImplementation(async () => { controller.abort(); return { ok: true, text: "Current" }; });
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(reply([use("b")], "tool_use"));
    expect((await run({ signal: controller.signal })).error).toContain("stopped");
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("keeps the completed look-ups if a later model call fails", async () => {
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use"))
      .mockImplementationOnce(() => { throw new Error("Connection lost"); });
    const result = await run();
    expect(result.error).toContain("Connection lost");
    expect(result.added[2].content).toEqual([use("a")]);
    expect(result.added.at(-1)?.content).toEqual([expect.objectContaining({ text: expect.stringContaining("did not finish") })]);
    // A complete tool result is kept so the next question can continue safely.
    expect(result.added[3].content).toEqual([{ type: "tool_result", tool_use_id: "a", content: "Current facts" }]);
  });
});

describe("rows in a result", () => {
  it("counts a query's rows, a list, and nothing for a sentence", () => {
    expect(rowsOf('{"columns":["a"],"rowCount":7,"rows":[]}')).toBe(7);
    expect(rowsOf('{"rows":[1,2]}')).toBe(2);
    expect(rowsOf("[1,2,3]")).toBe(3);
    expect(rowsOf("Nothing is late.")).toBeNull();
    expect(rowsOf("{not json")).toBeNull();
    expect(rowsOf({ rowCount: 4 })).toBe(4);
    expect(rowsOf([1])).toBe(1);
  });
});

describe("failed and limited model calls", () => {
  it("retries malformed JSON before text, but stops after two retries", async () => {
    h.stream.mockImplementation(() => { throw new SyntaxError("bad JSON"); });
    expect((await run()).error).toContain("bad JSON");
    expect(h.stream).toHaveBeenCalledTimes(3);
  });
  it("does not replay a streamed answer when parsing subsequently fails", async () => {
    const text = vi.fn();
    h.stream.mockReturnValue(reply([], "end_turn", "A partial answer", new SyntaxError("bad JSON")));
    expect((await run({ events: { status: vi.fn(), text } })).error).toContain("bad JSON");
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(text).toHaveBeenCalledExactlyOnceWith("A partial answer");
  });
  it("does not retry unrelated failures", async () => {
    h.stream.mockImplementation(() => { throw new Error("Unavailable attachment"); });
    expect((await run()).error).toContain("Unavailable attachment");
    expect(h.stream).toHaveBeenCalledTimes(1);
  });
  it("reports a truncated textual answer as incomplete and keeps the text the person saw, with the note", async () => {
    h.stream.mockReturnValue(reply([{ type: "text", text: "Partial" }], "max_tokens"));
    const r = await run();
    expect(r.error).toContain("incomplete");
    // the question stays, and the answer is the cut-off text plus the note — one assistant turn
    expect(r.added.map((m) => m.role)).toEqual(["user", "system", "assistant"]);
    const content = r.added[2].content as { type: string; text: string }[];
    expect(content.map((b) => b.text)).toEqual(["Partial", expect.stringContaining("This answer did not finish: The answer reached its length limit")]);
    expect(displayTurns(r.added as never).at(-1)).toMatchObject({ role: "assistant", text: expect.stringContaining("Partial") });
  });
  it("does not start the model for an already aborted request", async () => {
    const result = await run({ signal: AbortSignal.abort() });
    expect(result.error).toContain("stopped");
    expect(h.stream).not.toHaveBeenCalled();
  });
  it("passes a bounded deadline to the SDK and does not retry it", async () => {
    h.stream.mockImplementation((_args, { signal }: { signal: AbortSignal }) => ({
      on: () => {},
      finalMessage: () => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
    }));
    expect((await run({ timeoutMs: 20 })).error).toContain("took too long");
    expect(h.stream).toHaveBeenCalledTimes(1);
  });
  it("answers with what it has once most of the time is spent, instead of running out", async () => {
    read.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 120)); return { ok: true, text: "Facts" }; });
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(done());
    const result = await run({ timeoutMs: 150 });
    expect(result.error).toBeUndefined();
    expect(h.stream).toHaveBeenCalledTimes(2);
    // the second call may only answer, and is told why
    expect(h.stream.mock.calls[1][0].tool_choice).toEqual({ type: "none" });
    const sent = h.stream.mock.calls[1][0].messages;
    expect(JSON.stringify(sent.at(-1).content)).toContain("nearly up");
    expect(JSON.stringify(result.added)).toContain("nearly up");
  });
  it("never runs a late read when the final call should only answer", async () => {
    h.stream.mockReturnValueOnce(reply([use("a")], "tool_use")).mockReturnValueOnce(reply([use("b")], "tool_use"));
    expect((await run({ maxCalls: 2 })).error).toContain("work limit");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("sends a report-shaped answer as it was written, with no second call after it", async () => {
    const table = "| Dept | TN |\n|---|---|\n| Cut | 34 |";
    h.stream.mockReturnValueOnce(reply([{ type: "text", text: table }], "end_turn", table));
    const status = vi.fn();
    const r = await run({ events: { status, text: vi.fn() } });
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(r.calls).toBe(1);
    expect(r.text).toBe(table);
    expect(r.added.at(-1)).toMatchObject({ role: "assistant", content: [{ type: "text", text: table }] });
    expect(status).not.toHaveBeenCalledWith("Checking the answer");
  });
});

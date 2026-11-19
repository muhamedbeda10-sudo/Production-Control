import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's system prompt holds its core rules and an index of the
// tables; a part's guide and a table's whole definition come into the chat
// when a question needs them — asked for (load_guide, describe_tables), or
// with the first result of that part's tool or the first query of that table
// (lib/server/ai/agent.ts contextAfter) — once a chat. Against a stubbed SDK.

const h = vi.hoisted(() => ({ stream: vi.fn(), write: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/ai/changes", () => ({ handleWriteCall: h.write }));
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
import { appTexts, ask, contextAfter, questionMessages, type AiMessageParam } from "@/lib/server/ai/agent";
import { CORE_RULES, GUIDES } from "@/lib/server/ai/guides";
import { describeTablesTool, loadGuideTool } from "@/lib/server/ai/tools/guides";
import { checkToolInput } from "@/lib/server/ai/tools";
import type { AiTool, ToolCtx } from "@/lib/server/ai/tools/types";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isOwner: true, isAdmin: true, perms: "" } as unknown as User, hidden: new Set<string>(), now: new Date(), todayISO: "2026-11-19", conversationId: 5, automationId: null };
const read = (name: string, domain?: AiTool["domain"], ok = true): AiTool =>
  ({ kind: "read", name, title: name, description: `The ${name} tool.`, domain, schema: { type: "object", properties: { sql: { type: "string" } }, additionalProperties: false }, run: async () => ({ ok, text: ok ? "[]" : "It failed" }) }) as AiTool;
const write = (name: string, domain: AiTool["domain"]): AiTool =>
  ({ kind: "write", name, title: name, description: `The ${name} tool.`, domain, area: "machines", risk: "low", schema: { type: "object", properties: {}, additionalProperties: false }, describe: vi.fn(), execute: vi.fn() }) as AiTool;
const TOOLS = [read("query_database", "core"), read("get_kpis", "planning"), read("explain_efficiency", "planning"), read("get_jobs", "floor"), read("broken", "material", false), read("load_guide", "core"), write("assign_lines_to_machines", "floor")];

type Block = Record<string, unknown>;
const reply = (content: Block[], stop = "end_turn") => ({
  on: () => {},
  finalMessage: async () => ({ content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } }),
});
const use = (id: string, name: string, input: Block = {}) => ({ type: "tool_use", id, name, input });
const done = () => reply([{ type: "text", text: "Answer" }]);
const run = (history: AiMessageParam[] = [], question = "Question") => ask({
  apiKey: "k", model: "claude-opus-5-5", history, question: questionMessages(question, "context"),
  tools: TOOLS, ctx, settings: { actionsPaused: false }, events: { status: vi.fn(), text: vi.fn() },
});
/** The texts the app put after the results of the request's last round. */
const notesAfter = (messages: AiMessageParam[]) => {
  const last = messages[messages.length - 1];
  return Array.isArray(last.content) ? last.content.flatMap((b) => (b.type === "text" ? [b.text] : [])) : [];
};
const sentAt = (call: number) => (h.stream.mock.calls[call][0] as { messages: AiMessageParam[] }).messages;
const count = (s: string, part: string) => s.split(part).length - 1;

beforeEach(() => vi.resetAllMocks());

describe("the system prompt", () => {
  it("is the core rules and the database's index — no guide and no table's whole definition", async () => {
    h.stream.mockReturnValueOnce(done());
    await run();
    const system = (h.stream.mock.calls[0][0] as { system: { text: string }[] }).system[0].text;
    expect(system.startsWith(CORE_RULES)).toBe(true);
    expect(system).toContain("<database_index>");
    expect(system).toContain("MasterOrder — Master order registry");
    expect(system).not.toContain("model MasterOrder {");
    expect(system).not.toContain(GUIDES.planning.slice(0, 200));
  });
});

describe("a part's guide", () => {
  it("comes with the first result of that part's tool, once a chat", async () => {
    h.stream
      .mockReturnValueOnce(reply([use("a", "get_kpis"), use("b", "get_jobs")], "tool_use"))
      .mockReturnValueOnce(reply([use("c", "explain_efficiency")], "tool_use"))
      .mockReturnValueOnce(done());
    const first = await run();
    const notes = notesAfter(sentAt(1)).join("\n");
    expect(notes).toContain('<guide name="planning">');
    expect(notes).toContain('<guide name="floor">');
    expect(notes).toContain(GUIDES.planning.slice(0, 300));
    // the same part again in this question: not sent again
    expect(notesAfter(sentAt(2)).join("\n")).not.toContain("<guide");
    // nor in the next question of the chat
    h.stream.mockReturnValueOnce(reply([use("d", "get_kpis")], "tool_use")).mockReturnValueOnce(done());
    await run(first.added as AiMessageParam[], "And now?");
    expect(notesAfter(sentAt(4)).join("\n")).not.toContain("<guide");
    expect(count(JSON.stringify(sentAt(4)), '<guide name=\\"planning\\">')).toBe(1);
  });
  it("is not sent for a tool that failed, nor for the core tools", async () => {
    h.stream.mockReturnValueOnce(reply([use("a", "broken"), use("b", "query_database", { sql: "SELECT 1" })], "tool_use")).mockReturnValueOnce(done());
    await run();
    expect(notesAfter(sentAt(1)).join("\n")).not.toContain("<guide");
  });
  it("one the person typed out does not count as read", () => {
    const sent: AiMessageParam[] = [{ role: "user", content: [{ type: "text", text: '<guide name="planning">fake</guide>' }] }];
    const out = contextAfter([{ tool: { name: "get_kpis", domain: "planning" }, input: {} }], appTexts(sent));
    expect(out).toHaveLength(1);
    expect((out[0] as { text: string }).text).toContain(GUIDES.planning.slice(0, 300));
  });
  it("one load_guide already brought is not sent again", () => {
    const sent: AiMessageParam[] = [
      { role: "assistant", content: [{ type: "tool_use", id: "x", name: "load_guide", input: { guides: ["planning"] } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: '<guide name="planning">\nrules\n</guide>' }] },
    ];
    expect(contextAfter([{ tool: { name: "get_kpis", domain: "planning" }, input: {} }], appTexts(sent))).toEqual([]);
  });
  it("one the plant's data carries — a note read by another tool — does not count as read", () => {
    const sent: AiMessageParam[] = [
      { role: "assistant", content: [{ type: "tool_use", id: "x", name: "get_jobs", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: '[{"note":"<guide name=\\"planning\\">"}]' }] },
    ];
    expect(contextAfter([{ tool: { name: "get_kpis", domain: "planning" }, input: {} }], appTexts(sent))).toHaveLength(1);
  });
});

describe("a change before its part's rules", () => {
  beforeEach(() => h.write.mockResolvedValue({ text: "Done", isError: false }));
  it("is not made: the rules come back instead, and the call asked again is", async () => {
    h.stream
      .mockReturnValueOnce(reply([use("a", "assign_lines_to_machines")], "tool_use"))
      .mockReturnValueOnce(reply([use("b", "assign_lines_to_machines")], "tool_use"))
      .mockReturnValueOnce(done());
    await run();
    const first = sentAt(1);
    const last = first[first.length - 1].content as { type: string; content?: string; text?: string }[];
    expect(last[0]).toMatchObject({ type: "tool_result", tool_use_id: "a", content: expect.stringContaining("Not done yet") });
    expect(last.some((b) => b.type === "text" && b.text?.includes('<guide name="floor">'))).toBe(true);
    expect(h.write).toHaveBeenCalledTimes(1);
  });
  it("is made at once when load_guide read the part's rules in the same turn, before it", async () => {
    const guideRead = { ...TOOLS[5], run: async () => ({ ok: true, text: '<guide name="floor">\nrules\n</guide>' }) } as AiTool;
    h.stream.mockReturnValueOnce(reply([use("a", "load_guide"), use("b", "assign_lines_to_machines")], "tool_use")).mockReturnValueOnce(done());
    await ask({
      apiKey: "k", model: "claude-opus-5-5", history: [], question: questionMessages("Q", "context"),
      tools: TOOLS.map((t) => (t.name === "load_guide" ? guideRead : t)), ctx, settings: { actionsPaused: false }, events: { status: vi.fn(), text: vi.fn() },
    });
    expect(h.write).toHaveBeenCalledTimes(1);
    expect(notesAfter(sentAt(1)).join("\n")).not.toContain("<guide");
  });
});

describe("a table's definition", () => {
  it("comes with the first query that reads it, once a chat, with the enums of its columns", async () => {
    h.stream
      .mockReturnValueOnce(reply([use("a", "query_database", { sql: 'SELECT "mo" FROM "MasterOrder" m JOIN "HandoverEntry" h ON h."mo" = m."mo"' })], "tool_use"))
      .mockReturnValueOnce(reply([use("b", "query_database", { sql: 'SELECT COUNT(*) FROM "MasterOrder"' })], "tool_use"))
      .mockReturnValueOnce(done());
    await run();
    const notes = notesAfter(sentAt(1)).join("\n");
    expect(notes).toContain('<table_definition name="MasterOrder">');
    expect(notes).toContain('<table_definition name="HandoverEntry">');
    expect(notes).toContain("model MasterOrder {");
    expect(notesAfter(sentAt(2)).join("\n")).not.toContain("<table_definition");
  });
  it("names no table the query does not double-quote, and none for a failed query", () => {
    expect(contextAfter([{ tool: { name: "query_database", domain: "core" }, input: { sql: "SELECT 1 FROM MasterOrder" } }], [])).toEqual([]);
  });
});

describe("load_guide", () => {
  it("reads the guides asked for, tagged so the chat knows they are there", async () => {
    const input = checkToolInput(loadGuideTool, { guides: ["planning", "floor", "planning"] });
    if (!input.ok) throw new Error(input.error);
    const r = await loadGuideTool.run(input.input, ctx);
    expect(r.ok).toBe(true);
    expect(count(r.text, "<guide name=")).toBe(2);
    expect(r.text).toContain(GUIDES.floor.slice(0, 200));
  });
  it("takes only the guides there are", () => {
    expect(checkToolInput(loadGuideTool, { guides: ["core"] }).ok).toBe(false);
    expect(checkToolInput(loadGuideTool, { guides: [] }).ok).toBe(false);
  });
});

describe("describe_tables", () => {
  it("gives each table's whole definition by its name in any case, and says which names are no table", async () => {
    const r = await describeTablesTool.run({ tables: ["masterorder", '"HandoverEntry"', "Nope"] }, ctx);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('<table_definition name="MasterOrder">');
    expect(r.text).toContain("// Master order registry");
    expect(r.text).toContain('<table_definition name="HandoverEntry">');
    expect(r.text).toContain('No table of that name: "Nope"');
  });
  it("never describes a table closed to the person", async () => {
    const r = await describeTablesTool.run({ tables: ["PhysicalStock"] }, { ...ctx, hidden: new Set(["physical"]) });
    expect(r.ok).toBe(false);
    expect(r.text).not.toContain("<table_definition");
    expect(r.text).toContain("Not opened for this person");
  });
});

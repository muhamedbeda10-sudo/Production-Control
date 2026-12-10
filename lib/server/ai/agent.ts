import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { addTokens, aiEffort, aiModel, callUsage, AI_CALLS_RANGE, NO_TOKENS, type AiEffort, type AiModelDef, type AiStep, type AiTokens } from "@/lib/domain/ai";
import type { AiActionCard } from "@/lib/domain/aiActions";
import { aiPageNote, type AiPageContext } from "@/lib/domain/aiScreen";
import { safeHref, withoutFollowups } from "@/lib/domain/aiAnswer";
import { readContent } from "@/lib/domain/aiHistory";
import { canSeePath, TABS } from "@/lib/domain/tabs";
import { ACTIONS, type Action } from "@/lib/domain/access";
import { guideBlock, guidesIn, isGuideName, tableBlock, tablesIn, tablesInSql, type AiGuideName } from "@/lib/domain/aiGuides";
import { CORE_RULES, GUIDES } from "./guides";
import { AI_SCHEMA_INDEX, AI_TABLE_NAMES, schemaDefinitions } from "./schema";
import { checkToolInput } from "./input";
import type { AiTool, ReadResult, ToolCtx } from "./tools/types";
import { meterStream, requestChars, stoppedOnOurSide, type Unfinished } from "./meter";

// One question to the assistant: Claude reads the question, looks the facts
// up with its read tools (as many times as it needs, up to a limit), and
// answers. Its tools read; a proposal only prepares a card that the person
// approves with a tap (lib/server/ai/actions.ts) — the model itself changes
// nothing. Within a question the conversation is only appended to — the system
// prompt and the person's tools are the same on every request, and every
// message goes back exactly as the API sent it, thinking blocks included — so
// the prompt cache keeps hitting and the model keeps its earlier reasoning.
// Between questions a long chat's old look-ups are folded (lib/domain/aiHistory.ts):
// that edits the history, so the cache and the thinking after the edit are
// lost; the fold moves a few questions at a time to make that rare.
//
// What changes with each question — who asks, when, the page they are on —
// goes in a system message after the question (the operator's channel, separate from anything
// the person or the data says), never in the cached system prompt.

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
/** A kept message as the API takes it back. */
export type AiMessageParam = MessageParam;
type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type Message = Anthropic.Beta.Messages.BetaMessage;
type ApiTool = Anthropic.Beta.Messages.BetaTool;
type ApiToolUnion = Anthropic.Beta.Messages.BetaToolUnion;


/** The cached system prompt: the core rules and the index of the database.
 *  Each part's guide and each table's whole definition come into the chat
 *  when a question needs them (contextAfter). */
function systemBlocks(): Anthropic.Beta.Messages.BetaTextBlockParam[] {
  return [
    { type: "text", text: `${CORE_RULES}

<database_index>
${AI_SCHEMA_INDEX}
</database_index>`, cache_control: { type: "ephemeral" } },
  ];
}

/** Room for the thinking and the answer of one call — more effort thinks
 *  longer, so it gets more room before it would be cut off. Streamed, so a
 *  large ceiling does not hit a request timeout; only what is written is billed. */
const MAX_TOKENS: Record<AiEffort, number> = { low: 16_000, medium: 16_000, high: 32_000, xhigh: 64_000, max: 64_000 };

/** Calls per question — each look-up takes one; the last one must answer. */
const MAX_CALLS = 14;

/** Table definitions sent with one round of results, at most — a query that
 *  joins more names the rest when it needs them. */
const ATTACH_TABLES = 6;

/** The tools whose results are the app's own words about itself — a guide,
 *  a table's definition — so the tags in them are trusted. */
const SELF_TOOLS = new Set(["load_guide", "describe_tables"]);

/** What the app itself sent the model about itself: its notes beside the
 *  results, and what load_guide and describe_tables brought — never the
 *  person's own words, nor another tool's result, whose data (a note, a
 *  remark, a cell of a file) could only pretend to be a guide already read. */
export function appTexts(messages: readonly MessageParam[]): string[] {
  const names = new Map<string, string>();
  for (const m of messages) {
    if (m.role === "assistant" && typeof m.content !== "string") for (const b of m.content) if (b.type === "tool_use") names.set(b.id, b.name);
  }
  const out: string[] = [];
  for (const m of messages) {
    if (m.role !== "user" || typeof m.content === "string" || !m.content.some((b) => b.type === "tool_result")) continue;
    for (const b of m.content) {
      if (b.type === "text") out.push(b.text);
      else if (b.type === "tool_result" && SELF_TOOLS.has(names.get(b.tool_use_id) ?? "")) {
        if (typeof b.content === "string") out.push(b.content);
        else for (const c of b.content ?? []) if (c.type === "text") out.push(c.text);
      }
    }
  }
  return out;
}

/** What goes into the chat after a round of results, when the chat does not
 *  hold it yet: the guide of each part whose tool answered (its rules, before
 *  the model answers there), and the definitions of the
 *  tables a query read (what their columns mean). */
export function contextAfter(
  done: readonly { tool: Pick<AiTool, "name" | "domain">; input: unknown }[],
  /** What the chat holds from the app so far (appTexts). */
  texts: readonly string[],
): ContentBlockParam[] {
  const haveGuides = guidesIn(texts);
  const haveTables = tablesIn(texts);
  const guides: AiGuideName[] = [];
  const tables: string[] = [];
  for (const { tool, input } of done) {
    const d = tool.domain;
    if (isGuideName(d) && !haveGuides.has(d) && !guides.includes(d)) guides.push(d);
    const sql = tool.name === "query_database" ? (input as { sql?: unknown } | null)?.sql : undefined;
    if (typeof sql === "string") for (const t of tablesInSql(sql, AI_TABLE_NAMES)) if (!haveTables.has(t) && !tables.includes(t)) tables.push(t);
  }
  const out: ContentBlockParam[] = [];
  if (guides.length) {
    out.push({ type: "text", text: `The rules of the part of the app these results come from — read them before you answer:\n\n${guides.map((g) => guideBlock(g, GUIDES[g])).join("\n\n")}` });
  }
  const defs = schemaDefinitions(tables.slice(0, ATTACH_TABLES)).filter((d) => !haveTables.has(d.name));
  if (defs.length) {
    out.push({ type: "text", text: `The definitions of the tables your query read — check the query against them before you answer:\n\n${defs.map((d) => tableBlock(d.name, d.text)).join("\n\n")}` });
  }
  return out;
}

/** The time one question may take, at most, whatever the caller allows —
 *  the chat's route runs under its maxDuration (800 s) and
 *  keeps a minute in hand to save the answer. A caller that says nothing
 *  gets four minutes. */
export const AI_ASK_TIMEOUT_MAX = 740_000;
const AI_ASK_TIMEOUT_DEFAULT = 240_000;
/** Past this share of the time, the next call must answer with what it has. */
const TIME_BUDGET_SHARE = 0.75;
/** A tool that waits on a long run returns this long before that point, so
 *  the model still has its time to answer (ToolCtx.deadline). */
const TOOL_RETURN_MARGIN_MS = 20_000;
/** The most text one tool result sends the model: past it the model is told
 *  to narrow the read, never sent half a result. */
const RESULT_MAX_CHARS = 120_000;

export interface AskEvents {
  /** What the assistant is looking up now. */
  status(text: string): void;
  /** A step of the work starting, done or failed — the chat's timeline. */
  step?(step: AiStep): void;
  /** A piece of the answer. */
  text(delta: string): void;
  /** An approval card a proposal made, for the chat to show under the answer. */
  action?(card: AiActionCard): void;
}

export interface AskResult {
  /** The messages this question added, to keep — the question alone when it failed before an answer. */
  added: { role: "user" | "assistant" | "system"; content: ContentBlockParam[] | string }[];
  /** Every call's tokens — a call that did not finish counted at what it may have cost (lib/server/ai/meter.ts). */
  tokens: AiTokens;
  /** What they cost: each call priced on its own, at the model that served it (a server-side fallback's included). */
  costUsd: number;
  calls: number;
  /** Read tool calls. */
  queries: number;
  /** "refusal" when the model declined (it says so in `error`). */
  stop: string;
  error?: string;
  /** The API refused the request itself (400) — a file it could not take,
   *  among others. */
  badRequest?: boolean;
  /** The answer's text, joined, without the chat's follow-up block. */
  text: string;
  /** How long until the first word of the answer reached the person (null: none did), and the whole question. */
  firstTokenMs: number | null;
  totalMs: number;
}

/** How many rows a read brought back, from its result as the tools write
 *  it ({columns, rowCount, rows} or a list) — the parsed result, or its
 *  text — null when it is not counted. */
/** The app's links to the screens behind a read — its own, else its tool's
 *  tab or its access action's screen — that this person may open, in-app paths only. */
function readLinks(links: ReadResult["links"], tool: { title: string; tabs?: readonly string[]; access?: Action }, hidden: ReadonlySet<string>): { label: string; href: string }[] {
  const screens = [...(tool.tabs ?? []).flatMap((id) => TABS.find((tab) => tab.id === id)?.paths.slice(0, 1) ?? []), ...(tool.access ? [ACTIONS[tool.access].screen] : [])];
  const all = links ?? screens.map((href) => ({ label: tool.title, href }));
  return all.filter((link) => safeHref(link.href) && canSeePath(hidden, link.href)).slice(0, 20); // Trace too: its own screen key
}

export function rowsOf(result: unknown): number | null {
  let v = result;
  if (typeof v === "string") {
    const t = v.trimStart();
    if (!(t.startsWith("{") || t.startsWith("[")) || t.length > 400_000) return null;
    try { v = JSON.parse(t); } catch { return null; }
  }
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") {
    const o = v as { rowCount?: unknown; rows?: unknown; data?: unknown };
    if (typeof o.rowCount === "number") return o.rowCount;
    if (Array.isArray(o.rows)) return o.rows.length;
    if (Array.isArray(o.data)) return o.data.length;
  }
  return null;
}

/** The question as the API gets it: the person's words in their message
 *  (what the chat shows back), after the page they asked from when there is
 *  one — and after it the app's context for this question as a system message. */
export function questionMessages(question: string, context: string, page?: AiPageContext | null): MessageParam[] {
  return [
    { role: "user", content: [...(page ? [{ type: "text" as const, text: aiPageNote(page) }] : []), { type: "text", text: question }] },
    { role: "system", content: context },
  ];
}

/** The kept conversation as the API will take it. A system message must be
 *  followed by the assistant (or be last); one left behind by a question
 *  that failed before any answer is dropped. */
export function sendableHistory(history: MessageParam[]): MessageParam[] {
  const kept = history.filter((m, i) => m.role !== "system" || history[i + 1]?.role === "assistant");
  // a chat kept before a paused turn was joined to its rest: the halves joined
  // now, and a search left without its result dropped — the API refuses both
  const joined: MessageParam[] = [];
  for (const m of kept) {
    const prev = joined[joined.length - 1];
    if (prev && m.role === "assistant" && prev.role === "assistant" && Array.isArray(prev.content) && Array.isArray(m.content)) {
      joined[joined.length - 1] = { ...prev, content: [...prev.content, ...m.content] };
    } else joined.push(m);
  }
  return withAnsweredCalls(joined).map(withAnsweredSearches);
}

/** Each of the app's own tool calls with its result, as the API requires: a
 *  call goes only when the next message answers it, and a result only when
 *  the message before called it. A chat kept with one half of a pair (a
 *  failure between the two, a fault since mended) still sends. */
function withAnsweredCalls(messages: MessageParam[]): MessageParam[] {
  const idsOf = (m: MessageParam | undefined, type: "tool_use" | "tool_result") => {
    const ids = new Set<string>();
    if (m && Array.isArray(m.content)) for (const b of m.content) {
      if (type === "tool_use" && b.type === "tool_use") ids.add(b.id);
      if (type === "tool_result" && b.type === "tool_result") ids.add(b.tool_use_id);
    }
    return ids;
  };
  return messages.map((m, i) => {
    if (!Array.isArray(m.content)) return m;
    let content: ContentBlockParam[] = m.content;
    if (m.role === "assistant") {
      const answered = idsOf(messages[i + 1]?.role === "user" ? messages[i + 1] : undefined, "tool_result");
      content = content.filter((b) => b.type !== "tool_use" || answered.has(b.id));
    } else if (m.role === "user") {
      const called = idsOf(messages[i - 1]?.role === "assistant" ? messages[i - 1] : undefined, "tool_use");
      content = content.filter((b) => b.type !== "tool_result" || called.has(b.tool_use_id));
    }
    if (content.length === m.content.length) return m;
    return { ...m, content: content.length ? content : [{ type: "text", text: "(a look-up that did not finish was left out)" }] };
  });
}

/** The chat as its words alone — each question and each answer's text, the
 *  look-ups, their results and the app's context left out. What the API
 *  refuses is in those; this it always takes. The last resort when a kept
 *  chat cannot be sent as it is: the question is answered, with the chat's
 *  thread, instead of failing every time it is asked. */
export function textOnlyHistory(history: readonly MessageParam[]): MessageParam[] {
  const out: { role: "user" | "assistant"; content: ContentBlockParam[] }[] = [];
  for (const m of history) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    if (Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result")) continue;
    const texts: ContentBlockParam[] = (typeof m.content === "string" ? [m.content] : m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])))
      .filter((t) => t.trim())
      .map((text) => ({ type: "text", text }));
    if (texts.length === 0) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) out[out.length - 1] = { ...prev, content: [...prev.content, ...texts] };
    else out.push({ role: m.role, content: texts });
  }
  while (out[0]?.role === "assistant") out.shift();
  // a question left unanswered, then the new one: the turn between them says so
  if (out[out.length - 1]?.role === "user") out.push({ role: "assistant", content: [{ type: "text", text: "(this question was not answered)" }] });
  return out;
}

/** An assistant message's server-run searches, each with its result: a
 *  search whose result is not in the same message (a turn paused and never
 *  carried on) goes, with any result whose search is not there. */
function withAnsweredSearches(m: MessageParam): MessageParam {
  if (m.role !== "assistant" || !Array.isArray(m.content)) return m;
  const uses = new Set<string>();
  const answered = new Set<string>();
  for (const b of m.content) {
    if (b.type === "server_tool_use") uses.add(b.id);
    else if ("tool_use_id" in b && b.type !== "tool_result" && typeof b.tool_use_id === "string") answered.add(b.tool_use_id);
  }
  const content = m.content.filter((b) => {
    if (b.type === "server_tool_use") return answered.has(b.id);
    if ("tool_use_id" in b && b.type !== "tool_result" && typeof b.tool_use_id === "string") return uses.has(b.tool_use_id);
    return true;
  });
  if (content.length === m.content.length) return m;
  return { ...m, content: content.length ? content : [{ type: "text", text: "(a look-up that did not finish was left out)" }] };
}

/** Thinking blocks out — only for the plain fallback request, never kept. */
function withoutThinking(messages: MessageParam[]): MessageParam[] {
  return messages.map((m) =>
    typeof m.content === "string" ? m : { ...m, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") },
  );
}

/** The tool search: the model finds the tools it was not given up front by
 *  plain words ("record output", "sheet job") — a search, run by the API, of
 *  their names and descriptions, whose finds load into its context. */
const TOOL_SEARCH = { type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" } as const;

function apiTools(tools: readonly AiTool[], eager: boolean, loaded: ReadonlySet<string>): ApiToolUnion[] {
  const defs: ApiTool[] = tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.schema as unknown as ApiTool["input_schema"],
    // tool inputs stream as they are written (a long query shows up sooner);
    // the input is then the app's to check, which it does before running anything
    ...(eager ? { eager_input_streaming: true } : {}),
    // the rest wait for the tool search: their definitions stay out of the
    // context, and out of the cached prefix, until a question needs them
    ...(loaded.has(t.name) ? {} : { defer_loading: true }),
  }));
  return defs.some((d) => d.defer_loading) ? [TOOL_SEARCH, ...defs] : defs;
}

/** The tools a conversation's searches have found. */
function foundTools(messages: readonly MessageParam[]): Set<string> {
  const found = new Set<string>();
  for (const m of messages) {
    if (typeof m.content === "string") continue;
    for (const b of m.content) {
      if (b.type === "tool_search_tool_result" && b.content.type === "tool_search_tool_search_result") for (const r of b.content.tool_references) found.add(r.tool_name);
    }
  }
  return found;
}

/** The tools loaded from the first request: those marked so, and any tool
 *  the conversation already called without a search finding it — a chat from
 *  before the tools were searched for, whose calls the API reads against the
 *  definitions it was given. */
function loadedTools(tools: readonly AiTool[], messages: readonly MessageParam[]): Set<string> {
  const have = new Set(tools.map((t) => t.name));
  const found = foundTools(messages);
  const loaded = new Set(tools.filter((t) => t.loaded).map((t) => t.name));
  for (const m of messages) {
    if (typeof m.content === "string") continue;
    for (const b of m.content) if (b.type === "tool_use" && have.has(b.name) && !found.has(b.name)) loaded.add(b.name);
  }
  return loaded;
}

/** A search's finds that name a tool this person no longer has (a key taken
 *  away, a tool retired) are left out — the API refuses a reference to a tool
 *  it was not given. Every other message goes as it was kept. */
function withKnownFinds(messages: MessageParam[], names: ReadonlySet<string>): MessageParam[] {
  return messages.map((m) => {
    if (typeof m.content === "string") return m;
    let changed = false;
    const content = m.content.map((b) => {
      if (b.type !== "tool_search_tool_result" || b.content.type !== "tool_search_tool_search_result") return b;
      const refs = b.content.tool_references.filter((r) => names.has(r.tool_name));
      if (refs.length === b.content.tool_references.length) return b;
      changed = true;
      return { ...b, content: { ...b.content, tool_references: refs } };
    });
    return changed ? { ...m, content } : m;
  });
}

async function callModel(
  client: Anthropic,
  m: AiModelDef,
  system: Anthropic.Beta.Messages.BetaTextBlockParam[],
  tools: { full: ApiToolUnion[]; plain: ApiToolUnion[] },
  messages: MessageParam[],
  opts: { plain: boolean; answerNow: boolean; effort: AiEffort },
  events: AskEvents,
  signal: AbortSignal | undefined,
  /** What a call that did not finish is counted (it is billed all the same) — told before its error is thrown. */
  charge: (u: Unfinished) => void,
): Promise<Message> {
  const base = {
    model: m.id,
    max_tokens: MAX_TOKENS[opts.effort],
    system,
    output_config: { effort: opts.effort },
    // caches the conversation so far, on top of the system prompt's own mark
    cache_control: { type: "ephemeral" as const },
    ...(opts.answerNow ? { tool_choice: { type: "none" as const } } : {}),
  };
  const sent = opts.plain ? { tools: tools.plain, messages: withoutThinking(messages) } : { tools: tools.full, messages };
  const stream = opts.plain
    ? client.beta.messages.stream({ ...base, ...sent, thinking: { type: "adaptive" } }, { signal })
    : client.beta.messages.stream(
        {
          ...base,
          ...sent,
          // a changed system prompt (a new deployment's schema, a new tool)
          // drops the old thinking blocks instead of failing the conversation
          thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
          betas: ["thinking-binding-controls-2026-08-01", ...(m.fallbacks ? ["server-side-fallback-2026-07-01" as const] : [])],
          // a request the model declines is re-run server-side on the model
          // Anthropic recommends for that kind of refusal
          ...(m.fallbacks ? { fallbacks: "default" as const } : {}),
        },
        { signal },
      );
  const meter = meterStream(stream, { maxTokens: base.max_tokens, requestChars: () => requestChars({ system, ...sent }) });
  stream.on("text", (d) => events.text(d));
  stream.on("streamEvent", (e) => {
    if (e.type === "content_block_start" && e.content_block.type === "server_tool_use") events.status("Finding the tools for it");
  });
  try {
    return await stream.finalMessage();
  } catch (e) {
    charge(meter.unfinished(m.id, stoppedOnOurSide(e, signal)));
    throw e;
  }
}

/** The API's own message for a failed call, in words a person can act on. */
export function apiErrorText(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The Claude API key was refused — the owner should check ANTHROPIC_API_KEY on the server.";
  if (e instanceof Anthropic.PermissionDeniedError) return "The Claude API key may not use this model — the owner should check the key or pick another model.";
  if (e instanceof Anthropic.RateLimitError) return "Too many requests to Claude right now — try again in a minute.";
  if (e instanceof Anthropic.APIError) {
    const inner = (e.error as { error?: { message?: string } } | undefined)?.error?.message;
    return `Claude API error${e.status ? ` ${e.status}` : ""}: ${inner ?? e.message}`;
  }
  return e instanceof Error ? e.message : String(e);
}

export async function ask(opts: {
  apiKey: string;
  model: string;
  /** How hard it thinks — the owner's setting (an unknown one is the default). */
  effort?: string;
  history: MessageParam[];
  /** The new question: the person's message, then the app's context. */
  question: MessageParam[];
  tools: readonly AiTool[];
  ctx: ToolCtx;
  events: AskEvents;
  signal?: AbortSignal;
  maxCalls?: number;
  /** Leave time for the route to save the answer and usage before its limit. */
  timeoutMs?: number;
}): Promise<AskResult> {
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? Math.max(1, Math.min(AI_ASK_TIMEOUT_MAX, Math.floor(opts.timeoutMs!))) : AI_ASK_TIMEOUT_DEFAULT;
  // one model call may think for most of the question's time; the question's own deadline still rules
  const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 2, timeout: Math.max(180_000, Math.min(600_000, timeoutMs)) });
  const m = aiModel(opts.model);
  const effort = aiEffort(opts.effort);
  const system = systemBlocks();
  const byName = new Map(opts.tools.map((t) => [t.name, t]));
  const names: ReadonlySet<string> = new Set(byName.keys());
  const maxCalls = Number.isFinite(opts.maxCalls) ? Math.max(2, Math.min(AI_CALLS_RANGE.max, Math.floor(opts.maxCalls!))) : MAX_CALLS;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let history = sendableHistory(opts.history);
  const turn: MessageParam[] = [...opts.question];
  // what the app sent before this question, read once — the guides and table
  // definitions the chat holds — then this question's own on top
  let historyTexts = appTexts(history);
  const sentTexts = (results: ContentBlockParam[]) => [...historyTexts, ...appTexts([...turn, { role: "user", content: results }])];
  let tokens = NO_TOKENS;
  let cost = 0;
  /** A call that did not finish: billed all the same, so counted (the caps read it). */
  const charge = (u: Unfinished) => { tokens = addTokens(tokens, u.tokens); cost += u.costUsd; };
  let calls = 0;
  let queries = 0;
  let plain = false;
  /** The chat went as its words alone (textOnlyHistory) after the API refused it. */
  let wordsOnly = false;
  let jsonRetries = 0;
  let stop = "";
  let error: string | undefined;
  let wroteText = false;
  let answer = "";
  let badRequest = false;
  let resumed = false;
  let safeTurnLength = 1;
  /** The text of an answer cut off at the length limit — kept, with the note. */
  let partial: ContentBlockParam[] | null = null;
  const startedAt = Date.now();
  let firstTokenMs: number | null = null;
  /** The time budget is nearly spent: the next call answers, with what it has. */
  let outOfTime = false;
  // a tool that waits on a long run returns by then, leaving the answer its time
  const ctx: ToolCtx = { ...opts.ctx, deadline: startedAt + timeoutMs * TIME_BUDGET_SHARE - TOOL_RETURN_MARGIN_MS, signal };

  const events: AskEvents = {
    status: opts.events.status,
    step: opts.events.step,
    action: opts.events.action,
    text: (d) => {
      if (firstTokenMs === null && d.trim()) firstTokenMs = Date.now() - startedAt;
      wroteText = true;
      answer += d;
      opts.events.text(d);
    },
  };

  try {
    for (let step = 0; step < maxCalls; step++) {
      signal.throwIfAborted();
      // a second stretch of answer after a look-up starts on its own paragraph
      // (a paused turn picked up again carries straight on)
      if (wroteText && step > 0 && !resumed) events.text("\n\n");
      const continuing: boolean = resumed;
      resumed = false;
      let msg: Message;
      const textBeforeCall = answer;
      // most of the time gone after a round of look-ups: the answer now, from
      // what was read, rather than a timeout with nothing — the note goes
      // with the last results, where the model reads it
      if (!outOfTime && step > 0 && Date.now() - startedAt > timeoutMs * TIME_BUDGET_SHARE) {
        outOfTime = true;
        const last = turn[turn.length - 1];
        if (last?.role === "user" && Array.isArray(last.content)) last.content.push({ type: "text", text: "The time for this question is nearly up — answer now with what you have, and say what you could not check." });
      }
      // the model reads the question, or what its look-ups brought back
      events.status(step === 0 ? "Reading the question" : "Thinking it through");
      try {
        const sent = withKnownFinds([...history, ...turn], names);
        const loaded = loadedTools(opts.tools, sent);
        const tools = { full: apiTools(opts.tools, true, loaded), plain: apiTools(opts.tools, false, loaded) };
        msg = await callModel(client, m, system, tools, sent, { plain, answerNow: step === maxCalls - 1 || outOfTime, effort }, events, signal, charge);
        jsonRetries = 0;
      } catch (e) {
        // Once words reached the person, replaying the request would duplicate
        // them. An abort or an unrelated failure must never start another call.
        // What was streamed before a stop is kept as the answer, with the note.
        if (signal.aborted && answer !== textBeforeCall) partial = [{ type: "text", text: answer.slice(textBeforeCall.length) }];
        if (signal.aborted || answer !== textBeforeCall) throw e;
        // a 400 on the full request: the plain one, once, for the rest of the
        // question — a beta feature the account does not have, or history the
        // API will not take with its thinking blocks
        if (e instanceof Anthropic.BadRequestError && !plain) {
          plain = true;
          step--;
          resumed = continuing; // a retried carry-on still joins the paused turn
          continue;
        }
        // refused again: the chat before this question as its words alone,
        // once — a kept chat the API will not take must not fail every question
        if (e instanceof Anthropic.BadRequestError && !wordsOnly && history.length > 0) {
          console.error("AI: the API refused the chat; asking again with its words alone", apiErrorText(e));
          wordsOnly = true;
          history = textOnlyHistory(history);
          historyTexts = appTexts(history);
          step--;
          resumed = continuing;
          continue;
        }
        // a tool input that was not even JSON (a streamed input cut short):
        // the same request again, at most twice
        if ((e instanceof SyntaxError || (e instanceof Error && e.message.startsWith("Unable to parse tool parameter JSON"))) && jsonRetries++ < 2) {
          step--;
          resumed = continuing;
          continue;
        }
        throw e;
      }
      calls++;
      const used = callUsage(msg.usage, msg.model, m.id);
      tokens = addTokens(tokens, used.tokens);
      cost += used.costUsd;
      stop = msg.stop_reason ?? "";

      // declined even by the fallback: what it started is not kept (it may
      // hold a tool call cut off half-way)
      if (msg.stop_reason === "refusal") {
        error = "Claude declined to answer this question.";
        break;
      }
      const uses = msg.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
      // cut off at the token limit in the middle of a tool call: its input is
      // not to be trusted, and a call left unanswered would break the chat
      if (msg.stop_reason === "max_tokens" && uses.length > 0) {
        error = "The answer ran too long and was cut off — ask again, more narrowly.";
        break;
      }
      // a paused turn's rest joins it in one message: the search it paused on
      // and that search's result must sit in the same message
      const before = turn[turn.length - 1];
      if (continuing && before?.role === "assistant" && Array.isArray(before.content)) {
        turn[turn.length - 1] = { role: "assistant", content: [...before.content, ...(msg.content as ContentBlockParam[])] };
      } else turn.push({ role: "assistant", content: msg.content as ContentBlockParam[] });
      if (msg.stop_reason === "max_tokens") {
        // what was streamed stays the answer (its text blocks; a half-written
        // call would not be trusted anyway and there is none here)
        partial = (turn[turn.length - 1].content as ContentBlockParam[]).filter((b) => b.type === "text");
        error = "The answer reached its length limit and is incomplete — narrow the question before continuing.";
        break;
      }
      // a turn the API paused (a search of its own running long): sent back
      // as it is, the model carries on from there
      if (msg.stop_reason === "pause_turn") {
        if (step === maxCalls - 1) {
          error = "The assistant reached its work limit while looking up tools. Ask a narrower question.";
          break;
        }
        resumed = true;
        continue;
      }
      if (msg.stop_reason !== "tool_use" || uses.length === 0) break;
      if (step === maxCalls - 1) {
        error = "The assistant reached its work limit before finishing. No further tools were run.";
        break;
      }

      // The calls of one turn, in the model's order: the reads that sit
      // together run at the same time (a look-up waits on the database, not
      // on the others), a change runs alone and after every read before it
      // — and clears what those reads cached, since it may have changed it.
      const results = new Map<string, ToolResult>();
      const readCache = new Map<string, ReadResult>();
      /** Calls handed to their tool — one without a result was interrupted. */
      const started = new Set<string>();
      const runRead = async (u: Anthropic.Beta.Messages.BetaToolUseBlock, tool: AiTool, firstByKey: Map<string, Promise<ReadResult>>, retryByKey: Map<string, Promise<ReadResult>>) => {
        if (signal.aborted) return;
        started.add(u.id);
        const checked = checkToolInput(tool, u.input);
        if (!checked.ok) {
          results.set(u.id, { type: "tool_result", tool_use_id: u.id, is_error: true, content: `Invalid call — ${checked.error}` });
          return;
        }
        const status = tool.status?.(checked.input);
        const title = typeof status === "string" && status.trim() ? status.trim() : tool.title;
        events.status(title);
        events.step?.({ id: u.id, kind: "read", text: title, state: "start" });
        const t0 = Date.now();
        let r: ReadResult;
        const key = JSON.stringify([tool.name, stableInput(checked.input)]);
        const reusable = !!tool.cacheable;
        // a failed look-up is a result too, never a throw
        const run = async (): Promise<ReadResult> => {
          queries++;
          try {
            const got = await tool.run(checked.input, { ...ctx, toolUseId: u.id });
            if (got.ok && got.text.length > RESULT_MAX_CHARS) return { ok: false, text: `The result is too long to read whole (${got.text.length} characters). Ask for less: a narrower filter, one day, one plan or one order at a time.` };
            if (reusable && got.ok) readCache.set(key, got);
            return got;
          } catch (e) {
            return { ok: false, text: `The look-up failed: ${e instanceof Error ? e.message : String(e)}` };
          }
        };
        const cached = reusable ? readCache.get(key) : undefined;
        if (cached) r = cached;
        else if (reusable && firstByKey.has(key)) {
          // the same read is already running in this batch: its result —
          // or, when it failed, ONE more try shared by every duplicate
          r = await firstByKey.get(key)!;
          if (!r.ok) {
            let retry = retryByKey.get(key);
            if (!retry) {
              retry = run();
              retryByKey.set(key, retry);
            }
            r = await retry;
          }
        } else {
          const p = run();
          if (reusable) firstByKey.set(key, p);
          r = await p;
        }
        if (r.ok && r.action) events.action?.(r.action);
        const read = readContent(r.text, r.ok ? readLinks(r.links, tool, ctx.hidden) : []);
        const content = read.content;
        const rows = r.ok ? rowsOf(read.data) : null;
        events.step?.({ id: u.id, kind: "read", text: title, state: r.ok ? "done" : "error", ms: Date.now() - t0, ...(rows === null ? {} : { rows }) });
        results.set(u.id, { type: "tool_result", tool_use_id: u.id, ...(r.ok ? {} : { is_error: true }), content });
      };
      try {
        let i = 0;
        while (i < uses.length) {
          signal.throwIfAborted();
          const u = uses[i];
          const tool = byName.get(u.name);
          if (!tool) {
            results.set(u.id, { type: "tool_result", tool_use_id: u.id, is_error: true, content: `There is no tool "${u.name}" for this person.` });
            i++;
            continue;
          }
          // this read and every read right after it, together — a read
          // that changes what the others start from runs alone, in order
          const batch: { u: Anthropic.Beta.Messages.BetaToolUseBlock; tool: AiTool }[] = [];
          while (i < uses.length) {
            const t = byName.get(uses[i].name);
            if (!t) break;
            if (batch.length > 0 && (t.serial || batch[0].tool.serial)) break;
            batch.push({ u: uses[i], tool: t });
            i++;
          }
          const firstByKey = new Map<string, Promise<ReadResult>>();
          const retryByKey = new Map<string, Promise<ReadResult>>();
          await Promise.all(batch.map((b) => runRead(b.u, b.tool, firstByKey, retryByKey)));
        }
      } finally {
        const content: ContentBlockParam[] = uses.map((u) => results.get(u.id) ?? {
          type: "tool_result", tool_use_id: u.id, is_error: true,
          content: started.has(u.id) ? "The call was interrupted before its result came back." : "Not run because the answer was interrupted.",
        } satisfies ToolResult);
        const answered = uses.flatMap((u) => {
          const tool = byName.get(u.name);
          const r = results.get(u.id);
          return tool && r && !r.is_error ? [{ tool, input: u.input }] : [];
        });
        content.push(...contextAfter(answered, sentTexts(content)));
        if (step + 1 === maxCalls - 1) content.push({ type: "text", text: "That is the last tool call for this question — answer now with what you have, and say what you could not check." });
        turn.push({ role: "user", content });
        safeTurnLength = turn.length;
      }
    }
  } catch (e) {
    error = signal.aborted ? "The answer took too long or was stopped." : apiErrorText(e);
    badRequest = e instanceof Anthropic.BadRequestError;
  }

  if (!error && turn[turn.length - 1]?.role !== "assistant") error = "The assistant reached its work limit before finishing. Ask a narrower question.";

  // Keep completed tool calls. Interrupted calls have an explicit result, so
  // the next request never contains an unanswered tool call.
  const last = turn[turn.length - 1];
  const complete = !error && last.role === "assistant";
  const note: ContentBlockParam = { type: "text", text: `This answer did not finish: ${error}` };
  const kept: MessageParam[] = complete ? turn
    : partial && partial.length > 0
      // the cut-off text the person was shown, then the note, as one turn —
      // after the complete tool rounds before it
      ? [...turn.slice(0, last.role === "assistant" ? turn.length - 1 : safeTurnLength), { role: "assistant", content: [...partial, note] }]
      : safeTurnLength > 1
        ? [...turn.slice(0, safeTurnLength), { role: "assistant", content: [note] }]
        : turn.slice(0, 1);
  const added = kept.map((t) => ({ role: t.role as "user" | "assistant" | "system", content: t.content as ContentBlockParam[] | string }));
  return { added, tokens, costUsd: Math.round(cost * 1e6) / 1e6, calls, queries, stop, error, ...(badRequest ? { badRequest } : {}), text: withoutFollowups(answer), firstTokenMs, totalMs: Date.now() - startedAt };
}

/** JSON tool input, sorted so property order cannot defeat read deduplication. */
function stableInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableInput);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, stableInput(v)]));
  return value;
}

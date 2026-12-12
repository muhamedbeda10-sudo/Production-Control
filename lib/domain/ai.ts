// The AI assistant's rules that need no database: the models the owner can
// pick and what they cost, what one question cost, who may ask right now,
// and what the assistant's SQL may be and how its rows go back to it.

import type { AiActionCard } from "@/lib/domain/aiActions";
import type { ProductLine } from "@/lib/domain/lines";
import { formatFactoryMomentLong } from "@/lib/domain/format";
import { factoryZoneAt } from "@/lib/domain/dates";

/** What a model's tokens cost, in US dollars per million tokens. */
export interface AiPrice {
  inUsd: number;
  outUsd: number;
  cacheReadUsd: number;
  /** A five-minute cache write — 1.25× the input price. */
  cacheWriteUsd: number;
  /** A dearer rate card for one call whose prompt (input + cache read + cache
   *  write) is over `above` tokens (Claude Haiku 5.5 past 100K). */
  long?: { above: number } & Omit<AiPrice, "long">;
}

export interface AiModelDef extends AiPrice {
  id: string;
  label: string;
  note: string;
  /** The API re-runs a declined request on another model (server-side fallback). */
  fallbacks: boolean;
}

// The Claude API's prices (checked 10-12-2026): Opus 5.5 $4 / $20, cache read $0.20 (0.05×); Sonnet 5.5 $2 / $10, cache
// read $0.10 (0.05×); Haiku 5.5 $0.10 / $0.50 up to a 100K-token prompt and $0.50 / $2.50 past it, cache read 0.1×.
// A five-minute cache write is 1.25× the input price on all of them.
export const AI_MODELS: AiModelDef[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "The most capable — the best answers and suggestions", inUsd: 4, outUsd: 20, cacheReadUsd: 0.2, cacheWriteUsd: 5, fallbacks: true },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "Half the price and quick — good for everyday questions", inUsd: 2, outUsd: 10, cacheReadUsd: 0.1, cacheWriteUsd: 2.5, fallbacks: true },
  {
    id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "The cheapest — simple look-ups", inUsd: 0.1, outUsd: 0.5, cacheReadUsd: 0.01, cacheWriteUsd: 0.125, fallbacks: false,
    long: { above: 100_000, inUsd: 0.5, outUsd: 2.5, cacheReadUsd: 0.05, cacheWriteUsd: 0.625 },
  },
];

/** The models an answer may come back from without being picked here: the server-side fallback (`fallbacks:
 *  "default"`) re-runs a declined request on the model Anthropic picks for that kind of refusal, and that answer is
 *  billed at THAT model's rates — so it is counted at them. */
const OTHER_PRICES: Readonly<Record<string, AiPrice>> = {
  "claude-fable-5-2": { inUsd: 8, outUsd: 40, cacheReadUsd: 0.2, cacheWriteUsd: 10 },
  "claude-fable-5-1": { inUsd: 10, outUsd: 50, cacheReadUsd: 0.25, cacheWriteUsd: 12.5 },
  "claude-opus-5": { inUsd: 5, outUsd: 25, cacheReadUsd: 0.5, cacheWriteUsd: 6.25 },
  "claude-opus-4-8": { inUsd: 5, outUsd: 25, cacheReadUsd: 0.5, cacheWriteUsd: 6.25 },
  "claude-opus-4-7": { inUsd: 5, outUsd: 25, cacheReadUsd: 0.5, cacheWriteUsd: 6.25 },
  "claude-sonnet-5": { inUsd: 2, outUsd: 10, cacheReadUsd: 0.2, cacheWriteUsd: 2.5 },
  "claude-sonnet-4-6": { inUsd: 3, outUsd: 15, cacheReadUsd: 0.3, cacheWriteUsd: 3.75 },
  "claude-haiku-4-5": { inUsd: 1, outUsd: 5, cacheReadUsd: 0.1, cacheWriteUsd: 1.25 },
};

/** A model this table does not know is counted at the dearest rates it knows — never as free, never under. */
const UNKNOWN_PRICE: AiPrice = OTHER_PRICES["claude-fable-5-1"];

/** The rates an answer is billed at, by the model id the API answered with (a dated id is its model's). */
export function priceOf(id: string | null | undefined): AiPrice {
  if (!id) return AI_MODELS[0];
  const all: [string, AiPrice][] = [...AI_MODELS.map((m): [string, AiPrice] => [m.id, m]), ...Object.entries(OTHER_PRICES)];
  const exact = all.find(([k]) => k === id);
  if (exact) return exact[1];
  // the longest id it starts with ("claude-opus-5-5-2026…" is Opus 5.5, not Opus 5)
  const dated = all.filter(([k]) => id.startsWith(`${k}-`)).sort((a, b) => b[0].length - a[0].length)[0];
  return dated?.[1] ?? UNKNOWN_PRICE;
}

export const DEFAULT_AI_MODEL = AI_MODELS[0].id;

export function aiModel(id: string | null | undefined): AiModelDef {
  return AI_MODELS.find((m) => m.id === id) ?? AI_MODELS[0];
}

/** How hard the model thinks before it answers (the API's output_config.effort)
 *  — every model above takes all five. Higher answers harder questions better,
 *  and costs more tokens and time. */
export const AI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];
export const DEFAULT_AI_EFFORT: AiEffort = "medium";

export const AI_EFFORT_LABEL: Record<AiEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

export function isAiEffort(v: unknown): v is AiEffort {
  return typeof v === "string" && (AI_EFFORTS as readonly string[]).includes(v);
}

/** A stored effort as the API takes it — anything unknown is the default. */
export function aiEffort(v: string | null | undefined): AiEffort {
  return isAiEffort(v) ? v : DEFAULT_AI_EFFORT;
}

/** The model calls one question may take, as the owner may set it. */
export const AI_CALLS_RANGE = { min: 4, max: 30 } as const;

/** The longest "keep chats for N days" the owner can set (ten years). */
export const AI_CHAT_KEEP_MAX_DAYS = 3650;

/** The owner's "keep chats for N days" as typed: empty or 0 = keep every chat (the default), a whole number of days
 *  up to AI_CHAT_KEEP_MAX_DAYS, else null (not a setting). */
export function chatKeepDaysOf(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (s === "") return 0;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= AI_CHAT_KEEP_MAX_DAYS ? n : null;
}

export interface AiTokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const NO_TOKENS: AiTokens = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

export function addTokens(a: AiTokens, b: AiTokens): AiTokens {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

/** What ONE model call's tokens cost, in US dollars, on the model that answered it — on its long-prompt rate card
 *  when that call's prompt was past the threshold. Calls are priced one by one and summed: a sum of tokens has no
 *  one prompt length. */
export function costUsd(model: string, t: AiTokens): number {
  const base = priceOf(model);
  const prompt = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  const m = base.long && prompt > base.long.above ? base.long : base;
  const usd = (t.inputTokens * m.inUsd + t.outputTokens * m.outUsd + t.cacheReadTokens * m.cacheReadUsd + t.cacheWriteTokens * m.cacheWriteUsd) / 1_000_000;
  return roundUsd(usd);
}

const roundUsd = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

/** A response's usage as the API reports it (the SDK's Usage or BetaUsage). */
export interface ApiUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  /** Per attempt: a server-side fallback's declined attempt and the fallback that served the answer each carry their
   *  own model — billing's source of truth when it is there. */
  iterations?: readonly (ApiUsage & { type?: string; model?: string | null })[] | null;
}

export function usageTokens(u: ApiUsage): AiTokens {
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

/** What one finished call used and cost: priced at the model that served it (`served`, the response's own model —
 *  after a server-side fallback not the one asked), each attempt of a fallback at its own model's rates. */
export function callUsage(u: ApiUsage, served: string | null | undefined, asked: string): { tokens: AiTokens; costUsd: number } {
  const its = (u.iterations ?? []).filter((x) => x.type === "message" || x.type === "fallback_message");
  if (its.length === 0) {
    const tokens = usageTokens(u);
    return { tokens, costUsd: costUsd(served || asked, tokens) };
  }
  let tokens = NO_TOKENS;
  let usd = 0;
  for (const x of its) {
    const t = usageTokens(x);
    tokens = addTokens(tokens, t);
    usd += costUsd(x.model || served || asked, t);
  }
  return { tokens, costUsd: roundUsd(usd) };
}

/** Output tokens a model is counted to write per second while its stream runs and nothing says how many it wrote:
 *  the thinking streams no text (its display is omitted), so a call stopped half-way is counted by the time it ran.
 *  Generous on purpose — a stopped answer is never counted under what it may have cost. */
export const AI_ESTIMATE_OUT_PER_SEC = 100;

/** A call that did not finish (stopped, timed out, the stream broke): what it may have cost, from what came back —
 *  the input the API reported when it started (else, for a call stopped before anything came back, the request's
 *  size at about four characters a token), and the output reported, else written so far (about three characters a
 *  token), else the time it streamed; never past the call's max_tokens. */
export function unfinishedTokens(o: {
  /** The usage the stream reported so far (message_start, any message_delta); null when it never started. */
  usage: ApiUsage | null;
  /** Characters streamed so far: text, thinking, tool input. */
  outChars: number;
  /** How long it streamed, from its start. */
  streamMs: number;
  maxTokens: number;
  /** The request's size in characters, counted only when nothing came back; 0 when it should not be (the API
   *  refused the request, so nothing was billed). */
  requestChars: number;
}): AiTokens {
  const base = o.usage ? usageTokens(o.usage) : { ...NO_TOKENS, inputTokens: Math.ceil(o.requestChars / 4) };
  const written = Math.max(base.outputTokens, Math.ceil(o.outChars / 3), o.usage ? Math.ceil((o.streamMs / 1000) * AI_ESTIMATE_OUT_PER_SEC) : 0);
  return { ...base, outputTokens: Math.min(o.maxTokens, written) };
}

/** "$0.042", "$1.20", "$12" — small sums keep the cents that matter. */
export function usdText(v: number): string {
  if (v === 0) return "$0";
  if (Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  if (Math.abs(v) < 1) return `$${v.toFixed(3)}`;
  return `$${v.toFixed(2)}`;
}

/** The first instant of the calendar month a moment falls in (UTC — how the
 *  API bills). The monthly caps count from here. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export type AiDeny = "noKey" | "off" | "noAccess" | "userDayCap" | "userCap" | "plantDayCap" | "plantCap";

export interface AiGate {
  isOwner: boolean;
  hasKey: boolean;
  /** Open to the team (the owner can use it either way). */
  enabled: boolean;
  /** The person's own caps (0 = none of their own). */
  access: { enabled: boolean; monthlyUsd: number; dailyUsd?: number } | null;
  /** Spent this month / this factory day. */
  userSpent: number;
  userSpentToday?: number;
  plantSpent: number;
  plantSpentToday?: number;
  /** The plant's caps (0 = none). */
  plantCap: number;
  plantDayCap?: number;
}

export const AI_DENY_TEXT: Record<AiDeny, string> = {
  noKey: "The assistant has no Claude API key yet — the owner sets ANTHROPIC_API_KEY on the server.",
  off: "The assistant is switched off for now.",
  noAccess: "The assistant is not opened for your account — ask the owner.",
  userDayCap: "You have used today's AI allowance — it starts again tomorrow.",
  userCap: "You have used this month's AI allowance — ask the owner to raise it.",
  plantDayCap: "The plant's AI budget for today is used up — it starts again tomorrow.",
  plantCap: "The plant's AI budget for this month is used up — the owner can raise it.",
};

/** Whether a person may ask now, and why not. The owner holds no allowance
 *  of their own, but the plant's caps hold for them too — it is what guards
 *  the account's credit. */
export function aiDecision(g: AiGate): { ok: true } | { ok: false; reason: AiDeny } {
  if (!g.hasKey) return { ok: false, reason: "noKey" };
  if (!g.isOwner) {
    if (!g.enabled) return { ok: false, reason: "off" };
    if (!g.access?.enabled) return { ok: false, reason: "noAccess" };
    if ((g.access.dailyUsd ?? 0) > 0 && (g.userSpentToday ?? 0) >= g.access.dailyUsd!) return { ok: false, reason: "userDayCap" };
    if (g.access.monthlyUsd > 0 && g.userSpent >= g.access.monthlyUsd) return { ok: false, reason: "userCap" };
  }
  if ((g.plantDayCap ?? 0) > 0 && (g.plantSpentToday ?? 0) >= g.plantDayCap!) return { ok: false, reason: "plantDayCap" };
  if (g.plantCap > 0 && g.plantSpent >= g.plantCap) return { ok: false, reason: "plantCap" };
  return { ok: true };
}

/** Whether the AI tab shows for someone at all — a cap reached still shows
 *  it (the page says why it cannot answer). */
export function aiVisible(g: Pick<AiGate, "isOwner" | "hasKey" | "enabled" | "access">): boolean {
  if (!g.hasKey) return g.isOwner;
  return g.isOwner || (g.enabled && !!g.access?.enabled);
}

/** Where a conversation's questions come from: the app's chat, or the person's WhatsApp (ADR 0064). */
export type AiChannel = "app" | "whatsapp";

/** A conversation's name: the first line of its first question. */
export function conversationTitle(question: string): string {
  const line = question.trim().split(/\r?\n/)[0].replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line || "New chat";
}

// ---- the assistant's SQL ----

/** The tables the assistant may not read (revoked from ai_reader by the
 *  ai_assistant migration); of User it reads these columns alone. */
export const AI_PRIVATE_TABLES = [
  "Session", "LoginFailure", "UserPref",
  "AiSettings", "AiAccess", "AiConversation", "AiMessage", "AiUsage", "AiAction",
  "AiInboxItem", "PushSubscription", "PushKeys", "AiFile",
  "AppEvent", "AiFeedback",
  "MaterialImport", "MaterialRevision", "AuditLog",
  "MtrSyncRun", "FeatureFlag", "WhatsAppMessage",
] as const;
export const AI_USER_COLUMNS = ["id", "name", "active"] as const;

/** Tables the assistant reads through a view alone (ai_reader holds no grant on
 *  the table; migration ai_reader_counted_rows): the schema it is given names
 *  the view. TrackRowLive = the rows the engine counts (no 'sheet-gone', no
 *  voided row), so a count in SQL is the engine's (D224). */
export const AI_TABLE_VIEWS: Readonly<Record<string, { view: string; note: string }>> = {
  TrackRow: {
    view: "TrackRowLive",
    note: 'A view of "TrackRow" (not readable itself): the rows the tracking engine counts only, none with origin \'sheet-gone\' and none voided.',
  },
};

/** The query with its comments and string literals blanked: what is left names tables. A literal may be an E'…'
 *  (backslash escapes) or carry '' inside; a block comment runs to its first close. */
const SQL_NOISE = /\/\*[\s\S]*?(?:\*\/|$)|--[^\n]*|[eE]'(?:[^'\\]|\\[\s\S]|'')*'?|'(?:[^']|'')*'?/g;
export const sqlCode = (sql: string): string => sql.replace(SQL_NOISE, " ");

/** The table a query reads (its quoted name, outside comments and string literals) that is read through its view
 *  instead (AI_TABLE_VIEWS), or null. "TrackRowLive" is not "TrackRow": the name must close its quotes. */
export function viewedTableIn(sql: string): string | null {
  const code = sqlCode(sql);
  return Object.keys(AI_TABLE_VIEWS).find((t) => code.includes(`"${t}"`)) ?? null;
}

/** The tables behind a screen the owner can hide from someone. A person who
 *  does not see the screen is not read its data by the assistant either.
 *  Only data that lives on ONE screen is listed: the orders, the daily log,
 *  the plans and the machines are every screen's, and stay readable. */
export const AI_TAB_TABLES: Record<string, readonly string[]> = {
  closeout: ["CloseoutEntry", "CloseoutNote", "ClosingCutover", "ClosingCutoverRun"],
  // the machine stops are recorded there; the attendance (TrackRow, tab att) since 09-12
  shifts: ["DeptDayHours", "MachineDowntime", "TrackRow"],
  // TrackRow holds every recorded input in one table (the Log, the attendance, the TX plans, the MTR): it is closed
  // to SQL whole as soon as one screen whose data is in it is hidden — get_production_report and get_orders read
  // what the person's screens show instead
  log: ["TrackRow", "TrackRecording"],
  tracker: ["TrackRow"],
  "tracker.lv": ["TrackRow"],
  "report.production": ["TrackRow"],
  cutplan: ["CutPlan", "CutPlanLine"],
  capacity: ["CapItem", "CapStep", "CapLabour", "CapScenario"],
};

/** The tables behind a right of its own that is more than a write: someone
 *  without the key is not read them by the assistant either, whatever screens
 *  they see. */
export const AI_PERM_TABLES: Readonly<Record<string, readonly string[]>> = {
  // none now
};

/** The tables closed to someone by the rights they do not hold. */
export function blockedTablesForPerms(has: (key: string) => boolean): string[] {
  return withViews(Object.entries(AI_PERM_TABLES).flatMap(([k, tables]) => (has(k) ? [] : tables)));
}

/** The tables closed to someone by the screens hidden from them. */
export function blockedTablesFor(hidden: ReadonlySet<string>): string[] {
  return withViews([...new Set([...hidden].flatMap((t) => AI_TAB_TABLES[t] ?? []))]);
}

/** A closed table closes the view it is read through too (AI_TABLE_VIEWS: "TrackRow" → "TrackRowLive"). */
function withViews(tables: readonly string[]): string[] {
  return [...tables, ...tables.flatMap((t) => (AI_TABLE_VIEWS[t] ? [AI_TABLE_VIEWS[t].view] : []))];
}

/** The first closed table a query names, or null. Table names are case
 *  sensitive and must be double-quoted to resolve at all, so the quoted name
 *  is what to look for. The XML functions that run a query given as text
 *  could name a table without quoting it in the statement, and a
 *  Unicode-escaped identifier can name one without spelling it, so with
 *  anything closed both are refused outright. */
export function blockedTableIn(sql: string, blocked: readonly string[]): string | null {
  if (blocked.length === 0) return null;
  if (/\b(query|table|cursor|schema|database)_to_xml/i.test(sql)) return blocked[0];
  // the text-search statistics run a query given as text too (ts_stat('SELECT …'))
  if (/\b(ts_stat|ts_rewrite)\s*\(/i.test(sql)) return blocked[0];
  // a Unicode-escaped identifier (U&"\004FdooEntry") names a table without
  // spelling it, so it is refused the same way
  if (/\bU&"/i.test(sql)) return blocked[0];
  // the planner's statistics (pg_stats, pg_statistic …) carry sampled VALUES
  // of every readable table's columns, keyed by the table's name as text; the
  // catalog and information_schema name a closed table's columns and counts
  if (/\b(pg_stat\w*|pg_catalog|pg_class|pg_attribute|pg_description|information_schema)\b/i.test(sql)) return blocked[0];
  // the name as a string literal reaches those same views and the catalog
  return blocked.find((t) => sql.includes(`"${t}"`) || sql.includes(`'${t}'`)) ?? null;
}

/** Rows handed back per query — anything bigger is for SQL to aggregate. */
export const AI_ROW_LIMIT = 200;
/** How much of a result goes back to the model, in characters. */
export const AI_RESULT_CHARS = 30_000;
/** One row as the database hands it over, in characters of its JSON: cut there by the database itself, so no row
 *  (a long note, a file's bytes) is ever carried whole into the app — a result is at most AI_ROW_LIMIT + 1 rows of
 *  this, about 800 KB, before formatRows cuts it to AI_RESULT_CHARS. */
export const AI_ROW_CHARS = 4_000;
/** The column a row cut at AI_ROW_CHARS comes back in, as the text that was kept. */
export const AI_ROW_CUT = "_row_cut";

/** Leading whitespace and comments off, so the first keyword can be read. */
function stripLead(sql: string): string {
  let s = sql;
  for (;;) {
    const t = s.replace(/^\s+/, "");
    if (t.startsWith("--")) { const nl = t.indexOf("\n"); s = nl < 0 ? "" : t.slice(nl + 1); continue; }
    if (t.startsWith("/*")) { const end = t.indexOf("*/"); s = end < 0 ? "" : t.slice(end + 2); continue; }
    return t;
  }
}

/** One read-only statement, wrapped so it can only ever be a query, never
 *  return more than the limit (+1, to tell a full result from a cut one), and
 *  each row comes back as its JSON cut by the database past AI_ROW_CHARS (aiRow).
 *  The database login is what really keeps it read-only; this keeps the
 *  statement to one SELECT. */
export function prepareSql(raw: string, limit = AI_ROW_LIMIT): { sql: string } | { error: string } {
  const body = (raw ?? "").trim().replace(/;\s*$/, "");
  const head = stripLead(body);
  if (!head) return { error: "Empty query." };
  if (!/^(select|with)\b/i.test(head)) return { error: "Only a SELECT (or WITH … SELECT) query can run." };
  if (body.includes(";")) return { error: "One statement only — remove the semicolons." };
  // a Unicode-escaped name (U&"pg_\0073leep", or any UESCAPE) spells a
  // function the list below cannot see — no reading query needs one
  if (/\bU&["']/i.test(body) || /\bUESCAPE\b/i.test(body)) return { error: "Unicode-escaped names are not allowed — write the name plainly." };
  // a SELECT can still change the session or hold the connection: a lifted
  // statement timeout, a sleep, a cancelled or terminated backend, a lock —
  // named plainly, quoted ("pg_sleep"), schema-qualified or with a comment
  // before the parenthesis, so the name alone is what is looked for
  const held = /\b(set_config|pg_sleep\w*|pg_cancel_backend|pg_terminate_backend|pg_advisory_\w+|pg_try_advisory_\w+|pg_reload_conf|lo_\w+|pg_read_\w+|pg_ls_\w+|dblink\w*)\b/i.exec(body);
  if (held) return { error: `${held[1]}() is not for reading the data — leave it out.` };
  return { sql: `SELECT left(row_to_json(ai_q)::text, ${AI_ROW_CHARS + 1}) AS ai_row FROM (\n${body}\n) AS ai_q LIMIT ${limit + 1}` };
}

/** A timestamp as JSON text from the database (the app's timestamps are UTC, kept without a zone). */
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:\d{2})?)?$/;

/** One row of prepareSql's result (its JSON, cut by the database past AI_ROW_CHARS) back as columns, timestamps
 *  written as the app writes them; a row that was cut keeps its first characters in the one column AI_ROW_CUT. */
export function aiRow(text: unknown): Record<string, unknown> {
  const s = typeof text === "string" ? text : String(text ?? "");
  if (s.length <= AI_ROW_CHARS) {
    try {
      const row = JSON.parse(s) as Record<string, unknown>;
      for (const [k, v] of Object.entries(row)) {
        if (typeof v !== "string" || !PG_TIMESTAMP.test(v)) continue;
        const d = new Date(/[+-]\d{2}(:\d{2})?$/.test(v) ? v : `${v}Z`);
        if (!Number.isNaN(d.getTime())) row[k] = d.toISOString();
      }
      return row;
    } catch { /* not whole JSON: kept as text below */ }
  }
  return { [AI_ROW_CUT]: `${s.slice(0, AI_ROW_CHARS)}…` };
}

/** A value as JSON can carry it: whole-number bigints as numbers, dates as
 *  ISO text, Prisma decimals as numbers. */
export function jsonSafe(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString();
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (typeof v === "object") {
    const o = v as { toNumber?: () => number; constructor?: { name?: string } };
    if (typeof o.toNumber === "function") return o.toNumber();
    if (v instanceof Uint8Array) return `<${v.length} bytes>`;
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, jsonSafe(x)]));
  }
  return v;
}

/** The rows as the model reads them: the columns once, then each row as a
 *  list — about half the tokens of a list of objects. Cut to the limit and
 *  to a size the conversation can carry, and say so when cut. */
export function formatRows(rows: readonly Record<string, unknown>[], limit = AI_ROW_LIMIT, maxChars = AI_RESULT_CHARS): string {
  // every column of the rows kept (a row the database cut has only its own)
  const kept = rows.slice(0, limit);
  const columns = [...new Set(kept.flatMap((r) => Object.keys(r)))];
  const all = kept.map((r) => columns.map((c) => jsonSafe(r[c])));
  const cut = kept.some((r) => AI_ROW_CUT in r)
    ? `A row longer than ${AI_ROW_CHARS} characters is cut to its first ones, in ${AI_ROW_CUT}: select fewer or shorter columns (left(col, n)).` : "";
  const render = (n: number, note?: string) => {
    const said = [note, cut].filter(Boolean).join(" ");
    return JSON.stringify({ columns, rowCount: n, ...(n < rows.length ? { truncated: true } : {}), ...(said ? { note: said } : {}), rows: all.slice(0, n) });
  };
  let n = all.length;
  let text = render(n, rows.length > limit ? `More than ${limit} rows — only the first ${limit} are here; aggregate or filter in SQL for the rest.` : undefined);
  // too big for the conversation: halve until it fits, and say so
  while (text.length > maxChars && n > 1) {
    n = Math.floor(n / 2);
    text = render(n, `The result was too large — only the first ${n} rows are here; select fewer columns or aggregate in SQL.`);
  }
  if (text.length <= maxChars) return text;
  return JSON.stringify({ columns, rowCount: 0, truncated: true, note: "One row alone is too large — select fewer or shorter columns.", rows: [] });
}

/** The read-only login's connection string, made from the app's own: the
 *  same host, port, database and options, the user swapped for ai_reader
 *  (kept with the pooler's ".<project>" suffix) and a small pool: a few people's
 *  questions read at once, and one waiting longer than a moment is told the
 *  reader is busy (lib/server/ai/reader.ts) instead of hanging. */
export const AI_READER_CONNECTIONS = 4;
export function readerUrl(base: string, password: string): string {
  const u = new URL(base);
  const user = decodeURIComponent(u.username);
  const dot = user.indexOf(".");
  u.username = dot >= 0 ? `ai_reader${user.slice(dot)}` : "ai_reader";
  u.password = password;
  u.searchParams.set("connection_limit", String(AI_READER_CONNECTIONS));
  return u.toString();
}

// ---- the chat as people read it ----

/** One step of the work on a question, as the chat draws its timeline: a
 *  look-up or a prepared change starting, then done or failed, with how long
 *  it took and, for a read, how many rows came back. */
export interface AiStep {
  id: string;
  kind: "read";
  text: string;
  state: "start" | "done" | "error";
  ms?: number;
  rows?: number;
}

export interface AiChatTurn {
  role: "user" | "assistant";
  text: string;
  /** What the assistant looked up on the way (each look-up's purpose). */
  lookups: string[];
  /** The model that wrote an answer — each question runs on the one picked for it. */
  model?: string;
  /** The approval cards the answer's proposals made. */
  actions?: AiActionCard[];
  /** A question's photo: the chat's file it is kept as. */
  photo?: number;
}

/** What the kept chat holds in place of a photo sent with a question (the bytes go to the model with that question only). */
const PHOTO_TAG = "[photo sent with this question: file #";
export const photoPlaceholder = (fileId: number | string) => `${PHOTO_TAG}${fileId}]`;
const photoOfPlaceholder = (text = "") => (text.startsWith(PHOTO_TAG) && text.endsWith("]") ? Number(text.slice(PHOTO_TAG.length, -1)) || undefined : undefined);

/** What a question says when a photo comes with no words, whatever channel it came through. */
export const AI_PHOTO_QUESTION = "سجّل الورقة دي.";

type Block = { type?: string; text?: string; id?: string; name?: string; input?: { purpose?: unknown }; content?: unknown; tool_use_id?: string };

/** The kept API messages as a chat: each question (the last text block of
 *  its message), then one answer gathering every assistant message and
 *  look-up up to the next question. The app's own context messages (role
 *  "system") are not part of what people read. `readTitles` names the read
 *  tools, whose calls show as look-ups. A message's `model`
 *  (withModelsByTime) is shown under its answer. */
export function displayTurns(rows: readonly { role: string; content: unknown; model?: string }[], readTitles: Readonly<Record<string, string>> = {}, cards: ReadonlyMap<string, AiActionCard> = new Map()): AiChatTurn[] {
  const out: AiChatTurn[] = [];
  for (const r of rows) {
    if (r.role === "system") continue;
    const blocks: Block[] = Array.isArray(r.content) ? (r.content as Block[]) : typeof r.content === "string" ? [{ type: "text", text: r.content }] : [];
    if (r.role === "user") {
      // tool results belong to the answer being worked out
      if (blocks.some((b) => b.type === "tool_result")) continue;
      const texts = blocks.filter((b) => b.type === "text");
      const photo = texts.map((b) => photoOfPlaceholder(b.text)).find(Boolean);
      out.push({ role: "user", text: texts[texts.length - 1]?.text ?? "", lookups: [], ...(photo ? { photo } : {}) });
      continue;
    }
    let cur = out[out.length - 1];
    if (!cur || cur.role !== "assistant") {
      cur = { role: "assistant", text: "", lookups: [] };
      out.push(cur);
    }
    if (r.model) cur.model = r.model;
    for (const b of blocks) {
      if (b.type === "text" && b.text) cur.text += (cur.text ? "\n\n" : "") + b.text;
      if (b.type !== "tool_use") continue;
      const card = b.id ? cards.get(b.id) : undefined;
      if (card) cur.actions = [...(cur.actions ?? []), card];
      const purpose = b.input?.purpose;
      if (typeof purpose === "string" && purpose.trim()) cur.lookups.push(purpose.trim());
      else if (b.name && readTitles[b.name]) cur.lookups.push(readTitles[b.name]);
    }
  }
  return out;
}

/** Each kept message with the model of the question it belongs to: the
 *  latest of the chat's usage rows (oldest first) started by the time it was
 *  kept. A person asks one question at a time, and its messages are kept
 *  before the next one may start — so a failed or repeated question cannot
 *  lend its model to another answer. */
export function withModelsByTime<T extends { createdAt: Date }>(rows: readonly T[], asked: readonly { at: Date; model: string }[]): (T & { model?: string })[] {
  let k = -1;
  return rows.map((r) => {
    while (k + 1 < asked.length && asked[k + 1].at.getTime() <= r.createdAt.getTime()) k++;
    return k >= 0 ? { ...r, model: asked[k].model } : r;
  });
}

/** Each line as the assistant is told it (ADR 0026: three lines). */
const LINE_WORDS: Record<ProductLine, string> = { TR: "TR transformers", LV: "LV panels (USS / PSS)", MB: "MB meter boxes (DMB / SMB)" };

/** The app's context for one question — the system message after it: who
 *  asks and when, and what they have open beside the chat. */
export function questionContext(o: {
  askedBy: string;
  now: Date;
  /** The line the screen shows. */
  line?: ProductLine;
}): string {
  const lines = [`Asked by ${o.askedBy} on ${formatFactoryMomentLong(o.now)}, factory time (${factoryZoneAt(o.now)}).`];
  if (o.line) lines.push(`The app's selected production line is ${LINE_WORDS[o.line]}. Use that line by default for this question unless the person explicitly asks for the other line or both. Filter SQL by the correct line; pass line explicitly to tools that accept it.`);
  lines.push("You read and answer. You change nothing yourself: the only change is an approval card a propose_ tool shows, made only when this person taps Approve.");
  return lines.join("\n");
}

/** Arabic letters in a text — what tells the language a person asks in. */
export function writesArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/** The longest question taken, in characters. */
export const AI_MAX_QUESTION = 4000;

/** The largest photo sent with a question, in bytes, whatever channel it came through: the Claude API's limit for one
 *  image is 5 MB as base64, which is 4/3 of the file (the chat's camera shrinks a phone photo well below it). */
export const AI_PHOTO_MAX_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);

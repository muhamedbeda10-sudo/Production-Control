// The AI assistant's rules that need no database: the models the owner can
// pick and what they cost, what one question cost, who may ask right now,
// and what the assistant's SQL may be and how its rows go back to it.

import { filesOfNote, isAttachmentNote } from "./aiFiles";
import { AI_SETTINGS_PLACE, aiKindsNotGiven, type AiArea } from "./aiActions";

export interface AiModelDef {
  id: string;
  label: string;
  note: string;
  /** US dollars per million tokens. */
  inUsd: number;
  outUsd: number;
  cacheReadUsd: number;
  /** A five-minute cache write — 1.25× the input price. */
  cacheWriteUsd: number;
  /** The API re-runs a declined request on another model (server-side fallback). */
  fallbacks: boolean;
}

export const AI_MODELS: AiModelDef[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "The most capable — the best answers and suggestions", inUsd: 4, outUsd: 20, cacheReadUsd: 0.2, cacheWriteUsd: 5, fallbacks: true },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "Half the price and quick — good for everyday questions", inUsd: 2, outUsd: 10, cacheReadUsd: 0.2, cacheWriteUsd: 2.5, fallbacks: true },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "The cheapest — simple look-ups", inUsd: 0.1, outUsd: 0.5, cacheReadUsd: 0.01, cacheWriteUsd: 0.125, fallbacks: false },
];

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

/** What the tokens cost on a model, in US dollars. */
export function costUsd(model: string, t: AiTokens): number {
  const m = aiModel(model);
  const usd = (t.inputTokens * m.inUsd + t.outputTokens * m.outUsd + t.cacheReadTokens * m.cacheReadUsd + t.cacheWriteTokens * m.cacheWriteUsd) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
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
  noKey: "The assistant has no Claude API key yet — the owner adds it on AI assistant settings.",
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

/** A conversation's name: the first line of its first question. */
export function conversationTitle(question: string): string {
  const line = question.trim().split(/\r?\n/)[0].replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line || "New chat";
}

// ---- the assistant's SQL ----

/** The tables the assistant may not read (revoked from ai_reader by the
 *  ai_assistant migration); of User it reads these columns alone. */
export const AI_PRIVATE_TABLES = [
  "Session", "LoginFailure", "UserPref", "ChatMessage", "ChatGroup", "ChatGroupMember", "ChatMessageHide", "ChatReaction",
  "AiSettings", "AiAccess", "AiConversation", "AiMessage", "AiUsage", "AiAction",
  "AiPlaybookEntry", "AiPlaybookRevision", "AiInboxItem", "PushSubscription", "PushKeys", "Automation", "AutomationRun", "AutomationIdea", "AiFile",
  "Task", "TaskAssignee", "TaskUpdate", "TaskTemplate", "TaskRepeat", "AppEvent", "AiFeedback", "AiMemory", "AiCheck", "AiReport", "AiReportForm", "AiReportFormVersion", "AiReportVersion", "AiJob", "DashboardLayout",
  "MaterialImport", "MaterialRevision", "AiStoreRevision", "AuditLog",
] as const;
export const AI_USER_COLUMNS = ["id", "name", "active"] as const;

/** The tables behind a screen the owner can hide from someone. A person who
 *  does not see the screen is not read its data by the assistant either.
 *  Only data that lives on ONE screen is listed: the orders, the daily log,
 *  the plans and the machines are every screen's, and stay readable. */
export const AI_TAB_TABLES: Record<string, readonly string[]> = {
  closeout: ["CloseoutEntry", "CloseoutNote"],
  consumables: [
    "ConsumableIssue", "ConsumableIssueRevision", "ConsumableItem", "ConsumableLimit",
    "ConsumableCatalogueChange", "ConsumableIssueRecipient", "PowderScrap", "PowderScrapRevision", "ConsumableHeadcount",
  ],
  physical: ["PhysicalStock"],
  material: ["MaterialUsage"],
  // the machine stops are recorded there, and the cockpit's stored trend is read off them and the shift log
  shifts: ["ShiftEntry", "DeptDayHours", "MachineDowntime", "KpiSnapshot"],
  // FloorLayout: the drawn floors are gone from the app; the table stays until it is dropped
  simulate: ["SimScenario", "FloorLayout"],
};

/** The tables behind a right of its own that is more than a write: someone
 *  without the key is not read them by the assistant either, whatever screens
 *  they see. None today. */
export const AI_PERM_TABLES: Readonly<Record<string, readonly string[]>> = {};

/** The tables closed to someone by the rights they do not hold. */
export function blockedTablesForPerms(has: (key: string) => boolean): string[] {
  return Object.entries(AI_PERM_TABLES).flatMap(([k, tables]) => (has(k) ? [] : tables));
}

/** The tables closed to someone by the screens hidden from them. */
export function blockedTablesFor(hidden: ReadonlySet<string>): string[] {
  return [...hidden].flatMap((t) => AI_TAB_TABLES[t] ?? []);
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

/** One read-only statement, wrapped so it can only ever be a query and never
 *  return more than the limit (+1, to tell a full result from a cut one).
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
  return { sql: `SELECT * FROM (\n${body}\n) AS ai_q LIMIT ${limit + 1}` };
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
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const all = rows.slice(0, limit).map((r) => columns.map((c) => jsonSafe(r[c])));
  const render = (n: number, note?: string) =>
    JSON.stringify({ columns, rowCount: n, ...(n < rows.length ? { truncated: true } : {}), ...(note ? { note } : {}), rows: all.slice(0, n) });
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
 *  (kept with the pooler's ".<project>" suffix) and one connection. */
export function readerUrl(base: string, password: string): string {
  const u = new URL(base);
  const user = decodeURIComponent(u.username);
  const dot = user.indexOf(".");
  u.username = dot >= 0 ? `ai_reader${user.slice(dot)}` : "ai_reader";
  u.password = password;
  u.searchParams.set("connection_limit", "1");
  return u.toString();
}

// ---- the chat as people read it ----

/** One step of the work on a question, as the chat draws its timeline: a
 *  look-up or a prepared change starting, then done or failed, with how long
 *  it took and, for a read, how many rows came back. */
export interface AiStep {
  id: string;
  kind: "read" | "write";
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
  /** The tool calls that prepared changes — the cards shown under the answer. */
  actionIds?: string[];
  /** The files sent with a question. */
  files?: { id: number; name: string; kind: string }[];
  /** The model that wrote an answer — each question runs on the one picked for it. */
  model?: string;
}

type Block = { type?: string; text?: string; id?: string; name?: string; input?: { purpose?: unknown }; content?: unknown; tool_use_id?: string };

/** The kept API messages as a chat: each question (the last text block of
 *  its message, with the files its note names), then one answer gathering
 *  every assistant message, look-up and prepared change up to the next
 *  question. The app's own context messages (role "system") are not part of
 *  what people read. `readTitles` names the read tools, whose calls show as
 *  look-ups; any other tool call prepared a change. A message's `model`
 *  (withModelsByTime) is shown under its answer. */
export function displayTurns(rows: readonly { role: string; content: unknown; model?: string }[], readTitles: Readonly<Record<string, string>> = {}): AiChatTurn[] {
  const out: AiChatTurn[] = [];
  for (const r of rows) {
    if (r.role === "system") continue;
    const blocks: Block[] = Array.isArray(r.content) ? (r.content as Block[]) : typeof r.content === "string" ? [{ type: "text", text: r.content }] : [];
    if (r.role === "user") {
      // tool results belong to the answer being worked out
      if (blocks.some((b) => b.type === "tool_result")) continue;
      const texts = blocks.filter((b) => b.type === "text");
      const note = texts.find((b) => typeof b.text === "string" && isAttachmentNote(b.text));
      const own = texts.filter((b) => b !== note);
      const files = note ? filesOfNote(note.text!) : [];
      out.push({ role: "user", text: own[own.length - 1]?.text ?? "", lookups: [], ...(files.length ? { files } : {}) });
      continue;
    }
    let cur = out[out.length - 1];
    if (!cur || cur.role !== "assistant") {
      cur = { role: "assistant", text: "", lookups: [] };
      out.push(cur);
    }
    if (r.model) cur.model = r.model;
    for (const b of blocks) {
      if (b.type === "text" && b.text) cur.text += (cur.text ? "\n\n" : "") + withoutSourceLinks(b.text);
      if (b.type !== "tool_use") continue;
      const purpose = b.input?.purpose;
      if (typeof purpose === "string" && purpose.trim()) cur.lookups.push(purpose.trim());
      else if (b.name && readTitles[b.name]) cur.lookups.push(readTitles[b.name]);
      else if (b.name && !(b.name in readTitles) && b.id) (cur.actionIds ??= []).push(b.id);
    }
  }
  return out;
}

/** The anchor answers and reads cited before 28 Oct 2026 ("#ai-source-…") —
 *  the source cards it opened are gone. */
export const LEGACY_SOURCE_ANCHOR = "#ai-source-";

const SOURCE_LINK = /\s*(?:\(\[[^\]]*\]\(#ai-source-[^)]*\)\)|\[[^\]]*\]\(#ai-source-[^)]*\))/g;

/** Such an answer's source links ("([Source](#ai-source-…))", "[المصدر](…)")
 *  taken out — done once, as a kept chat is read back (displayTurns). */
export function withoutSourceLinks(markdown: string): string {
  return markdown.includes(LEGACY_SOURCE_ANCHOR) ? markdown.replace(SOURCE_LINK, "") : markdown;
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

const FACTORY_CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** A moment as the assistant is told it — on the factory's clock. */
export const factoryClockText = (d: Date) => FACTORY_CLOCK.format(d);

/** The areas as the assistant is told it may work on them. */
export const AI_AREA_LABEL: Record<AiArea, string> = {
  tracker: "the Plan Tracker and the Daily log",
  machines: "the machines and their distribution",
  simulator: "the simulator",
  material: "the material set on the orders (the 🧱: each material's actual per unit, on the MOs named — and removing an old typed entry)",
  data: "other data (the Close-out log, Material, Physical material, Consumables with its catalogue, limits and powder scrap, the shift roster, the calendar, workers, machines)",
  setup: "the plant's set-up (the standard times, capacity and calibration, the shift hours and the master switches)",
  imports: "imports of files attached in this chat (plans, the Daily log, Material, Physical material)",
  automations: "automations — scheduled reports, watched conditions and instant alerts on what happens in the app",
  dashboards: "the dashboards' layout for everyone (edit_dashboard: hide, show and move their tiles and charts, add charts of your own from a query, hide filters and set their defaults)",
  tasks: "tasks — giving them, and reporting on and reviewing the person's own",
  playbook: "the plant's playbook",
  stores: "the assistant's own tables (stores) — making them, their columns and rules, and adding, changing and removing their rows",
  users: "users and permissions (the owner's)",
};

/** The app's context for one question — the system message after it: who
 *  asks and when, what the assistant may change for them, what they have open
 *  beside the chat, and what became of the changes it prepared before. */
export function questionContext(o: {
  askedBy: string;
  now: Date;
  areas: readonly AiArea[];
  canDelete: boolean;
  paused: boolean;
  notes: readonly string[];
  /** The chat keeps a working what-if scenario (keep_scenario). */
  workingScenario?: boolean;
  /** The line the screen shows, or "both" on a screen that shows both lines (showsBothLines). */
  line?: "TR" | "LV" | "both";
  /** What the assistant keeps about this person (lib/domain/aiLearn memoryNote). */
  memory?: string;
}): string {
  const lines = [`Asked by ${o.askedBy} on ${FACTORY_CLOCK.format(o.now)}, Cairo time.`];
  if (o.line === "both") lines.push("The person is on a page that shows both production lines (the plant dashboards: the plant's figures, then a section per line). Read both lines by default for this question (line all where a tool takes it) unless the person asks about one; say which line each figure is.");
  else if (o.line) lines.push(`The app's selected production line is ${o.line === "LV" ? "LV panels (including meter boxes)" : "TR transformers"}. Use that line by default for this question unless the person explicitly asks for the other line or both. Filter SQL by the correct line; pass line explicitly to tools that accept it.`);
  if (o.paused) lines.push("The owner has paused every change by the assistant: you can only read and advise right now.");
  else if (o.areas.length === 0) lines.push("You may not change anything for this person — you only read and advise.");
  else {
    lines.push(`You may make changes for this person on: ${o.areas.map((a) => AI_AREA_LABEL[a]).join("; ")}.${o.canDelete ? " Deletions too — each one is only prepared, and waits for their approval." : " No deletions."}`);
    lines.push("A change runs at once, as the person's own click would (its card has the undo); only a deletion waits for their approval.");
  }
  const notGiven = aiKindsNotGiven(o.areas);
  if (!o.paused && notGiven.length > 0) {
    lines.push(`Kinds of change the owner has not given you for this person (ticked on ${AI_SETTINGS_PLACE}): ${notGiven.map((n) => `"${n}"`).join("; ")}. Asked for a change of one of these, say the owner has not given you that kind of change, name it, and that the owner can tick it there — never that the person lacks the permission: their own permissions are another matter.`);
  }
  if (o.workingScenario) {
    lines.push("This chat keeps a working what-if scenario (kept with keep_scenario earlier): simulate_scenario, keep_scenario, compare_scenarios and plan_for_deadlines start from it unless told otherwise (from: plant starts afresh). Read it with simulate_scenario before you describe it.");
  }
  if (o.notes.length > 0) lines.push("Since your last answer:", ...o.notes.map((n) => `- ${n}`));
  if (o.memory) lines.push(o.memory);
  return lines.join("\n");
}

/** The context of an automation's run — the system message after its
 *  instruction: whose it is, that nobody is reading live, who receives the
 *  answer, and what may be changed. */
export function automationContext(o: {
  name: string;
  owner: string;
  now: Date;
  action: "report" | "act";
  recipients: readonly string[];
  areas: readonly AiArea[];
  canDelete: boolean;
}): string {
  const lines = [
    `This is ${o.owner}'s automation "${o.name}", running by itself on ${FACTORY_CLOCK.format(o.now)}, Cairo time. Nobody is reading live and nobody can answer a question: do not ask one.`,
  ];
  if (o.action === "report") {
    lines.push(`Your final answer is sent as it is to ${o.recipients.join(", ")} — write the complete report: a short headline first, then the figures (tables, charts where they help). Read only; you change nothing.`);
  } else {
    lines.push(`Make the changes the instruction calls for with your write tools — on: ${o.areas.map((a) => AI_AREA_LABEL[a]).join("; ")}.${o.canDelete ? "" : " No deletions."}`);
    lines.push(`A change runs at once, as ${o.owner}'s own click would; only a deletion waits in ${o.owner}'s inbox for their approval.`);
    lines.push(`Your final answer goes to ${o.owner} with them: say in a few lines what you changed or prepared and why — or that nothing needed changing.`);
  }
  return lines.join("\n");
}

/** The morning review's instruction and context (lib/server/automations/
 *  review.ts): what to look at for this person, what to prepare, and that
 *  every change waits for them. */
export function reviewQuestion(name: string, language: "Arabic" | "English"): string {
  return [
    `Morning review for ${name}. Start from get_kpis — the dashboard's decisions, the weekly plan's lines behind, each work centre's efficiency, the load ahead, welding's coverage and what stopped the floor — then look at the plant as it stands now, from ${name}'s side — what they work on and may change: orders late or about to be late, work blocked or on hold, machines overloaded or idle, figures that look wrong or missing.`,
    "1. Lead with the two or three things that matter most today, each in a line with its figures.",
    `2. For each concrete fix you can make with your tools, prepare it — it waits for ${name}'s approval. At most five, the most important first; nothing speculative.`,
    "3. End with what they should look at themselves, outside your tools, if anything.",
    "If nothing needs attention, say so in one line and prepare nothing.",
    writeIn(language),
  ].join("\n");
}

/** The language an unattended answer is written in. */
function writeIn(language: "Arabic" | "English"): string {
  return `Write it in ${language === "Arabic" ? "Egyptian Arabic" : "English"}; keep MO numbers, BOMs and codes as they are.`;
}

/** The rules of a run nobody watches (lib/server/automations/unattended.ts):
 *  `what` it is, for `name`, and what they may change. */
function unattendedContext(o: { what: string; name: string; now: Date; areas: readonly AiArea[]; canDelete: boolean }): string {
  const lines = [`This is ${o.what}, running by itself on ${FACTORY_CLOCK.format(o.now)}, Cairo time. Nobody is reading live and nobody can answer a question: do not ask one. Your final answer goes to ${o.name}'s inbox with the changes you prepare.`];
  if (o.areas.length === 0) lines.push(`You may not change anything for ${o.name}: advise only.`);
  else lines.push(`You may prepare changes for ${o.name} on: ${o.areas.map((a) => AI_AREA_LABEL[a]).join("; ")}.${o.canDelete ? "" : " No deletions."} Every one waits for their approval — none runs by itself.`);
  return lines.join("\n");
}

export function reviewContext(o: { name: string; now: Date; areas: readonly AiArea[]; canDelete: boolean }): string {
  return unattendedContext({ ...o, what: `${o.name}'s morning review, which the owner set up for them` });
}

// ------------------------------------------------- the daily planning loop

export const LOOP_KINDS = ["plan", "check", "guard"] as const;
export type LoopKind = (typeof LOOP_KINDS)[number];

export const LOOP_TITLE: Record<LoopKind, (dateISO: string) => string> = {
  plan: (d) => `Today's plan — ${d}`,
  check: (d) => `Midday check — ${d}`,
  guard: (d) => `Tonight's data guard — ${d}`,
};

/** What each run of the loop asks the assistant (lib/server/automations/
 *  dailyLoop.ts) — the owner's, in the plant's language. */
export function loopQuestion(kind: LoopKind, o: { language: "Arabic" | "English"; morningPlan?: string | null; guardReport?: string }): string {
  const lang = writeIn(o.language);
  switch (kind) {
    case "plan":
      return [
        "Today's plan for the floor. Read the shift roster of the day (get_shift_day — who is in), the weekly plan's capacity check (get_plan_capacity), each department's worklist (get_cut_worklist; get_dept_worklist for Welding, ShotBlast and Painting; get_lv_worklist for the panels' Punching, Bending and Painting) and the dispatch list of each transformer department (get_dispatch_list, by critical ratio).",
        "1. Per department, in the plant's order (Fabrication, Welding, Shot Blast, Painting; then the panels' stages): what to run today and in what order (the lines, their due days, the pieces), the output a normal day should reach, and the one thing that could stop it (a shortage upstream, a stop, people missing).",
        "2. Where today's order differs from the approved run order or the queue's own order, prepare it: apply_run_order for the transformers' sequence, set_order_priority where an order must jump the queue — each waits for approval.",
        "3. End with the three risks of the day, each with the figure behind it.",
        "Keep it tight: a table per department, no preamble. " + lang,
      ].join("\n");
    case "check":
      return [
        "Midday check against this morning's plan. Read what was recorded so far today (query the Daily log for today, both lines), the shift roster of the day (get_shift_day), the machine stops (get_data_guard lists those left open from earlier days; get_delay_pareto for today's) and each department's worklist as it stands now.",
        o.morningPlan ? `This morning's plan, as it went out:\n\n${o.morningPlan}` : "No plan went out this morning: judge against a normal day's output and the dispatch lists.",
        "1. Per department: planned so far against recorded, in pieces, and whether the day's target is still reachable at this pace.",
        "2. Where a department is behind: the likely cause from the data (people absent, a stop, nothing fed from upstream, a wrong priority) and the one correction that helps most — prepare it where a tool exists (set_order_priority, move_line_in_queue, assign_lines_to_machines, record_shift_day for overtime the owner may want, push_to_worklist); otherwise say what to do by hand.",
        "3. End with what is on track and needs nothing.",
        "Keep it tight: one table, then the corrections. " + lang,
      ].join("\n");
    case "guard":
      return [
        "The nightly data guard found this in today's records:",
        o.guardReport ?? "",
        "For each finding: say in a line what is probably wrong and the fix. Where a tool fixes it, prepare the fix — a double entry deleted (delete_log_entries), an entry corrected (update_log_entry) — each waits for approval; never guess a figure: a correction needs the right number from the data, else it is a task. Where a person must act — a shift day not saved, a stop to close, a return to re-deliver, a close-out row waiting for its ERP MO or for its MO to be closed on the ERP (the log is kept by hand — never type an MO or tick a row yourself here), a figure only they know — give them a task with create_task (the person who recorded it where the finding names one, else the department's usual recorder from the Daily log; the owner when nobody fits), due tomorrow, short and concrete. One task per person at most: list their items in it.",
        "End with one line per kind of finding: how many, fixed or given to whom. " + lang,
      ].join("\n");
  }
}

export function loopContext(kind: LoopKind, o: { owner: string; now: Date; areas: readonly AiArea[]; canDelete: boolean }): string {
  const what = kind === "plan" ? "the day's plan" : kind === "check" ? "the midday check" : "the nightly data guard";
  return unattendedContext({ what: `${what} of the daily planning loop for ${o.owner}, the plant's owner`, name: o.owner, now: o.now, areas: o.areas, canDelete: o.canDelete });
}

/** Arabic letters in a text — what tells the language a person asks in. */
export function writesArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/** The longest question taken, in characters. */
export const AI_MAX_QUESTION = 4000;

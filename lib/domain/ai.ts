// The rules of the assistant's SQL that need no database (the API's query tool, ADR 0076): what it may be, which
// tables a person's screens close to it, and how its rows go back.

// ---- the assistant's SQL ----

/** The tables the assistant may not read (revoked from ai_reader by the
 *  ai_assistant migration); of User it reads these columns alone. */
export const AI_PRIVATE_TABLES = [
  "Session", "LoginFailure", "UserPref",
  "AppState", "AiAction",
  "AiFile",
  "AuditLog",
  "MtrSyncRun", "ApiToken",
  // the talks with the assistant beside the pages, and what they cost (ADR 0142)
  "AssistantSetup", "AssistantTalk", "AssistantKept", "AssistantAsk", "AssistantSpend",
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

/** The facts (#974, ADR 0119): the engine's figures stored per recorded day. */
export const FACT_TABLES = ["FactDay", "FactStage", "FactPart", "FactPaper", "FactShift", "FactShiftStage", "FactDept", "FactMachine", "FactRecord", "FactAttendance"] as const;

/** The tables behind a screen the owner can hide from someone. A person who
 *  does not see the screen is not read its data by the assistant either.
 *  Only data that lives on ONE screen is listed: the orders, the daily log,
 *  the plans and the machines are every screen's, and stay readable. */
export const AI_TAB_TABLES: Record<string, readonly string[]> = {
  closeout: ["CloseoutEntry", "CloseoutNote", "ClosingCutover", "ClosingCutoverRun"],
  // the machine stops are recorded there; the attendance (TrackRow, tab att) since 09-12
  shifts: ["MachineDowntime", "TrackRow", "FactAttendance", "FactShift"],
  // TrackRow holds every recorded input in one table (the Log, the attendance, the TX plans, the MTR): it is closed
  // to SQL whole as soon as one screen whose data is in it is hidden — get_production_report and get_orders read
  // what the person's screens show instead
  // the facts (#974) are the engine's figures of those rows, stored per day: closed with them
  log: ["TrackRow", "TrackRecording", ...FACT_TABLES],
  tracker: ["TrackRow", ...FACT_TABLES],
  "tracker.lv": ["TrackRow", ...FACT_TABLES],
  "report.production": ["TrackRow", ...FACT_TABLES],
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

/** Arabic letters in a text — what tells the language a person asks in. */
export function writesArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

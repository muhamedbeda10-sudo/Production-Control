import { describe, it, expect } from "vitest";
import { filePlaceholder } from "./chatFiles";
import { PERM_KEYS } from "./permissions";
import { AI_PERM_TABLES, blockedTablesForPerms, chatKeepDaysOf, aiDecision, aiEffort, aiRow, aiVisible, AI_ESTIMATE_OUT_PER_SEC, blockedTableIn, callUsage, unfinishedTokens, blockedTablesFor, conversationTitle, costUsd, displayTurns, photoPlaceholder, withModelsByTime, formatRows, jsonSafe, monthStart, prepareSql, questionContext, readerUrl, usdText, type AiGate } from "./ai";

const gate = (o: Partial<AiGate>): AiGate => ({
  isOwner: false, hasKey: true, enabled: true, access: { enabled: true, monthlyUsd: 0 }, userSpent: 0, plantSpent: 0, plantCap: 0, ...o,
});

describe("chatKeepDaysOf", () => {
  it("keeps every chat when empty or 0, takes whole days up to ten years, refuses the rest", () => {
    expect(["", "  ", null, "0"].map(chatKeepDaysOf)).toEqual([0, 0, 0, 0]);
    expect(["30", " 365 ", "3650"].map(chatKeepDaysOf)).toEqual([30, 365, 3650]);
    expect(["-1", "1.5", "3651", "abc"].map(chatKeepDaysOf)).toEqual([null, null, null, null]);
  });
});

describe("aiEffort", () => {
  it("takes the five levels and falls back to medium", () => {
    expect(["low", "max", "xhigh"].map(aiEffort)).toEqual(["low", "max", "xhigh"]);
    expect([aiEffort("turbo"), aiEffort(null), aiEffort("")]).toEqual(["medium", "medium", "medium"]);
  });
});

describe("costUsd / usdText", () => {
  it("prices every kind of token on the model's rates", () => {
    // Opus 5.5: $4 in, $20 out, $0.20 cache read, $5 cache write per million
    expect(costUsd("claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 2_000_000, cacheWriteTokens: 200_000 })).toBeCloseTo(4 + 2 + 0.4 + 1, 6);
    // Haiku 5.5: $0.10 / $0.50 up to a 100K-token prompt, $0.50 / $2.50 past it (the prompt counts cached tokens too)
    expect(costUsd("claude-haiku-5-5", { inputTokens: 100_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeCloseTo(0.01 + 0.5, 6);
    expect(costUsd("claude-haiku-5-5", { inputTokens: 1_000, outputTokens: 1_000_000, cacheReadTokens: 100_000, cacheWriteTokens: 0 })).toBeCloseTo(0.0005 + 2.5 + 0.005, 6);
    // Sonnet 5.5 reads its cache at $0.10
    expect(costUsd("claude-sonnet-5-5", { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 0 })).toBeCloseTo(0.1, 6);
    // a model an answer came back from after a fallback is priced at its own rates; a dated id is its model's
    expect(costUsd("claude-opus-4-8", { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(5);
    expect(costUsd("claude-opus-5-5-20261101", { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(4);
    // an unknown model is priced at the dearest rates known, never as free and never under
    expect(costUsd("nope", { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(10);
  });
  it("prices a call at the model that served it, each attempt of a fallback at its own model", () => {
    const u = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    expect(callUsage(u, "claude-opus-4-8", "claude-opus-5-5").costUsd).toBe(5);
    expect(callUsage(u, null, "claude-opus-5-5").costUsd).toBe(4);
    const fallback = { ...u, iterations: [
      { type: "message", model: "claude-opus-5-5", input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ] };
    expect(callUsage(fallback, "claude-opus-4-8", "claude-opus-5-5")).toEqual({
      tokens: { inputTokens: 2_000_000, outputTokens: 100_000, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 4 + 2 + 5,
    });
  });
  it("counts a call that did not finish: the input it reported and its output by what it wrote or the time it ran", () => {
    const started = { input_tokens: 50_000, output_tokens: 1, cache_read_input_tokens: 10_000, cache_creation_input_tokens: 0 };
    // a minute of thinking streams no text: counted by the time it ran
    expect(unfinishedTokens({ usage: started, outChars: 0, streamMs: 60_000, maxTokens: 64_000, requestChars: 0 }))
      .toEqual({ inputTokens: 50_000, outputTokens: 60 * AI_ESTIMATE_OUT_PER_SEC, cacheReadTokens: 10_000, cacheWriteTokens: 0 });
    // the text written, when it is more; never past max_tokens
    expect(unfinishedTokens({ usage: started, outChars: 30_000, streamMs: 1_000, maxTokens: 64_000, requestChars: 0 }).outputTokens).toBe(10_000);
    expect(unfinishedTokens({ usage: started, outChars: 0, streamMs: 3_600_000, maxTokens: 16_000, requestChars: 0 }).outputTokens).toBe(16_000);
    // stopped before anything came back: the request's size; refused (no request counted): nothing
    expect(unfinishedTokens({ usage: null, outChars: 0, streamMs: 0, maxTokens: 16_000, requestChars: 4_000 })).toEqual({ inputTokens: 1_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
    expect(unfinishedTokens({ usage: null, outChars: 0, streamMs: 0, maxTokens: 16_000, requestChars: 0 })).toEqual({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  });
  it("keeps the cents that matter", () => {
    expect([usdText(0), usdText(0.0042), usdText(0.42), usdText(12.5)]).toEqual(["$0", "$0.0042", "$0.420", "$12.50"]);
  });
  it("counts the month from the 1st, UTC", () => {
    expect(monthStart(new Date("2026-10-10T22:00:00Z")).toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });
});

describe("aiDecision / aiVisible", () => {
  it("needs a key, the switch and the person's tick", () => {
    expect(aiDecision(gate({ hasKey: false }))).toEqual({ ok: false, reason: "noKey" });
    expect(aiDecision(gate({ enabled: false }))).toEqual({ ok: false, reason: "off" });
    expect(aiDecision(gate({ access: null }))).toEqual({ ok: false, reason: "noAccess" });
    expect(aiDecision(gate({ access: { enabled: false, monthlyUsd: 5 } }))).toEqual({ ok: false, reason: "noAccess" });
    expect(aiDecision(gate({}))).toEqual({ ok: true });
  });
  it("stops a person at their own allowance and everyone at the plant's cap", () => {
    expect(aiDecision(gate({ access: { enabled: true, monthlyUsd: 5 }, userSpent: 5 }))).toEqual({ ok: false, reason: "userCap" });
    expect(aiDecision(gate({ access: { enabled: true, monthlyUsd: 5 }, userSpent: 4.99 }))).toEqual({ ok: true });
    expect(aiDecision(gate({ plantCap: 20, plantSpent: 20 }))).toEqual({ ok: false, reason: "plantCap" });
  });
  it("holds the caps of the day, the person's before the plant's", () => {
    expect(aiDecision(gate({ access: { enabled: true, monthlyUsd: 0, dailyUsd: 2 }, userSpentToday: 2 }))).toEqual({ ok: false, reason: "userDayCap" });
    expect(aiDecision(gate({ access: { enabled: true, monthlyUsd: 0, dailyUsd: 2 }, userSpentToday: 1.99 }))).toEqual({ ok: true });
    expect(aiDecision(gate({ plantDayCap: 5, plantSpentToday: 5 }))).toEqual({ ok: false, reason: "plantDayCap" });
    expect(aiDecision(gate({ isOwner: true, plantDayCap: 5, plantSpentToday: 6 }))).toEqual({ ok: false, reason: "plantDayCap" });
    // the owner holds no allowance of their own, by the day either
    expect(aiDecision(gate({ isOwner: true, access: { enabled: false, monthlyUsd: 0, dailyUsd: 1 }, userSpentToday: 3 }))).toEqual({ ok: true });
  });
  it("the owner needs no tick or switch, but the plant's cap holds for them too", () => {
    expect(aiDecision(gate({ isOwner: true, enabled: false, access: null }))).toEqual({ ok: true });
    expect(aiDecision(gate({ isOwner: true, plantCap: 10, plantSpent: 12 }))).toEqual({ ok: false, reason: "plantCap" });
  });
  it("shows the button to the owner always, to others only when open to them", () => {
    expect(aiVisible({ isOwner: true, hasKey: false, enabled: false, access: null })).toBe(true);
    expect(aiVisible({ isOwner: false, hasKey: false, enabled: true, access: { enabled: true, monthlyUsd: 0 } })).toBe(false);
    expect(aiVisible({ isOwner: false, hasKey: true, enabled: false, access: { enabled: true, monthlyUsd: 0 } })).toBe(false);
    expect(aiVisible({ isOwner: false, hasKey: true, enabled: true, access: { enabled: true, monthlyUsd: 0 } })).toBe(true);
  });
});

describe("prepareSql", () => {
  it("wraps one query so it stays a query, stops at the limit and each row is cut by the database", () => {
    const r = prepareSql(`SELECT "mo" FROM "MasterOrder";`, 200);
    expect(r).toEqual({ sql: `SELECT left(row_to_json(ai_q)::text, 4001) AS ai_row FROM (\nSELECT "mo" FROM "MasterOrder"\n) AS ai_q LIMIT 201` });
    // a row back as the app wrote rows before: a timestamp without a zone is UTC, written as ISO
    expect(aiRow(`{"mo":"MO1","at":"2026-10-01T08:30:00.5","day":"2026-10-01","n":3}`)).toEqual({ mo: "MO1", at: "2026-10-01T08:30:00.500Z", day: "2026-10-01", n: 3 });
    expect(aiRow(`{"at":"2026-10-01T10:30:00+02:00"}`)).toEqual({ at: "2026-10-01T08:30:00.000Z" });
    expect(aiRow(`{"note":"${"x".repeat(5_000)}`)).toEqual({ _row_cut: `{"note":"${"x".repeat(3_991)}…` });
    expect("sql" in prepareSql("  -- late ones\n with x as (select 1) select * from x")).toBe(true);
    expect("sql" in prepareSql("/* c */ SELECT 1")).toBe(true);
  });
  it("refuses anything that is not a single SELECT", () => {
    for (const bad of ["", "   ", "DELETE FROM \"User\"", "update x set y = 1", "SELECT 1; DROP TABLE x", "-- only a comment", "SET ROLE postgres", "RESET ROLE"]) {
      expect("error" in prepareSql(bad)).toBe(true);
    }
  });
  it("refuses a SELECT that changes the session or holds the connection", () => {
    for (const bad of [
      "SELECT set_config('statement_timeout', '0', false)",
      "SELECT SET_CONFIG ( 'statement_timeout', '0', true ), count(*) FROM \"MasterOrder\"",
      "SELECT pg_sleep(30)",
      "SELECT pg_sleep_for('5 minutes')",
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity",
      "SELECT pg_advisory_lock(1)",
      "SELECT pg_read_file('/etc/passwd')",
      "SELECT lo_import('/etc/passwd')",
      "WITH x AS (SELECT dblink_connect('host=evil')) SELECT 1",
    ]) {
      const r = prepareSql(bad);
      expect("error" in r, bad).toBe(true);
    }
    // quoted, schema-qualified or commented spellings of the same call are the same call
    for (const bad of [`SELECT pg_sleep /* x */ (30)`, `SELECT "pg_sleep"(30)`, `SELECT pg_catalog."set_config"('statement_timeout','0',true)`]) {
      expect("error" in prepareSql(bad), bad).toBe(true);
    }
    // a Unicode-escaped name spells the same function where the name list cannot see it
    for (const bad of [
      `SELECT U&"pg_advisory_\\006Cock"(52613, 1)`,
      `SELECT u&"pg_\\0073leep"(30)`,
      `SELECT U&"set_!0063onfig" UESCAPE '!'('statement_timeout','0',true)`,
    ]) {
      expect(prepareSql(bad), bad).toEqual({ error: "Unicode-escaped names are not allowed — write the name plainly." });
    }
    // an unrelated column name is still fine
    expect("sql" in prepareSql(`SELECT "statement_note", sleep_minutes FROM "Settings"`)).toBe(true);
  });
});

describe("formatRows / jsonSafe", () => {
  it("sends columns once and each row as a list", () => {
    const t = JSON.parse(formatRows([{ mo: "MO1", qty: BigInt(3), at: new Date("2026-10-01T00:00:00Z") }]));
    expect(t).toEqual({ columns: ["mo", "qty", "at"], rowCount: 1, rows: [["MO1", 3, "2026-10-01T00:00:00.000Z"]] });
  });
  it("says when it was cut at the row limit or for size", () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ i, text: "x".repeat(50) }));
    const cut = JSON.parse(formatRows(rows, 3));
    expect([cut.rowCount, cut.truncated, cut.rows.length]).toEqual([3, true, 3]);
    expect(cut.note).toMatch(/More than 3 rows/);
    const small = JSON.parse(formatRows(rows, 200, 200));
    expect(small.truncated).toBe(true);
    expect(small.rows.length).toBeLessThan(5);
    expect(JSON.stringify(small).length).toBeLessThanOrEqual(200);
  });
  it("turns decimals and huge bigints into something JSON carries", () => {
    expect(jsonSafe({ toNumber: () => 1.5 })).toBe(1.5);
    expect(jsonSafe(BigInt(2) ** BigInt(70))).toBe((BigInt(2) ** BigInt(70)).toString());
    expect(jsonSafe(Number.NaN)).toBe("NaN");
  });
});

describe("readerUrl", () => {
  it("logs in as ai_reader on the same pooler, project suffix kept", () => {
    const u = new URL(readerUrl("postgresql://postgres.abc123:secret@aws-0-eu.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5", "pw0123"));
    expect([u.username, u.password, u.host, u.pathname]).toEqual(["ai_reader.abc123", "pw0123", "aws-0-eu.pooler.supabase.com:6543", "/postgres"]);
    expect(u.searchParams.get("pgbouncer")).toBe("true");
    expect(u.searchParams.get("connection_limit")).toBe("4");
  });
  it("a direct connection's plain user becomes ai_reader", () => {
    expect(new URL(readerUrl("postgresql://postgres:x@localhost:5432/atc", "p")).username).toBe("ai_reader");
  });
});

describe("conversationTitle / displayTurns", () => {
  it("names a chat after the first line of its question", () => {
    expect(conversationTitle("  إيه الأوردرات المتأخرة؟\nوكمان…")).toBe("إيه الأوردرات المتأخرة؟");
    expect(conversationTitle("x".repeat(80))).toHaveLength(58);
  });
  it("shows the photo a question went with by its file #, the question as asked", () => {
    const turns = displayTurns([{ role: "user", content: [{ type: "text", text: photoPlaceholder(12) }, { type: "text", text: "(ctx)" }, { type: "text", text: "سجل الورقة" }] }]);
    expect(turns).toEqual([{ role: "user", text: "سجل الورقة", lookups: [], photo: 12 }]);
  });
  it("shows the file a question went with by its file # and name (ADR 0075)", () => {
    const turns = displayTurns([{ role: "user", content: [{ type: "text", text: filePlaceholder(7, "C:\\x\\001-12011 Design.pdf") }, { type: "text", text: "سجل البارتس" }] }]);
    expect(turns).toEqual([{ role: "user", text: "سجل البارتس", lookups: [], file: { id: 7, name: "001-12011 Design.pdf" } }]);
  });
  it("reads the kept API messages back as questions and answers", () => {
    const turns = displayTurns([
      { role: "user", content: [{ type: "text", text: "(Asked by M on …)" }, { type: "text", text: "Late orders?" }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "query_database", input: { purpose: "Late orders", sql: "select 1" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
      { role: "assistant", content: [{ type: "text", text: "There are **3**." }] },
      { role: "user", content: [{ type: "text", text: "(ctx)" }, { type: "text", text: "Which?" }] },
    ]);
    expect(turns).toEqual([
      { role: "user", text: "Late orders?", lookups: [] },
      { role: "assistant", text: "There are **3**.", lookups: ["Late orders"] },
      { role: "user", text: "Which?", lookups: [] },
    ]);
  });
});

describe("a kept chat's approval cards", () => {
  it("sit under the answer whose call proposed them", () => {
    const card = { id: 9, tool: "propose_accept_plan", toolUseId: "t2", title: "Accept W49", summary: "", changes: [], risk: "high" as const, status: "executed" as const, expiresAtISO: null, result: "Accepted.", error: null };
    const turns = displayTurns([
      { role: "user", content: [{ type: "text", text: "Accept it" }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "propose_accept_plan", input: { path: "p" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "card" }] },
      { role: "assistant", content: [{ type: "text", text: "Tap Approve." }] },
    ], { propose_accept_plan: "Accept a plan" }, new Map([["t2", card]]));
    expect(turns[1]).toMatchObject({ text: "Tap Approve.", lookups: ["Accept a plan"], actions: [card] });
  });
});

describe("a kept chat", () => {
  it("skips the app's context messages, and names its look-ups", () => {
    const turns = displayTurns(
      [
        { role: "user", content: [{ type: "text", text: "Which MOs are open?" }] },
        { role: "system", content: "Asked by Sara on …" },
        {
          role: "assistant",
          content: [
            { type: "tool_use", id: "t1", name: "get_orders", input: { mos: ["7"] } },
            { type: "tool_use", id: "t2", name: "query_database", input: { purpose: "Open orders", sql: "SELECT 1" } },
          ],
        },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
        { role: "assistant", content: [{ type: "text", text: "Ready." }] },
      ],
      { get_orders: "Reading the orders", query_database: "Looking it up" },
    );
    expect(turns).toEqual([
      { role: "user", text: "Which MOs are open?", lookups: [] },
      { role: "assistant", text: "Ready.", lookups: ["Reading the orders", "Open orders"] },
    ]);
  });
});

describe("questionContext", () => {
  const now = new Date("2026-10-12T05:30:00Z");
  it("says who asks and when, and that the assistant changes nothing itself — only a card the person approves", () => {
    const t = questionContext({ askedBy: "Sara", now });
    expect(t).toContain("Asked by Sara on Monday, 12 October 2026");
    expect(t).toContain("08:30");
    expect(t).toContain("You change nothing yourself");
    expect(t).toContain("taps Approve");
    expect(t).not.toContain("You may make changes");
  });
  it("names the factory's zone of the moment (ADR 0045)", () => {
    expect(questionContext({ askedBy: "Sara", now })).toContain("factory time (Africa/Cairo)");
    const t = questionContext({ askedBy: "Sara", now: new Date("2027-01-10T16:00:00Z") });
    expect(t).toContain("10 January 2027 at 19:00");
    expect(t).toContain("factory time (Asia/Riyadh)");
  });
  it("says the screen's line", () => {
    const base = { askedBy: "Sara", now: new Date("2026-10-26T08:00:00Z") };
    expect(questionContext({ ...base, line: "LV" })).toContain("selected production line is LV panels");
  });
});

describe("hidden screens close their tables to the assistant", () => {
  it("finds a closed table a query names, quoted as it must be", () => {
    const blocked = blockedTablesFor(new Set(["capacity", "calendar"]));
    expect(blocked).toEqual(["CapItem", "CapStep", "CapLabour", "CapScenario"]);
    expect(blockedTableIn(`SELECT count(*) FROM "CapItem"`, blocked)).toBe("CapItem");
    expect(blockedTableIn(`SELECT count(*) FROM "MasterOrder"`, blocked)).toBeNull();
    // a query given as text, its name built with chr(34), is refused outright
    expect(blockedTableIn(`SELECT word AS key FROM ts_stat('SELECT to_tsvector(t::text) FROM ' || chr(34) || 'Cap' || 'Item' || chr(34) || ' t')`, blocked)).toBe(blocked[0]);
    expect(blockedTableIn(`SELECT TS_REWRITE (q, 'SELECT 1')`, blocked)).toBe(blocked[0]);
  });
  it("closes the shift log's tables with Shifts — the machine stops among them", () => {
    const blocked = blockedTablesFor(new Set(["shifts"]));
    expect(blockedTableIn(`SELECT sum(hours) FROM "MachineDowntime"`, blocked)).toBe("MachineDowntime");
    expect(blockedTableIn(`SELECT * FROM "Machine"`, blocked)).toBeNull();
    // the attendance lives in TrackRow (tab att) since 09-12
    expect(blockedTableIn(`SELECT cells FROM "TrackRow" WHERE tab = 'att'`, blocked)).toBe("TrackRow");
  });
  it("closes TrackRow whole when any screen whose data is in it is hidden, once in the list", () => {
    for (const tab of ["shifts", "log", "tracker", "tracker.lv", "report.production"]) {
      expect(blockedTablesFor(new Set([tab])), tab).toContain("TrackRow");
    }
    expect(blockedTablesFor(new Set(["log", "tracker"])).filter((t) => t === "TrackRow")).toHaveLength(1);
    // the assistant reads TrackRow through its view (D224): the view is closed with it, or the screen's data stays open
    const hidden = blockedTablesFor(new Set(["shifts"]));
    expect(hidden).toContain("TrackRowLive");
    expect(blockedTableIn(`SELECT cells FROM "TrackRowLive" WHERE tab = 'att'`, hidden)).toBe("TrackRowLive");
    expect(blockedTablesFor(new Set(["capacity"]))).not.toContain("TrackRowLive");
    expect(blockedTablesFor(new Set(["capacity", "closeout"]))).not.toContain("TrackRow");
    expect(blockedTablesFor(new Set(["cutplan", "capacity"]))).toEqual(["CutPlan", "CutPlanLine", "CapItem", "CapStep", "CapLabour", "CapScenario"]);
  });
  it("closes the Closing page's rows and notes with its screen", () => {
    const blocked = blockedTablesFor(new Set(["closeout"]));
    expect(blocked).toEqual(["CloseoutEntry", "CloseoutNote", "ClosingCutover", "ClosingCutoverRun"]);
    expect(blockedTableIn(`SELECT count(*) FROM "CloseoutEntry"`, blocked)).toBe("CloseoutEntry");
    expect(blockedTableIn(`SELECT * FROM "CloseoutNote" n`, blocked)).toBe("CloseoutNote");
    expect(blockedTableIn(`SELECT * FROM "CapItem"`, blocked)).toBeNull();
  });
  it("refuses the functions that run a query given as text while anything is closed", () => {
    const blocked = blockedTablesFor(new Set(["capacity"]));
    expect(blockedTableIn(`SELECT query_to_xml('select * from "Cap' || 'Item"', true, false, '')`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT query_to_xml('select 1', true, false, '')`, [])).toBeNull();
    expect(blockedTableIn(`SELECT * FROM U&"\\0043apItem"`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT * FROM u&"\\0043apItem"`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT * FROM U&"\\0043apItem"`, [])).toBeNull();
  });
  it("refuses the planner's statistics and the table's name as text while anything is closed", () => {
    const blocked = blockedTablesFor(new Set(["capacity"]));
    // pg_stats carries sampled values of every column, keyed by the table's name as text
    expect(blockedTableIn(`SELECT most_common_vals FROM pg_stats WHERE tablename = 'Cap' || 'Item'`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT * FROM pg_catalog.pg_statistic`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT * FROM pg_stats_ext`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT histogram_bounds FROM pg_stats WHERE tablename = 'MasterOrder'`, [])).toBeNull();
    // the closed table's name spelt as a literal reaches the same views
    expect(blockedTableIn(`SELECT * FROM information_schema.columns WHERE table_name = 'CapItem'`, blocked)).toBe("CapItem");
    expect(blockedTableIn(`SELECT * FROM "MasterOrder" WHERE "soi" = 'MasterOrder'`, blocked)).toBeNull();
    // the catalog names a closed table's columns and row counts — closed too while anything is
    expect(blockedTableIn(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Cap' || 'Item'`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT relname, reltuples FROM pg_class`, blocked)).not.toBeNull();
    expect(blockedTableIn(`SELECT relname FROM pg_catalog.pg_class`, [])).toBeNull();
    // the stop-tracking statistics the app keeps itself are not the planner's
    expect(blockedTableIn(`SELECT count(*) FROM "MasterOrder" WHERE "status" = 'done'`, blocked)).toBeNull();
  });
});

describe("withModelsByTime", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 9, 27, 8, min));
  const row = (role: string, text: string, min: number) => ({ role, content: [{ type: "text", text }], createdAt: at(min) });

  it("puts under each answer the model of the question it was kept for, moving down as well as up", () => {
    const rows = [row("user", "Why did welding drop?", 2), row("assistant", "Because…", 2), row("user", "How many open orders?", 5), row("assistant", "12.", 5)];
    const turns = displayTurns(withModelsByTime(rows, [{ at: at(1), model: "claude-opus-5-5" }, { at: at(4), model: "claude-haiku-5-5" }]));
    expect(turns.map((t) => t.model)).toEqual([undefined, "claude-opus-5-5", undefined, "claude-haiku-5-5"]);
  });

  it("never lends a failed attempt's model to the same question asked again", () => {
    // asked on Deep, failed before anything was kept; asked again on Quick
    const rows = [row("user", "Status?", 6), row("assistant", "All on time.", 6)];
    const turns = displayTurns(withModelsByTime(rows, [{ at: at(1), model: "claude-opus-5-5" }, { at: at(5), model: "claude-haiku-5-5" }]));
    expect(turns[1].model).toBe("claude-haiku-5-5");
  });

  it("leaves a message kept before any usage row without a model", () => {
    expect(withModelsByTime([row("assistant", "Old", 1)], [{ at: at(3), model: "claude-opus-5-5" }])[0].model).toBeUndefined();
  });
});

describe("the tables behind a right of its own", () => {
  it("closes nothing while no right has tables of its own (the material history's left with Material, #397)", () => {
    expect(blockedTablesForPerms(() => false)).toEqual([]);
    expect(blockedTablesForPerms(() => true)).toEqual([]);
  });

  it("keys only real rights", () => {
    for (const k of Object.keys(AI_PERM_TABLES)) expect(PERM_KEYS.has(k), k).toBe(true);
  });
});

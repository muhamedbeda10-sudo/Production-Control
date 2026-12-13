import { describe, it, expect } from "vitest";
import { PERM_KEYS } from "./permissions";
import { AI_PERM_TABLES, blockedTablesForPerms, aiRow, blockedTableIn, blockedTablesFor, formatRows, jsonSafe, prepareSql, readerUrl } from "./ai";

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

describe("the tables behind a right of its own", () => {
  it("closes nothing while no right has tables of its own (the material history's left with Material, #397)", () => {
    expect(blockedTablesForPerms(() => false)).toEqual([]);
    expect(blockedTablesForPerms(() => true)).toEqual([]);
  });

  it("keys only real rights", () => {
    for (const k of Object.keys(AI_PERM_TABLES)) expect(PERM_KEYS.has(k), k).toBe(true);
  });
});

import "server-only";
import { blockedTableIn } from "@/lib/domain/ai";
import { aiClosedTables, closedTableText } from "@/lib/server/aiClosedTables";
import { FILE_TABLE_LIMITS, ROW_COLUMN, fileTablesNote } from "@/lib/domain/fileTable";
import { fileTablesFor, type FileTableSpec } from "../files";
import type { ArraySchema } from "@/lib/domain/aiInput";
import { runAiQuery } from "../reader";
import type { ReadTool } from "./types";

// The assistant's general way to read: one SELECT, run through ai_reader, the
// read-only login (lib/server/ai/reader.ts). The data of a screen hidden from
// the person is not read for them.

interface Input {
  purpose: string;
  sql: string;
  files?: FileTableSpec[];
}

/** The attached sheets a query reads — query_database's and make_excel's query sheet's. */
export const FILE_TABLES_SCHEMA: ArraySchema & { description: string } = {
  type: "array", minItems: 1, maxItems: FILE_TABLE_LIMITS.files,
  description: `Attached sheets (Excel or CSV, file #N of this chat) the SELECT reads as tables: file N is the table "file_N" — a column for each heading of its header row, named exactly as the sheet heads it (double-quoted, every one TEXT), and "${ROW_COLUMN}" (its row in the sheet). The WHOLE sheet is there, up to ${FILE_TABLE_LIMITS.rows.toLocaleString("en-US")} rows, so a big file is joined, filtered, grouped and compared in SQL — never read row by row: add the app's columns to its rows (LEFT JOIN "MasterOrder" m ON upper(trim(m."soi")) = upper(trim(f."SOI"))), find what the file has and the app has not (NOT EXISTS) and the other way round, sum and count by a column. Compare codes trimmed and in one case; a figure kept as text is cast after its commas go: NULLIF(replace(trim(f."Qty"), ',', ''), '')::numeric — only on a column that holds figures. read_attached_file first, for the headings and a few rows.`,
  items: {
    type: "object", additionalProperties: false, required: ["file"],
    properties: {
      file: { type: "integer", minimum: 1, description: "The attached file's number (file #N)." },
      sheet: { type: "string", minLength: 1, maxLength: 100, description: "A workbook's sheet by name — its first when left out." },
      headerRow: { type: "integer", minimum: 1, maximum: 200, description: "The row its column headings are on (default 1) — the rows under it are the data." },
    },
  },
};

export const queryDatabase: ReadTool<Input> = {
  kind: "read",
  cacheable: true,
  name: "query_database",
  title: "Looking it up in the database",
  loaded: true,
  description:
    "Run ONE read-only SQL query (SELECT, or WITH … SELECT) on the app's PostgreSQL database and get the rows back as {columns, rows} — at most 200 rows, so aggregate in SQL for anything bigger. With files, the sheets attached in the chat are tables of the query too (file_N) — how a file of thousands of rows is counted, summed, checked against the app's data and analysed whole. Table and column names are case-sensitive and must be double-quoted. Call it as often as you need; every figure in your answer must come from a result. For what an order still owes, the machine queues or a simulated week, prefer the dedicated tools — they compute it exactly as the app's screens do.",
  schema: {
    type: "object",
    properties: {
      purpose: { type: "string", minLength: 1, maxLength: 200, description: "A few words on what this query looks up, in the language of the question — shown to the person while it runs (e.g. \"Late orders this month\")." },
      sql: { type: "string", minLength: 1, maxLength: 20000, description: "One SELECT statement — no semicolons, no writes." },
      files: FILE_TABLES_SCHEMA,
    },
    required: ["purpose", "sql"],
    additionalProperties: false,
  },
  status: (i) => i.purpose,
  async run(i, ctx) {
    const closed = blockedTableIn(i.sql, aiClosedTables(ctx.user, ctx.hidden));
    if (closed) return { ok: false, text: `${closedTableText(closed)} Answer without it, and say so.` };
    const tables = await fileTablesFor(ctx, i.files);
    if ("error" in tables) return { ok: false, text: tables.error };
    const r = await runAiQuery(i.sql, tables);
    // the tables' columns go back with the rows: the next query names them right
    return { ok: r.ok, text: r.ok && tables.length > 0 ? `${r.text}\nAttached sheets read: ${fileTablesNote(tables)}.` : r.text };
  },
};

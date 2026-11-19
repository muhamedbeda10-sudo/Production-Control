import { oneLine } from "./aiExplain";
import { tidyTable } from "./tableExport";

// A sheet attached in a chat as a table the assistant's SQL can read
// ("file_102"): the whole sheet goes to the database with the query, as a
// value, so a file of thousands of rows is joined to the app's tables,
// filtered, grouped and compared there — never read row by row through the
// model. Pure: the sheet's rows named and bounded, and the SQL that turns the
// value back into rows. The running is lib/server/ai/reader.ts.

export const FILE_TABLE_LIMITS = {
  /** Attached sheets one query may read. */
  files: 3,
  /** The rows of one sheet — a file of 3,000 rows is everyday; this is the ceiling. */
  rows: 20_000,
  /** Rows × columns of one sheet: what goes to the database with the query. */
  cells: 400_000,
  columns: 150,
} as const;

/** A sheet as a query reads it. */
export interface FileTable {
  /** Its name in the SQL: file_<the file's number>. */
  name: string;
  /** Its columns as the SQL names them: the header row's, tidied — all text. */
  columns: string[];
  /** Each row's cells, in the columns' order. */
  rows: string[][];
  /** The sheet row each row came from (ROW_COLUMN), in order. */
  sheetRows: number[];
}

/** The column that carries each row's place in the sheet. */
export const ROW_COLUMN = "sheet_row";

export const fileTableName = (id: number) => `file_${id}`;

/** A name PostgreSQL keeps whole: at most 63 bytes (an Arabic letter is two). */
function fitName(name: string): string {
  const enc = new TextEncoder();
  let out = name.replace(/\u0000/g, "");
  while (enc.encode(out).length > 60) out = out.slice(0, -1);
  return out.trim() || "Column";
}

/** The sheet's rows as a table: `headerRow` (1-based) names the columns,
 *  the rows under it are the data — or why it cannot be one. */
export function fileTable(id: number, grid: readonly (readonly string[])[], headerRow = 1): FileTable | { error: string } {
  const header = grid[headerRow - 1];
  if (!header || header.every((h) => !h.trim())) return { error: `Row ${headerRow} of file #${id} names no columns — give the row its headings are on (headerRow).` };
  // the rows kept with their place in the sheet: an empty row is no row
  // (emptiness read as tidyTable reads it, so the rows and their places stay in step)
  const body = grid.slice(headerRow).map((r, i) => ({ cells: r, at: headerRow + 1 + i })).filter((r) => r.cells.some((c) => oneLine(c, Infinity)));
  const t = tidyTable({ columns: [...header], rows: body.map((r) => [...r.cells]) });
  if (t.columns.length > FILE_TABLE_LIMITS.columns) return { error: `File #${id} has ${t.columns.length} columns — at most ${FILE_TABLE_LIMITS.columns} are read in a query.` };
  if (t.rows.length > FILE_TABLE_LIMITS.rows) return { error: `File #${id} has ${t.rows.length.toLocaleString("en-US")} rows — at most ${FILE_TABLE_LIMITS.rows.toLocaleString("en-US")} are read in a query. Ask the person for the part that matters.` };
  if (t.rows.length * t.columns.length > FILE_TABLE_LIMITS.cells) return { error: `File #${id} is ${(t.rows.length * t.columns.length).toLocaleString("en-US")} cells — at most ${FILE_TABLE_LIMITS.cells.toLocaleString("en-US")} are read in a query.` };
  // names the database keeps apart: fitted to its length, no two alike, none ours
  const taken = new Set<string>([ROW_COLUMN]);
  const columns = t.columns.map((c) => {
    const base = fitName(c);
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    return name;
  });
  if (t.rows.length !== body.length) return { error: `File #${id} could not be read as a table.` };
  return { name: fileTableName(id), columns, rows: t.rows.map((r) => r.map((c) => c.replace(/\u0000/g, ""))), sheetRows: body.map((r) => r.at) };
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The tables as the head of a query: each one a WITH entry that reads its
 *  rows from the query's n-th value (a JSON list of rows, each a list of
 *  cells with the sheet row last). Empty for no tables. */
export function fileTablesSql(tables: readonly Pick<FileTable, "name" | "columns">[]): string {
  if (tables.length === 0) return "";
  const entries = tables.map((t, i) => {
    const cells = t.columns.map((c, k) => `r->>${k} AS ${ident(c)}`);
    return `${ident(t.name)} AS MATERIALIZED (SELECT (r->>${t.columns.length})::int AS ${ident(ROW_COLUMN)}, ${cells.join(", ")} FROM jsonb_array_elements($${i + 1}::jsonb) AS t(r))`;
  });
  return `WITH ${entries.join(", ")}\n`;
}

/** The value a table's rows go to the database as (fileTablesSql reads it). */
export function fileTableValue(t: Pick<FileTable, "rows" | "sheetRows">): string {
  return JSON.stringify(t.rows.map((r, i) => [...r, t.sheetRows[i]]));
}

/** What a result says of the tables it read — their names and columns. */
export function fileTablesNote(tables: readonly FileTable[]): string {
  return tables.map((t) => `"${t.name}" (${t.rows.length.toLocaleString("en-US")} rows): "${ROW_COLUMN}", ${t.columns.map((c) => `"${c}"`).join(", ")}`).join("; ");
}

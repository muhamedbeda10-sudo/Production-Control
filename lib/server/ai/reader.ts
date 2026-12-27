import "server-only";
import { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AI_ROW_CUT, aiRow, formatRows, prepareSql, readerUrl } from "@/lib/domain/ai";

// The assistant's own way into the database: a second client logged in as
// ai_reader, the read-only login the first migration (0_init) made. Whatever
// SQL the model writes runs under that login — SELECT only, the private
// tables out of reach, every statement cut off after 15 seconds — so no
// query of its can change or leak what the app's own login can.

let reader: { url: string; client: PrismaClient } | null = null;

async function readerClient(): Promise<PrismaClient> {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set.");
  const s = await prisma.appState.findUnique({ where: { id: 1 }, select: { dbPassword: true } });
  if (!s?.dbPassword) throw new Error("The read-only database login is not set up (run the migrations).");
  const url = readerUrl(base, s.dbPassword);
  if (reader?.url !== url) {
    await reader?.client.$disconnect().catch(() => {});
    reader = { url, client: new PrismaClient({ datasourceUrl: url, log: ["error"] }) };
  }
  return reader.client;
}

const QUERY_TIMEOUT_MS = 20_000;
/** The database's own limit on one query — set for the transaction alone, so
 *  a SELECT set_config(...) in an earlier query cannot have lifted it. */
const STATEMENT_TIMEOUT = "15s";

/** One query under the role's limits, on a connection handed back clean: the
 *  statement timeout is set LOCAL to the transaction, which the query itself
 *  cannot change for the next one. */
async function readRows(sql: string, look = false): Promise<Record<string, unknown>[]> {
  const client = await readerClient();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rows = await Promise.race([
    client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`);
      // the assistant's query sees the open columns of the tables of production and nothing else (migration assistant_look)
      if (look) { await tx.$executeRawUnsafe("SET LOCAL ROLE assistant_reader"); await tx.$executeRawUnsafe("SET LOCAL search_path = look"); }
      return tx.$queryRawUnsafe<{ ai_row: unknown }[]>(sql);
    }, { timeout: QUERY_TIMEOUT_MS, maxWait: WAIT_MS }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The query took too long — narrow it down.")), QUERY_TIMEOUT_MS + WAIT_MS); }),
  ]).finally(() => clearTimeout(timer));
  // each row is its JSON, already cut by the database (prepareSql)
  return rows.map((r) => aiRow(r.ai_row));
}

/** How long a query waits for one of the reader's connections (AI_READER_CONNECTIONS) before it is told the reader
 *  is busy: the others' questions are running. */
const WAIT_MS = 10_000;
export const READER_BUSY_TEXT = "The database reader is busy with other questions — try this query again in a moment.";

/** No connection came free in time: Prisma's "could not start the transaction" (P2028) or its pool timeout (P2024). */
function busy(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === "P2024" || code === "P2028" || /Unable to start a transaction in the given time|Timed out fetching a new connection/i.test(msg);
}

/** Runs the model's query and returns what goes back to it: the rows as
 *  compact JSON, or the database's error (the model reads it and fixes the
 *  query). `ok` is false for an error. */
export async function runAiQuery(sql: string): Promise<{ ok: boolean; text: string; rows: number }> {
  const prepared = prepareSql(sql);
  if ("error" in prepared) return { ok: false, text: prepared.error, rows: 0 };
  try {
    const rows = await readRows(prepared.sql);
    return { ok: true, text: formatRows(rows), rows: rows.length };
  } catch (e) {
    return { ok: false, text: busy(e) ? READER_BUSY_TEXT : errorText(e), rows: 0 };
  }
}

/** The rows of the assistant's own query (#1384), one more than `limit` when there are more; or why there are none. */
export async function aiRows(sql: string, limit: number): Promise<{ rows: Record<string, unknown>[] } | { error: string }> {
  const prepared = prepareSql(sql, limit);
  if ("error" in prepared) return prepared;
  try {
    const rows = await readRows(prepared.sql, true);
    return rows.some((r) => AI_ROW_CUT in r) ? { error: "A row is too long: take fewer columns." } : { rows };
  } catch (e) {
    return { error: busy(e) ? READER_BUSY_TEXT : errorText(e) };
  }
}

/** The database's own words, without Prisma's wrapping. */
function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const m = /Message:\s*`?([\s\S]*?)`?\s*$/.exec(msg) ?? /ERROR:\s*([\s\S]*)$/.exec(msg);
  return (m ? m[1] : msg).trim().slice(0, 1500);
}

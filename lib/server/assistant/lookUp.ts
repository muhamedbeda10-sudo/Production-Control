import "server-only";
import { Prisma } from "@prisma/client";
import { AI_TABLE_VIEWS } from "@/lib/domain/ai";
import { Refused } from "@/lib/domain/assistant/ask";
import { daysOf, LOOK_ROWS, LOOK_TABLES, lookSaid, lookSql, tableOf, type Table } from "@/lib/domain/assistant/lookUp";
import { isoOf } from "@/lib/domain/dates";
import { prisma } from "@/lib/db";
import { aiRows } from "@/lib/server/ai/reader";
import { aiClosedTables } from "@/lib/server/aiClosedTables";
import { hiddenTabsOf } from "@/lib/server/auth";
import { factDaysBuilt } from "@/lib/server/facts";
import { recordedDays } from "@/lib/server/tracking";
import { modelsNow } from "./models";
import type { Desk } from "./tools";

// The assistant's general read (#1384): its query under the read-only login, over the tables of production alone.

/** Every table that is not of the list: a new one is closed until it stands there. */
const CLOSED = [...Prisma.dmmf.datamodel.models.map((m) => m.name).filter((n) => !(n in LOOK_TABLES)), ...Object.values(AI_TABLE_VIEWS).map((v) => v.view)];
/** Days worked out anew at once, before a query over a long period: older ones stand as they were stored. */
const FRESH_MOST = 45;

/** The rows of a query as a person reads them, `more` when there are more than `most`. */
export async function lookRows(d: Desk, sql: string, most: number): Promise<{ table: Table; more: boolean }> {
  const [user, models, days] = await Promise.all([prisma.user.findUnique({ where: { id: d.userId } }), modelsNow(), recordedDays()]);
  if (!user) throw new Refused("This account may not read it.");
  const raws = (model: string) => [model, ...[...models.codes].filter(([, of]) => of.includes(model)).map(([code]) => code)];
  const query = lookSql(sql, d.ledger, raws, [...CLOSED, ...aiClosedTables(user, hiddenTabsOf(user))]);
  const newest = days?.length ? isoOf(Math.max(...days)) : null, said = daysOf(query);
  if (/"Fact/.test(query) && newest) {
    const within = said ? days!.map(isoOf).filter((x) => x >= said.from && x <= said.to).sort().slice(-FRESH_MOST) : [newest];
    if (within.length) await factDaysBuilt(within[0], within[within.length - 1]);
  }
  const got = await aiRows(query, most);
  if ("error" in got) throw new Refused(`The database did not take the query: ${got.error}`);
  return { table: tableOf(got.rows.slice(0, most), d.names), more: got.rows.length > most };
}

export async function lookUp(d: Desk, { sql, what }: { sql: string; what: string }): Promise<string> {
  const wrong = d.ledger.faults(what);
  if (wrong.length) throw new Refused(`"what" stands under the answer as its source. ${wrong.join(" ")}`);
  const { table, more } = await lookRows(d, sql, LOOK_ROWS * 3);
  return lookSaid(table, what, more, d.ledger, d.names);
}

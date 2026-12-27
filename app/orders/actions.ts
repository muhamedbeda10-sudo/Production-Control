"use server";

import { action } from "@/lib/server/action";
import { actorOf } from "@/lib/server/access";
import { askUnits, askWords, endAsk, reopenAsk } from "@/lib/server/deptAsks";
import { UserError } from "@/lib/server/errors";
import { saveDelayReasons } from "@/lib/server/managementReport";
import { refreshFigures } from "@/lib/server/refresh";
import { askIdSchema, askUnitsSchema, askWordsSchema, endAskSchema } from "@/lib/schemas/deptAsks";
import { delayReasonsSchema } from "@/lib/schemas/managementReport";

// The Orders page's writes. Why the picked late orders are late, one reason of the fixed list for all
// of them, a note each (ADR 0134); and what is asked of the departments (ADR 0146). Right: report.delays.

export const saveDelayReasonsAction = action(delayReasonsSchema, { can: "report.delays" }, async (n, { user }) => {
  const res = await saveDelayReasons(n, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  refreshFigures();
  return res;
}, "save the delay reason");

/** Asks a department for units of an order by a day; what comes back is the request in words, to pass on. */
export const askUnitsAction = action(askUnitsSchema, { can: "orders.ask", line: (a) => a.line }, async (a, { user }) => {
  const res = await askUnits(a, actorOf(user));
  refreshFigures();
  return res;
}, "ask the department");

/** A plain sentence with a day, closed by hand. */
export const askWordsAction = action(askWordsSchema, { can: "orders.ask", line: (a) => a.line }, async (a, { user }) => {
  const res = await askWords(a, actorOf(user));
  refreshFigures();
  return res;
}, "keep the request");

export const endAskAction = action(endAskSchema, { can: "orders.ask" }, async (e, { user }) => { await endAsk(e, actorOf(user)); refreshFigures(); }, "end the request");

export const reopenAskAction = action(askIdSchema, { can: "orders.ask" }, async ({ id }) => { await reopenAsk(id); refreshFigures(); }, "follow the request again");

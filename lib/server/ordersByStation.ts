import "server-only";
import { stationListOf, type StationList } from "@/lib/domain/stationList";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { willBeLate, type OrderEnd } from "@/lib/domain/orderEnd";
import { orderListOf, type OrderList } from "@/lib/domain/orderList";
import { planRowKey } from "@/lib/domain/orderBoard";
import { dueOrdersOf } from "@/lib/tracking/deliveryRisk";
import { lateOrders, type LateOrder } from "@/lib/tracking/lateOrders";
import { monthName } from "@/lib/tracking/oldTracker";
import { orderEndsView } from "./componentFlow";
import { soonEnough } from "./soonEnough";
import { delaysView } from "./delays";
import { logError } from "./errorLog";
import { boardOfRun, ordersFeed, type OrdersFeed } from "./orderBoard";
import { engineTracker, paperDay, reportFor } from "./tracking";

// The new Orders page's feeds (ADR 0134). Two moments, both written on the page: late = as of the day on it, off that
// day's own run; what is ready = to date on the newest day (the last MTR included), as Orders counts.

/** The late orders of the three lines as of a day; null when nothing is recorded. A day with no papers reads the
 *  last one before it, its lateness still counted to the day asked. */
export async function lateList(day: string): Promise<LateOrder[] | null> {
  const [rep, delays] = await Promise.all([paperDay(day).then((x) => reportFor(x, "full")), delaysView()]);
  return rep?.out.result ? lateOrders(rep.out.result.orders, delays.rows, day) : null;
}

export const wordsOf = (late: readonly LateOrder[]) => new Map(late.map((o) => [o.mo.toUpperCase(), { moKey: o.moKey, daysLate: o.daysLate, reason: o.reason, words: o.words, says: o.says, promised: o.promised }]));

export interface OrdersByStation { list: StationList; late: LateOrder[]; mtrTo: string | null; papersTo: string | null }

export async function ordersByStation(line: ProductLine, day: string): Promise<OrdersByStation | null> {
  const [run, late] = await Promise.all([engineTracker(day), lateList(day)]);
  if (!run || !late) return null;
  const { board } = boardOfRun(run, line, day), mine = late.filter((o) => o.line === line);
  return {
    list: stationListOf(board, wordsOf(mine), line === "TR" ? run.finsLeft : undefined),
    late: mine, mtrTo: run.mtrTo, papersTo: run.papersTo,
  };
}

export interface OrdersByOrder extends Pick<OrdersFeed, "focus" | "closed" | "mtrTo" | "shotUnplaced"> { list: OrderList; /** The expected finishes are read, and with them what will be late. */ dated: boolean }

/** A line's orders, a row each: the Orders feed, with why each is late (the one late list), its one expected
 *  finish (`later` brings it when it is still being read) and the parts its held component waits for. */
export async function ordersByOrder(line: ProductLine, day: string, opts: { withClosed: boolean; delivered: boolean; /** The orders of the week plan in work. */ week?: Promise<{ mos: ReadonlySet<string> } | null> }): Promise<{ feed: OrdersByOrder; later: Promise<OrdersByOrder> | null } | null> {
  const finishing = orderEndsView(day).catch((e: unknown) => { logError("the expected finish of the orders failed", e); return new Map<string, OrderEnd>(); });
  const [feed, late, run, rep, week] = await Promise.all([ordersFeed(line, day, opts), lateList(day), engineTracker(day), paperDay(day).then((x) => reportFor(x, "full")), opts.week]);
  if (!feed || !late || !run || !rep) return null;
  const parts = new Map(run.parts.filter((p) => screenLineOf(p.line) === line).map((p) => [planRowKey(p.mo.toUpperCase(), monthName(p.month)), p])), dues = dueOrdersOf(rep.out), words = wordsOf(late.filter((o) => o.line === line));
  const made = (ends: ReadonlyMap<string, OrderEnd> | null): OrdersByOrder => ({
    list: orderListOf(feed.board, words, { expected: willBeLate(dues, ends ?? new Map())[line], ends: ends ?? undefined, parts, week: week?.mos }), dated: ends !== null,
    focus: feed.focus, closed: feed.closed, mtrTo: feed.mtrTo, shotUnplaced: feed.shotUnplaced,
  });
  const ready = await soonEnough(finishing);
  return { feed: made(ready), later: ready ? null : finishing.then(made) };
}

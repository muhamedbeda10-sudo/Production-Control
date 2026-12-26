import "server-only";
import { stationListOf, type StationList } from "@/lib/domain/stationList";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { orderListOf, type OrderList } from "@/lib/domain/orderList";
import { planRowKey } from "@/lib/domain/orderBoard";
import { serialOf } from "@/lib/domain/dates";
import { deliveryRiskOf } from "@/lib/tracking/deliveryRisk";
import { lateOrders, type LateOrder } from "@/lib/tracking/lateOrders";
import { monthName } from "@/lib/tracking/oldTracker";
import { orderDatesOf, type OrderDates } from "@/lib/tracking/orderDates";
import { wipAgingOf } from "@/lib/tracking/stuckWork";
import { componentFinishView } from "./componentFlow";
import { delaysView } from "./delays";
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

/** Each open order of a line by its number: its first paper and the day it is expected at the floor's pace. Null when
 *  nothing is recorded. */
export async function ordersOverDays(line: ProductLine, day: string): Promise<Record<string, OrderDates> | null> {
  const [run, finish] = await Promise.all([engineTracker(day), paperDay(day).then(componentFinishView)]);
  return run && finish ? orderDatesOf(wipAgingOf(run, serialOf(day)!).byLine[line], finish.rows.filter((r) => r.line === line)) : null;
}

export interface OrdersByOrder extends Pick<OrdersFeed, "focus" | "closed" | "mtrTo" | "shotUnplaced"> { list: OrderList }

/** A line's orders, a row each: the Orders feed, with why each is late (the one late list), the day it is expected when
 *  that is after its due day (the day's own run) and the parts its held component waits for. */
export async function ordersByOrder(line: ProductLine, day: string, opts: { withClosed: boolean; delivered: boolean; /** The orders of the week plan in work. */ week?: Promise<{ mos: ReadonlySet<string> } | null> }): Promise<OrdersByOrder | null> {
  const [feed, late, run, rep, week] = await Promise.all([ordersFeed(line, day, opts), lateList(day), engineTracker(day), paperDay(day).then((x) => reportFor(x, "full")), opts.week]);
  if (!feed || !late || !run || !rep) return null;
  const soon = deliveryRiskOf(rep.out, serialOf(day)).byLine[line], parts = new Map(run.parts.filter((p) => screenLineOf(p.line) === line).map((p) => [planRowKey(p.mo.toUpperCase(), monthName(p.month)), p]));
  return {
    list: orderListOf(feed.board, wordsOf(late.filter((o) => o.line === line)), { expected: new Map(soon.map((o) => [o.mo.toUpperCase(), o.projected])), parts, week: week?.mos }),
    focus: feed.focus, closed: feed.closed, mtrTo: feed.mtrTo, shotUnplaced: feed.shotUnplaced,
  };
}

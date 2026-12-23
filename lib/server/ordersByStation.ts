import "server-only";
import { stationListOf, type StationList } from "@/lib/domain/stationList";
import type { ProductLine } from "@/lib/domain/lines";
import { lateOrders, type LateOrder } from "@/lib/tracking/lateOrders";
import { delaysView } from "./delays";
import { boardOfRun } from "./orderBoard";
import { engineTracker, reportFor } from "./tracking";

// The new Orders page's feeds (ADR 0134). Two moments, both written on the page: late = as of the day on it, off that
// day's own run; what is ready = to date on the newest day (the last MTR included), as Orders counts.

/** The late orders of the three lines as of a day; null when nothing is recorded. A day with no papers has no run of its
 *  own: the newest one is read, its lateness still counted to the day asked. */
export async function lateList(day: string): Promise<LateOrder[] | null> {
  const [rep, delays] = await Promise.all([reportFor(day, "full"), delaysView()]);
  return rep?.out.result ? lateOrders(rep.out.result.orders, delays.rows, day) : null;
}

export interface OrdersByStation { list: StationList; late: LateOrder[]; mtrTo: string | null; papersTo: string | null }

export async function ordersByStation(line: ProductLine, day: string): Promise<OrdersByStation | null> {
  const [run, late] = await Promise.all([engineTracker(day), lateList(day)]);
  if (!run || !late) return null;
  const { board } = boardOfRun(run, line, day), mine = late.filter((o) => o.line === line);
  return {
    list: stationListOf(board, new Map(mine.map((o) => [o.mo.toUpperCase(), { moKey: o.moKey, daysLate: o.daysLate, reason: o.reason, words: o.words }])), line === "TR" ? run.finsLeft : undefined),
    late: mine, mtrTo: run.mtrTo, papersTo: run.papersTo,
  };
}

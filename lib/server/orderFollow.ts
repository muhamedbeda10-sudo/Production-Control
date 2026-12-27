import "server-only";
import { isoOf, serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { moKey } from "@/lib/tracking/engine";
import { followRows, type FollowRow } from "@/lib/tracking/orderFollow";
import { workByOrder } from "@/lib/tracking/ordersNow";
import { papersByMo, stuckWorkOf } from "@/lib/tracking/stuckWork";
import { factStageRows } from "./facts";
import { finishedOrders } from "./ordersNow";
import { ordersToCall } from "./ordersToCall";
import { engineTracker, logView, recordedDays } from "./tracking";

// What moved on the orders over a period, what stopped and what will be late (#1362): the pages' own reads as of its
// last recorded day, put on one row an order by lib/tracking/orderFollow.ts.

export interface Followed { from: string; to: string; rows: FollowRow[] }

/** The units made of each order as a recorded day left it. */
async function madeBy(day: string): Promise<Map<string, number>> {
  const plans = new Map<string, { mo: string; made: number }>();
  for (const r of await factStageRows(day, day)) plans.set(`${r.mo}|${r.soi}|${r.month}`, { mo: r.mo.trim().toUpperCase(), made: r.orderDone ?? 0 });
  const out = new Map<string, number>();
  for (const { mo, made } of plans.values()) out.set(mo, (out.get(mo) ?? 0) + made);
  return out;
}

export async function followedOrders(from: string, to: string, lines: readonly ProductLine[]): Promise<Followed | null> {
  const days = (await recordedDays())?.map(isoOf).sort() ?? [], last = days.filter((d) => d <= to).at(-1), earlier = days.filter((d) => d < from).at(-1);
  if (!last) return null;
  const [run, call, ended, log, made, before] = await Promise.all([
    engineTracker(last), ordersToCall(last, lines), finishedOrders(last, lines), logView(from, to), madeBy(last), earlier ? madeBy(earlier) : null,
  ]);
  if (!run || !call || !ended || !log) return null;
  const at = serialOf(last)!, papers = papersByMo(run.log, run.checks, at).last, stuck = stuckWorkOf(run, at).byLine;
  const orders = [...call.feed.rows, ...ended.rows], known = new Set(orders.map((o) => o.mo.trim().toUpperCase()));
  const own = [...log.entries, ...log.extra].filter((e) => e.day >= from && e.day <= to && lines.includes(e.line));
  return {
    from, to: last,
    rows: followRows({
      from, to: last, open: call.feed.rows, finished: ended.rows, work: workByOrder(own, known).by, made, before,
      lastPaper: new Map(orders.flatMap((o) => { const d = papers.get(moKey(o.mo)); return d === undefined ? [] : [[o.mo.trim().toUpperCase(), isoOf(d)] as const]; })),
      stopped: new Set(lines.flatMap((l) => stuck[l].map((o) => o.mo.trim().toUpperCase()))),
    }),
  };
}

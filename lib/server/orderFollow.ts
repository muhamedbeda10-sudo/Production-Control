import "server-only";
import { isoOf, serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { moKey } from "@/lib/tracking/engine";
import { followRows, type FollowRow } from "@/lib/tracking/orderFollow";
import { workByOrder } from "@/lib/tracking/ordersNow";
import { papersByMo, stuckWorkOf } from "@/lib/tracking/stuckWork";
import type { EngineTurn } from "./enginePool";
import { factDaysBuilt } from "./facts";
import { finishedOrders } from "./ordersNow";
import { ordersToCall } from "./ordersToCall";
import { engineTracker, logView, recordedDays } from "./tracking";

// What moved on the orders over a period, what stopped and what will be late (#1362): the pages' own reads as of its
// last recorded day, put on one row an order by lib/tracking/orderFollow.ts.

export interface Followed { from: string; to: string; rows: FollowRow[] }

export async function followedOrders(from: string, to: string, lines: readonly ProductLine[], turn?: EngineTurn): Promise<Followed | null> {
  const days = (await recordedDays())?.map(isoOf).sort() ?? [], last = days.filter((d) => d <= to).at(-1);
  if (!last || last < from) return null; // days with no papers are not days with no work
  // the day an order was made is read off the stored days: those of the period stand first, or new papers finish nothing,
  // and the recorded day before it, or an order made long ago reads as made on the period's first day
  await factDaysBuilt(days.filter((d) => d < from).at(-1) ?? from, last, turn);
  const [run, call, ended, log] = await Promise.all([
    engineTracker(last), ordersToCall(last, lines).then(async (c) => c && { feed: (await c.later) ?? c.feed }), finishedOrders(last, lines), logView(from, to),
  ]);
  if (!run || !call || !ended || !log) return null;
  const at = serialOf(last)!, papers = papersByMo(run.log, run.checks, at).last, stuck = stuckWorkOf(run, at).byLine;
  const orders = [...call.feed.rows, ...ended.rows], known = new Set(orders.map((o) => o.mo.trim().toUpperCase()));
  const own = [...log.entries, ...log.extra].filter((e) => e.day >= from && e.day <= to && lines.includes(e.line));
  return {
    from, to: last,
    rows: followRows({
      from, to: last, open: call.feed.rows, finished: ended.rows, work: workByOrder(own, known).by, first: ended.first,
      lastPaper: new Map([...known].flatMap((k) => k.split(/\s*\+\s*/)).flatMap((mo) => { const d = papers.get(moKey(mo)); return d === undefined ? [] : [[mo, isoOf(d)] as const]; })),
      stopped: new Set(lines.flatMap((l) => stuck[l].map((o) => o.mo.trim().toUpperCase()))),
    }),
  };
}

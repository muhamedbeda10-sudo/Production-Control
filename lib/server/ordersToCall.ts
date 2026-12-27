import "server-only";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { callOf, callRow, type CallFinish, type CallRow, type CallTo } from "@/lib/domain/orderCalls";
import { planRowKey } from "@/lib/domain/orderBoard";
import { orderListOf } from "@/lib/domain/orderList";
import { planGap } from "@/lib/tracking/decideFirst";
import { willBeLateOf } from "@/lib/tracking/deliveryRisk";
import { monthName } from "@/lib/tracking/oldTracker";
import { componentFinishView } from "./componentFlow";
import { logError } from "./errorLog";
import { linePlans, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { engineTracker, paperDay, reportFor } from "./tracking";

// The Orders page's feed (#1324, ADR 0141): every open order of the lines asked, a row each. What is late, what will be
// and what is left are the reads every other page makes; the groups and the words are lib/domain/orderCalls.ts.

export type CallFeedRow = CallRow & { to: CallTo };
export interface OrdersToCall {
  rows: CallFeedRow[]; mtrTo: string | null;
  /** Whether each line's plan of the month finishes at its pace (R016); null = nothing is known of the pace. */
  plans: { line: ProductLine; finishes: boolean | null }[];
}

/** How long the page waits for the expected finishes: kept per change of the inputs, they are there at once. After a
 *  write the stored facts they read may be built again: the page then opens without them and fills them in. */
const FINISH_WAIT_MS = 200;

/** The last finish of each order's components at the floor's pace, by line and order. */
async function finishesOf(day: string): Promise<Map<string, CallFinish>> {
  const out = new Map<string, CallFinish>();
  for (const f of (await componentFinishView(day))?.rows ?? []) {
    const key = `${f.line}|${f.mo.toUpperCase()}`, had = out.get(key);
    // a component with no pace leaves the whole order's day unknown
    if (!had || (had.day !== null && (f.finish === null || f.finish > had.day))) out.set(key, { day: f.finish, at: f.holdStage });
  }
  return out;
}

export async function ordersToCall(day: string, lines: readonly ProductLine[]): Promise<{ feed: OrdersToCall; later: Promise<OrdersToCall> | null } | null> {
  const finishing = finishesOf(day).catch((e: unknown) => { logError("the expected finish of the orders failed", e); return new Map<string, CallFinish>(); });
  const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const [run, rep, late, pace] = await Promise.all([engineTracker(day), own, lateList(day), paceOf(day, out)]);
  if (!run || !rep || !late) return null;
  const soon = willBeLateOf(rep.out), at = serialOf(day)!;
  const listed = lines.map((line) => {
    const { board } = boardOfRun(run, line, day);
    const parts = new Map(run.parts.filter((p) => screenLineOf(p.line) === line).map((p) => [planRowKey(p.mo.toUpperCase(), monthName(p.month)), p]));
    const dues = rep.out.result.orders.flatMap((o) => (screenLineOf(o.tab) === line && typeof o.dueDate === "number" ? [o.dueDate] : []));
    return { line, board, parts, planEnd: dues.length ? isoOf(Math.max(at, ...dues)) : null,
      rows: orderListOf(board, wordsOf(late.filter((o) => o.line === line)), { expected: new Map(soon[line].map((o) => [o.mo.toUpperCase(), o.projected])), parts }).rows.filter((r) => r.held !== "closed" && r.required > 0) };
  });
  const plans = linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? "")).map((p) => ({ line: p.line, finishes: p.left <= 0 ? true : p.pace?.days ? !planGap(p) : null }));
  const feedOf = (finish: ReadonlyMap<string, CallFinish> | null): OrdersToCall => ({
    mtrTo: lines.includes("TR") ? run.mtrTo : null, plans,
    rows: listed.flatMap(({ line, board, parts, planEnd, rows }) => rows.map((r) => ({
      ...callRow(r, { line, columns: board.columns, parts: parts.get(planRowKey(r.mo.toUpperCase(), r.months[0])), planEnd, finish: finish ? finish.get(`${line}|${r.mo.toUpperCase()}`) ?? null : undefined }), to: callOf(r),
    }))),
  });
  const ready = await Promise.race([finishing, new Promise<null>((r) => setTimeout(() => r(null), FINISH_WAIT_MS))]);
  return { feed: feedOf(ready), later: ready ? null : finishing.then(feedOf) };
}

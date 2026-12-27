import "server-only";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { callOf, callRow, type CallRow, type CallTo } from "@/lib/domain/orderCalls";
import { planRowKey } from "@/lib/domain/orderBoard";
import { endKey, willBeLate, type OrderEnd } from "@/lib/domain/orderEnd";
import { orderListOf } from "@/lib/domain/orderList";
import { planGap } from "@/lib/tracking/workRules";
import { dueOrdersOf } from "@/lib/tracking/deliveryRisk";
import { monthName } from "@/lib/tracking/oldTracker";
import { orderEndsView } from "./componentFlow";
import { soonEnough } from "./soonEnough";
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
  /** The expected finishes are read, and with them what will be late. */ dated: boolean;
  /** Whether each line's plan of the month finishes at its pace (R016); null = nothing is known of the pace. */
  plans: { line: ProductLine; finishes: boolean | null }[];
}

export async function ordersToCall(day: string, lines: readonly ProductLine[]): Promise<{ feed: OrdersToCall; later: Promise<OrdersToCall> | null } | null> {
  const finishing = orderEndsView(day).catch((e: unknown) => { logError("the expected finish of the orders failed", e); return new Map<string, OrderEnd>(); });
  const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const [run, rep, late, pace] = await Promise.all([engineTracker(day), own, lateList(day), paceOf(day, out)]);
  if (!run || !rep || !late) return null;
  const dues = dueOrdersOf(rep.out);
  const listed = lines.map((line) => {
    const { board } = boardOfRun(run, line, day);
    const parts = new Map(run.parts.filter((p) => screenLineOf(p.line) === line).map((p) => [planRowKey(p.mo.toUpperCase(), monthName(p.month)), p]));
    return { line, board, parts, late: wordsOf(late.filter((o) => o.line === line)) };
  });
  const plans = linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? "")).map((p) => ({ line: p.line, finishes: p.left <= 0 ? true : p.pace?.days ? !planGap(p) : null }));
  const feedOf = (ends: ReadonlyMap<string, OrderEnd> | null): OrdersToCall => {
    const soon = willBeLate(dues, ends ?? new Map());
    return {
      mtrTo: lines.includes("TR") ? run.mtrTo : null, plans, dated: ends !== null,
      rows: listed.flatMap(({ line, board, parts, late }) => orderListOf(board, late, { expected: soon[line], parts }).rows.filter((r) => r.held !== "closed" && r.required > 0).map((r) => ({
        ...callRow(r, { line, columns: board.columns, parts: parts.get(planRowKey(r.mo.toUpperCase(), r.months[0])), finish: ends ? ends.get(endKey(line, r.mo)) ?? null : undefined }), to: callOf(r),
      }))),
    };
  };
  const ready = await soonEnough(finishing);
  return { feed: feedOf(ready), later: ready ? null : finishing.then(feedOf) };
}

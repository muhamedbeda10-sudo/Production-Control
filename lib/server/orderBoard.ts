import "server-only";
import { isPlanHeading, orderBoardOf, type OrderBoard } from "@/lib/domain/orderBoard";
import type { ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import type { OrderDues } from "@/lib/domain/orderBoard";
import { openFirst } from "@/lib/domain/trackerSummary";
import { trackerFocus } from "@/lib/tracking/readiness";
import { dueKey, hasMapOf, lineOrders } from "@/lib/tracking/bomMap";
import { engineTracker, type TrackerRun } from "./tracking";

// The Orders page's feed (#1256): the Plan Tracker's own run read as a board per line (lib/domain/orderBoard.ts).

/** The engine's due day, delivery word, delay reason and recovery plan of a line's orders, by MO. */
export const duesOf = (run: TrackerRun, line: ProductLine): OrderDues => Object.fromEntries(lineOrders(run, line).map((o) => {
  const d = run.dues.get(dueKey(line, o.mo));
  return [o.mo, { status: o.status, due: o.due, reason: d?.delayReason ?? "", recovery: d?.recovery ?? "" }];
}));

/** The BoMs (lower case) of the open orders whose papers find no parts map. */
function noMapOf(run: TrackerRun, line: ProductLine): Set<string> {
  const mapped = hasMapOf(run.pmap, line);
  return new Set(lineOrders(run, line).filter((o) => !mapped(o)).map((o) => o.bom.trim().toLowerCase()));
}

/** A line's orders of one run, the closed ones only when asked: read once per run (Today, the menu's counts and the late
 *  list ask for the same boards). */
export function boardOfRun(run: TrackerRun, line: ProductLine, day: string, withClosed = false): { board: OrderBoard; closed: number } {
  const key = `${line}|${day}|${withClosed}`, kept = boards.get(run) ?? new Map<string, ReturnType<typeof readBoard>>();
  boards.set(run, kept);
  const got = kept.get(key) ?? readBoard(run, line, day, withClosed);
  kept.set(key, got);
  return got;
}
const boards = new WeakMap<TrackerRun, Map<string, ReturnType<typeof readBoard>>>();
function readBoard(run: TrackerRun, line: ProductLine, day: string, withClosed: boolean): { board: OrderBoard; closed: number } {
  const tr = openFirst(line === "TR" ? run.tr : [], withClosed), lv = openFirst(line === "TR" ? [] : rowsOfLine(run.lv, line).filter((r) => !isPlanHeading(r)), withClosed);
  return { board: orderBoardOf(line, day, { tr: tr.rows, lv: lv.rows }, duesOf(run, line), noMapOf(run, line)), closed: tr.closedTotal + lv.closedTotal };
}

export interface OrdersFeed {
  board: OrderBoard;
  /** Each order's own readings for the Status filter (delayed, in progress, missing parts, ready to close). */
  focus: Record<string, string[]>;
  closed: number; mtrTo: string | null; papersTo: string | null; countedTo: string | null; shotUnplaced: TrackerRun["shot"]["unplaced"] | null;
}

/** The Orders page of a line on a day: the Plan Tracker's run to date on the newest recorded day, an older day's own run. */
export async function ordersFeed(line: ProductLine, day: string, opts: { withClosed?: boolean; delivered?: boolean } = {}): Promise<OrdersFeed | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  return { ...boardOfRun(run, line, day, opts.withClosed), focus: trackerFocus(run, line, opts.delivered ?? true), mtrTo: run.mtrTo, papersTo: run.papersTo, countedTo: run.countedTo, shotUnplaced: line === "TR" ? run.shot.unplaced : null };
}

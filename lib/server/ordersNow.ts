import "server-only";
import { isoOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { planRowKey } from "@/lib/domain/orderBoard";
import { callRow, typeOf } from "@/lib/domain/orderCalls";
import { orderListOf, rowKeyOf } from "@/lib/domain/orderList";
import type { PageShift } from "@/lib/domain/pageDay";
import { finishKey, finishedRows, workingRows, type FinishedRow, type OffOrder, type WorkingRow } from "@/lib/tracking/ordersNow";
import { monthName } from "@/lib/tracking/oldTracker";
import { screenLineOf } from "@/lib/domain/lines";
import { closedRowsByMo } from "./closeout";
import { firstDays } from "./delays";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { engineTracker, logView, recordedDays, reportFor } from "./tracking";

// Orders › Working now and Finished (Beda 27-12, #1324): one read each, a day in and plain rows out; the pages show them
// and the assistant reads them. The rules are lib/tracking/ordersNow.ts, the figures the board's and the Log's own.

export interface WorkingOn { day: string; rows: WorkingRow[]; off: OffOrder[] }
/** The orders the papers of one day worked on: which machine or station, how much, what is left and where it goes next. */
export async function workingOn(day: string, lines: readonly ProductLine[], shift: PageShift = "full"): Promise<WorkingOn | null> {
  const [run, log, late, rep] = await Promise.all([engineTracker(day), logView(day), lateList(day), reportFor(day, "full")]);
  if (!run || !log || !late) return null;
  const figure = { full: "finishedOnDay", day: "finishedDayShift", night: "finishedNightShift" } as const, made = new Map<string, number>();
  // the report of a day with no paper is another day's: nothing was finished on this one
  if (rep?.rd != null && isoOf(rep.rd) === day) for (const o of rep.out.result.orders) { const k = String(o.mo).trim().toUpperCase(); made.set(k, (made.get(k) ?? 0) + (Number(o[figure[shift]]) || 0)); }
  const orders = lines.flatMap((line) => {
    const { board } = boardOfRun(run, line, day, true), parts = new Map(run.parts.filter((p) => screenLineOf(p.line) === line).map((p) => [planRowKey(p.mo.toUpperCase(), monthName(p.month)), p]));
    return orderListOf(board, wordsOf(late.filter((o) => o.line === line)), { expected: new Map(), parts }).rows.filter((r) => r.required > 0)
      // an order still open stands before a month's part of it that is finished
      .sort((a, b) => Number(a.left <= 0) - Number(b.left <= 0))
      .map((r) => ({ ...callRow(r, { line, columns: board.columns, parts: parts.get(planRowKey(r.mo.toUpperCase(), r.months[0])), planEnd: null, finish: null }), made: made.get(r.mo.toUpperCase()) ?? 0 }));
  });
  const own = [...log.entries, ...log.extra].filter((e) => e.day === day && lines.includes(e.line) && (shift === "full" || e.shift.toLowerCase() === shift));
  return { day, ...workingRows(own, orders) };
}

const byKey = (xs: readonly { mo: string; soi: string; day: string }[]) => new Map(xs.map((d) => [finishKey(d.mo, d.soi), d.day]));
export interface FinishedOrders { day: string; /** The first day the app holds: an order finished on it was so then or before. */ first: string | null; mtrTo: string | null; rows: FinishedRow[] }
/** The orders with every unit made as of a day: when, whether Area 2 has them by the MTR, and where their closing stands. */
export async function finishedOrders(day: string, lines: readonly ProductLine[]): Promise<FinishedOrders | null> {
  const [run, made, completed, closed, days] = await Promise.all([engineTracker(day), firstDays("made", day), firstDays("completed", day), closedRowsByMo(), recordedDays()]);
  if (!run) return null;
  const first = days?.length ? isoOf(Math.min(...days)) : null;
  const orders = lines.flatMap((line) => boardOfRun(run, line, day, true).board.rows.map((r) => ({ ...r, key: `${line}|${rowKeyOf(r)}`, line, type: typeOf(line, r.kva) })));
  return { day, first, mtrTo: lines.includes("TR") ? run.mtrTo : null, rows: finishedRows(orders, { days: { made: byKey(made), completed: byKey(completed) }, closed }) };
}

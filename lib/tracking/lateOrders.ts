// The one late list (ADR 0134): the orders late as of the day written on the page, off that day's own run. No rule of its
// own: Delayed and the due day are the engine's, the days late are the Orders page's (`lateBy`). Pure.
import { lateBy } from "@/lib/domain/orderBoard";
import { delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { isoOf } from "@/lib/domain/dates";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText } from "./cells";
import { noteSaysDone, type DelayRow } from "./delays";
import type { OrderFigures } from "./engine";

export interface LateOrder {
  moKey: string; mo: string; line: ProductLine; due: string; daysLate: number;
  /** The last reason picked from the fixed list in any of its notes up to the day; null = none yet. */
  reason: DelayReason | null;
  /** The newest note's own words when they are not a reason of the list ("done"), and its recovery plan. */
  words: string;
  /** The newest note says it is done, and units are still open. */
  says: boolean;
  /** The completion day that stands after its newest note; null = none was given. */
  promised: string | null;
}

type Order = Pick<OrderFigures, "moKey" | "mo" | "tab" | "status" | "dueDate">;
type Note = Pick<DelayRow, "moKey" | "noted" | "revision" | "reason" | "action" | "dayNow">;

/** The late orders of one day's run, the latest first. An MO planned twice is one order: its latest record. */
export function lateOrders(orders: readonly Order[], notes: readonly Note[], day: string): LateOrder[] {
  const byMo = new Map<string, Note[]>();
  for (const n of notes) if (n.noted && n.noted <= day) byMo.set(n.moKey, [...(byMo.get(n.moKey) ?? []), n]);
  const out = new Map<string, LateOrder>();
  for (const o of orders) {
    const line = screenLineOf(o.tab), mo = cellText(o.mo), due = typeof o.dueDate === "number" ? isoOf(o.dueDate) : null;
    const daysLate = lateBy(o.status, due, day);
    if (!line || !mo || !due || daysLate === null) continue;
    const key = `${line}|${mo.toUpperCase()}`, had = out.get(key);
    if (had && had.daysLate >= daysLate) continue;
    const said = (byMo.get(o.moKey) ?? []).sort((a, b) => b.noted!.localeCompare(a.noted!) || b.revision - a.revision), last = said[0];
    const reason = said.map((n) => delayReasonOf(n.reason)).find((r) => r) ?? null;
    out.set(key, { moKey: o.moKey, mo, line, due, daysLate, reason, words: last ? [delayReasonOf(last.reason) ? "" : last.reason, last.action].filter(Boolean).join(": ") : "", says: !!last && noteSaysDone(last), promised: last?.dayNow ?? null });
  }
  return [...out.values()].sort((a, b) => b.daysLate - a.daysLate || a.mo.localeCompare(b.mo));
}

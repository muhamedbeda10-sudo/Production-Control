// Orders over their days (#1318): from the first paper to the day the last component is expected at the floor's pace.
// Both are read elsewhere (stuckWork.ts, componentFlow.ts) and only brought together by order here. Pure.
import type { FinishRow } from "./componentFlow";
import type { WipOrder } from "./stuckWork";

export interface OrderDates {
  /** Its first paper; null = none in the app. */ from: string | null;
  /** The day its last open component is expected; null = one of them has no pace, or nothing is known. */ to: string | null;
}

/** By order number, in capitals. */
export function orderDatesOf(started: readonly Pick<WipOrder, "mo" | "firstPaper">[], finishes: readonly Pick<FinishRow, "mo" | "finish">[]): Record<string, OrderDates> {
  const out: Record<string, OrderDates> = {}, blind = new Set<string>();
  const at = (mo: string) => (out[mo.toUpperCase()] ??= { from: null, to: null });
  for (const s of started) { const o = at(s.mo); if (!o.from || s.firstPaper < o.from) o.from = s.firstPaper; }
  for (const f of finishes) { const o = at(f.mo); if (!f.finish) blind.add(f.mo.toUpperCase()); else if (!o.to || f.finish > o.to) o.to = f.finish; }
  for (const mo of blind) out[mo].to = null;
  return out;
}

/** The months to draw, the page's day always among them: at most `back` before it and `ahead` after it, so that one old
 *  order does not press the rest together. */
export function monthsAround(day: string, days: readonly (string | null)[], back = 2, ahead = 3): { first: string; months: number } {
  const no = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1, now = no(day), all = days.flatMap((d) => (d ? [no(d)] : []));
  const from = Math.max(now - back, Math.min(now, ...all)), to = Math.min(now + ahead, Math.max(now, ...all));
  return { first: `${Math.floor(from / 12)}-${String((from % 12) + 1).padStart(2, "0")}-01`, months: to - from + 1 };
}

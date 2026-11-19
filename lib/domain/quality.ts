import { weekStartISO } from "./dateSlicer";

export interface ReturnRow {
  dateISO: string;
  qty: number;
  reason: string;
  status: string;
  /** The order it is on is flagged urgent. */
  urgent?: boolean;
}

export interface ReturnsSummary {
  open: { count: number; qty: number };
  /** Filed in the period, whatever their status now. */
  filed: { count: number; qty: number };
  /** Open rows on urgent orders. */
  openOnUrgent: number;
  /** The reasons of the period's returns and the open ones, most pieces first. */
  byReason: { reason: string; qty: number; count: number }[];
}

export function returnsSummary(rows: readonly ReturnRow[], fromISO: string, toISO: string, top = 5): ReturnsSummary {
  const out: ReturnsSummary = { open: { count: 0, qty: 0 }, filed: { count: 0, qty: 0 }, openOnUrgent: 0, byReason: [] };
  const reasons = new Map<string, { qty: number; count: number }>();
  for (const r of rows) {
    const open = r.status === "open";
    const filed = r.dateISO >= fromISO && r.dateISO <= toISO;
    if (open) {
      out.open.count += 1;
      out.open.qty += r.qty;
      if (r.urgent) out.openOnUrgent += 1;
    }
    if (filed) {
      out.filed.count += 1;
      out.filed.qty += r.qty;
    }
    if (open || filed) {
      const key = r.reason.trim() || "Not given";
      const cur = reasons.get(key) ?? { qty: 0, count: 0 };
      cur.qty += r.qty;
      cur.count += 1;
      reasons.set(key, cur);
    }
  }
  out.byReason = [...reasons.entries()].map(([reason, v]) => ({ reason, ...v })).sort((a, b) => b.qty - a.qty || b.count - a.count).slice(0, top);
  return out;
}

/** The returns filed per week of the period (the Saturday each week starts), oldest first. */
export function returnsByWeek(rows: readonly ReturnRow[], fromISO: string, toISO: string): { weekISO: string; qty: number; count: number }[] {
  const byWeek = new Map<string, { qty: number; count: number }>();
  for (const r of rows) {
    if (r.dateISO < fromISO || r.dateISO > toISO) continue;
    const w = weekStartISO(r.dateISO);
    const cur = byWeek.get(w) ?? { qty: 0, count: 0 };
    cur.qty += r.qty;
    cur.count += 1;
    byWeek.set(w, cur);
  }
  return [...byWeek.entries()].map(([weekISO, v]) => ({ weekISO, ...v })).sort((a, b) => a.weekISO.localeCompare(b.weekISO));
}

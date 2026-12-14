import { isoOf } from "@/lib/domain/dates";
import { delayReasonOf } from "@/lib/domain/delayNotes";
import type { DashLineView } from "./dashboard";
import type { MgmtRow } from "./managementRows";

export type OutputPoint = { day: string; lines: Pick<DashLineView, "key" | "madeToday">[] | null };

// Calendar days, including gaps. Never ask reportFor for an absent day: it falls back to the newest.
export async function outputWeek(end: number, recorded: readonly number[], read: (serial: number) => Promise<OutputPoint["lines"]>) {
  return Promise.all(Array.from({ length: 7 }, async (_, i): Promise<OutputPoint> => {
    const serial = end - 6 + i;
    return { day: isoOf(serial), lines: recorded.includes(serial) ? await read(serial) : null };
  }));
}

export function dailyTarget(actual: number, target: number) {
  return target > 0 ? { ratio: actual / target, gap: actual - target } : null;
}

export const reasonOf = (row: MgmtRow) => delayReasonOf(row.reason) ?? (row.reason.trim() || "No reason recorded");
export const needsRecovery = (r: MgmtRow) => r.status === "Delayed" && (!r.reason.trim() || !r.action.trim());

export function delayGroups(rows: readonly MgmtRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.status !== "Delayed") continue;
    const reason = reasonOf(row);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
}

export function matchesOrder(row: MgmtRow, status: string, reason: string, q: string) {
  if (reason && (row.status !== "Delayed" || reasonOf(row) !== reason)) return false;
  if (status === "recovery" ? !needsRecovery(row) : status && row.status !== status) return false;
  const word = q.trim().toLowerCase();
  return !word || [row.mo, row.soi, row.so, row.fg, row.product].some(s => s.toLowerCase().includes(word));
}

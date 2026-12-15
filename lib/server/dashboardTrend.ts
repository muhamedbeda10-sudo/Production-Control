import "server-only";
import { serialOf } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { TREND_DAYS, recordedLines, trendDays, trendOf, type TrendLine } from "@/lib/tracking/dashboardTrend";
import { engineTracker, madeOnRecordedDay, recordedDays, reportFor } from "./tracking";

// The Dashboard's last 7 days (#782): each recorded day's units made per line (madeOnRecordedDay: the day's whole-day run,
// its three figures kept, the run not, so the screens' runs stay in the cache) read into lib/tracking/dashboardTrend.ts. A day whose only record is a "No production"
// tick has no production row at all, so no run: its units made are 0, as recorded.

/** The `n` days (7 by default; a report's period, at most 31) ending on `day` (ISO) per line; null when no inputs are loaded. */
export async function dashboardTrendOf(day: string, n = TREND_DAYS): Promise<TrendLine[] | null> {
  const [serials, t, rep] = await Promise.all([recordedDays(), engineTracker(), reportFor(day, "full")]);
  if (!serials || !t || !rep) return null;
  const days = trendDays(day, Math.max(1, Math.min(31, n)));
  const recorded = recordedLines(t.log, t.checks, rep.inp.zero, rep.inp.settings.depts);
  const made = new Map<string, Partial<Record<ProductLine, number>>>();
  for (const d of days) {
    const s = serialOf(d);
    if (s === null || !recorded.has(s)) continue;
    if (!serials.includes(s)) { made.set(d, { TR: 0, LV: 0, MB: 0 }); continue; }
    const m = await madeOnRecordedDay(s); // one at a time: a run holds the server about half a second
    if (m) made.set(d, m);
  }
  return trendOf({ days, recorded, made, targets: rep.inp.settings.targets, offDays: String(rep.inp.settings.offDays ?? "") });
}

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
  const days = trendDays(day, Math.max(1, Math.min(31, n))), serials = await recordedDays();
  // each day's run is asked for at once, beside the page's own
  const runs = new Map(days.flatMap((d) => { const s = serialOf(d); return s !== null && serials?.includes(s) ? [[s, madeOnRecordedDay(s)] as const] : []; }));
  const [t, rep] = await Promise.all([engineTracker(), reportFor(day, "full"), ...runs.values()]);
  if (!t || !rep) return null;
  const recorded = recordedLines(t.log, t.checks, rep.inp.zero, rep.inp.settings.depts);
  const made = new Map<string, Partial<Record<ProductLine, number>>>();
  await Promise.all(days.map(async (d) => {
    const s = serialOf(d);
    if (s === null || !recorded.has(s)) return;
    const m = runs.has(s) ? await runs.get(s) : { TR: 0, LV: 0, MB: 0 };
    if (m) made.set(d, m);
  }));
  return trendOf({ days, recorded, made, targets: rep.inp.settings.targets, offDays: String(rep.inp.settings.offDays ?? "") });
}

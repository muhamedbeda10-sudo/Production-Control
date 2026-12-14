import "server-only";
import { serialOf } from "@/lib/domain/dates";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { dashView } from "@/lib/tracking/dashboard";
import { recordedLines, trendDays, trendOf, type TrendLine } from "@/lib/tracking/dashboardTrend";
import { engineTracker, recordedDays, reportFor } from "./tracking";

// The Dashboard's last 7 days (#782): the whole-day runs of the window's recorded days (the screens' own run cache; the
// newest days are kept warm) read into lib/tracking/dashboardTrend.ts. A day whose only record is a "No production"
// tick has no production row at all, so no run: its units made are 0, as recorded.

/** The 7 days ending on `day` (ISO) per line; null when no inputs are loaded. */
export async function dashboardTrendOf(day: string): Promise<TrendLine[] | null> {
  const [serials, t, rep] = await Promise.all([recordedDays(), engineTracker(), reportFor(day, "full")]);
  if (!serials || !t || !rep) return null;
  const days = trendDays(day);
  const recorded = recordedLines(t.log, t.checks, rep.inp.zero, rep.inp.settings.depts);
  const made = new Map<string, Partial<Record<ProductLine, number>>>();
  for (const d of days) {
    const s = serialOf(d);
    if (s === null || !recorded.has(s)) continue;
    if (!serials.includes(s)) { made.set(d, { TR: 0, LV: 0, MB: 0 }); continue; }
    const r = await reportFor(d, "full"); // one at a time: a run holds the server about half a second
    if (r?.rd !== s) continue;
    made.set(d, Object.fromEntries(dashView(r.out, null).lines.map((l) => [screenLineOf(l.key), l.madeToday])));
  }
  return trendOf({ days, recorded, made, targets: rep.inp.settings.targets, offDays: String(rep.inp.settings.offDays ?? "") });
}

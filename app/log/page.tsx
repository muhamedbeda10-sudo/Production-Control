import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { logView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { ViewTabs } from "@/components/ViewTabs";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { DAY_STEPS } from "@/lib/tracking/dashboard";
import { RecordingLog } from "@/components/RecordingLog";
import { timed } from "@/lib/server/timing";
import { getShiftHours } from "@/lib/server/data";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";

export const metadata = { title: "Log — ATC" };
export const dynamic = "force-dynamic";

// The Log (H4): a day's (or a period's, #455) recordings — production and attendance, the papers they came from, who and when — with the
// Day summary, and fix / void for whoever records papers. It replaces the old Daily log's Entries screen (D210), on the
// engine's own inputs (TrackRow).
export default async function LogPage({ searchParams }: { searchParams: Promise<{ day?: string; from?: string; to?: string; output?: string }> }) {
  await guardTab("/log");
  const user = await getCurrentUser();
  const sp = await searchParams;
  // one day (?day=, the links of the Dashboard and Shifts) or a period (?from=&to=, the date filter, #455)
  const iso = (v?: string) => (v && parseISODate(v) ? v : null);
  const period = iso(sp.from) && iso(sp.to) && sp.from! <= sp.to! ? [sp.from!, sp.to!] as const : null;
  const output = DAY_STEPS.find(([stage]) => stage === sp.output)?.[0];
  const [view, hrs] = await Promise.all([timed("log", () => (period ? logView(period[0], period[1]) : logView(iso(sp.day), iso(sp.day), output))), getShiftHours()]);
  const today = factoryDayISO(new Date());
  return (
    <div className="space-y-3">
      <PageHead title="Log" sub="Everything recorded, day by day: the papers, the production and the attendance" />
      {view ? (
        <RecordingLog from={view.from} to={view.to} today={today} days={view.days} entries={view.entries} att={view.att} extra={view.extra} stops={view.stops} files={view.files} texts={view.texts} counted={view.counted} reviewed={view.reviewed} hrs={hrs} canFix={!!user && userCan(user, "papers.fix")} canRecord={!!user && userCan(user, "papers.record")} />
      ) : (
        <><ViewTabs faces={ENTRY_FACES.log} label="Log" /><p className="text-muted">Nothing is recorded yet.</p></>
      )}
    </div>
  );
}

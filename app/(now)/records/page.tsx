import { redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { DayBar } from "@/components/flow/DayBar";
import { TopCounts } from "@/components/flow/TopCounts";
import { FloorRecords } from "@/components/flow/FloorRecords";
import { RecordsView } from "@/components/flow/RecordsView";
import { EmptyState } from "@/components/primitives";
import { parseISODate } from "@/lib/domain/dates";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { logTabCounts, logView } from "@/lib/server/tracking";
import { DAY_STEPS } from "@/lib/tracking/dashboard";

export const metadata = { title: "Records — ATC" };
export const dynamic = "force-dynamic";

type Query = { view?: string; day?: string; shift?: string; from?: string; to?: string; output?: string; sec?: string; rec?: string; paper?: string };

/** Records (#1257, ADR 0130): what the papers of a day recorded: Production (a day or a period), Attendance and Stops. */
export default async function RecordsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams, floor = sp.view === "attendance" || sp.view === "stops" || sp.view === "downtime";
  await guardTab(floor ? "/shifts" : "/records");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (floor) {
    const d = await pageDay(sp);
    return <div className="fl-page fl-page-tight"><DayBar d={d} /><TopCounts d={d} /><FloorRecords sp={sp} d={d} me={user} /></div>;
  }
  // one day, or a period (?from=&to=, #455)
  const iso = (v?: string) => (v && parseISODate(v) ? v : null);
  const period = iso(sp.from) && iso(sp.to) && sp.from! < sp.to! ? [sp.from!, sp.to!] as const : null;
  const d = await pageDay(period ? { ...sp, day: period[1] } : { ...sp, day: sp.day ?? sp.from });
  const output = DAY_STEPS.find(([stage]) => stage === sp.output)?.[0];
  const view = await timed("records", () => (period ? logView(period[0], period[1]) : logView(d.day, d.day, output)));
  if (!view) return <div className="fl-page"><DayBar d={d} /><TopCounts d={d} /><EmptyState icon={ClipboardList} title="Nothing is recorded yet" hint="The papers show here once they are recorded." /></div>;
  return <>
    <TopCounts d={d} />
    <RecordsView d={d} from={view.from} to={view.to} entries={view.entries} att={view.att} extra={view.extra} files={view.files} texts={view.texts} counted={view.counted} reviewed={view.reviewed} grid={view.grid}
      tabs={await logTabCounts(view.from, view.to, view.to)} canFix={userCan(user, "papers.fix")} canRecord={userCan(user, "papers.record")} canAccept={userCan(user, "quality.accept")} />
  </>;
}

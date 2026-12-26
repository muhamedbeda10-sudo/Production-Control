import { redirect } from "next/navigation";
import { DayShift } from "@/components/pages/DayShift";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Page, PageHead } from "@/components/pages/kit";
import { AttendanceView, MachinesView, OutsideView, PapersView, StopsView } from "@/components/pages/records/LazyViews";
import { RowsView } from "@/components/pages/records/RowsView";
import type { RecordsTab, TabCounts } from "@/components/pages/records/RecordsViews";
import { addDaysISO, daysBetweenISO } from "@/lib/domain/dateSlicer";
import { parseISODate } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { shiftPermKey } from "@/lib/domain/permissions";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { attendanceFeed, countsOf, machineFeed, noProductionFeed, photosFeed, recordsFeed, stopsFeed } from "@/lib/server/recordsPage";
import { timed } from "@/lib/server/timing";
import { DAY_STEPS } from "@/lib/tracking/dashboard";

export const metadata = { title: "Records — ATC" };
export const dynamic = "force-dynamic";

/** The longest period of stops: each of its days is a read. */
const MOST_DAYS = 31;
type Query = Partial<Record<"view" | "day" | "shift" | "from" | "to" | "output" | "q" | "cell" | "kind" | "paper" | "span", string>>;
const VIEWS: Record<string, RecordsTab> = { look: "look", rows: "rows", papers: "papers", machines: "machines", outside: "outside", attendance: "attendance", stops: "stops", downtime: "stops" };

/** Records, built anew (#1287, ADR 0134): what of the day's papers asks for an answer, every row, each paper and where its
 *  pieces went, the machines against their usual day, the work outside the plan, the attendance and the stops. */
export default async function NewRecordsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams, narrowed = sp.output || sp.q || sp.from || sp.cell || sp.kind;
  const view = VIEWS[sp.view ?? ""] ?? (narrowed ? "rows" : "look"), floor = view === "attendance" || view === "stops";
  await guardTab(floor ? "/shifts" : "/records");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user), may = { papers: !hidden.has("/records"), floor: !hidden.has("/shifts") };
  const can = { canFix: userCan(user, "papers.fix"), canRecord: userCan(user, "papers.record"), canAccept: userCan(user, "quality.accept") };
  // one day, or a period of them for the rows and the stops (?from=&to=, #455, #1320)
  const iso = (v?: string) => (v && parseISODate(v) ? v : null), from = iso(sp.from), to = iso(sp.to), asked = (view === "rows" || view === "stops") && from && to && from < to && (view === "rows" || daysBetweenISO(from, to) < MOST_DAYS) ? { from, to } : null;
  const d = await pageDay({ ...sp, day: asked?.to ?? sp.day ?? (view === "rows" || view === "stops" ? sp.from : undefined) });
  // stops that have not come yet are no period: the page's own day stands
  const period = asked && (view === "rows" || asked.from <= d.day) ? asked : null;
  const top = <><DayShift d={d} /><NewCounts d={d} /></>;
  const output = view === "rows" && !period ? DAY_STEPS.find(([stage]) => stage === sp.output)?.[0] : undefined;
  const feed = await timed("new.records", () => (view === "stops" ? recordsFeed(d.day, d.day) : recordsFeed(period?.from ?? d.day, period?.to ?? d.day, output)));
  if (!feed) return <>{top}<Page><PageHead title="Records" /><Empty title="Nothing is recorded yet">The papers show here once they are recorded.</Empty></Page></>;
  // another day or period opens clean: what was open, picked and typed belongs to the one before
  const on = `${view}|${feed.from}|${feed.to}`, counts: TabCounts = countsOf(feed, d.shift);

  if (view === "attendance") {
    const att = await timed("new.records.attendance", () => attendanceFeed(d.day, user));
    return <>{top}<AttendanceView key={on} d={d} feed={att} counts={counts} papers={may.papers} shots={await photosFeed([...att.rows.map((a) => a.recording), Number(sp.paper) || null])} byPaper={feed.tabs.byPaper} canFix={can.canFix} canRecord={can.canRecord} /></>;
  }
  if (view === "stops") {
    const span = period ? "period" : sp.span === "7" ? 7 : sp.span === "30" ? 30 : 1, since = span === "period" ? period!.from : addDaysISO(d.day, 1 - span), data = await timed("new.records.stops", () => stopsFeed(since, d.day));
    return <>{top}<StopsView key={on} d={d} data={data} span={span} since={since} counts={period ? { ...counts, stops: data.rows.length } : counts} papers={may.papers} shots={await photosFeed([...data.rows.map((r) => r.recording ?? null), Number(sp.paper) || null])} byPaper={feed.tabs.byPaper} canFix={can.canFix} editable={ROSTER_DEPTS.filter((x) => hasPerm(user, shiftPermKey(x)))} /></>;
  }
  const props = { d, feed, counts, ...can, floor: may.floor };
  if (view === "machines") return <>{top}<MachinesView key={on} d={d} rows={await timed("new.records.machines", () => machineFeed(d.day, may.floor))} counts={counts} floor={may.floor} /></>;
  if (view === "papers") return <>{top}<PapersView key={on} {...props} noProduction={await noProductionFeed(d.day, user)} /></>;
  if (view === "outside") return <>{top}<OutsideView key={on} {...props} /></>;
  return <>{top}<RowsView key={on} {...props} view={view} mapLines={PRODUCT_LINES.filter((l) => userCan(user, "partsMap.edit", l))} /></>;
}

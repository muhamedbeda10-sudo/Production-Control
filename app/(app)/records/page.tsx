import { opened } from "@/components/pages/opened";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Page, PageHead } from "@/components/pages/kit";
import { AttendanceView, DayTreePage, PapersView, RowsView, StopsView } from "@/components/pages/records/LazyViews";
import type { RecordsTab, TabCounts } from "@/components/pages/records/RecordsViews";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { parseISODate } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { ROWS_VIEW_COOKIE } from "@/lib/domain/opened";
import { shiftPermKey } from "@/lib/domain/permissions";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { attendanceFeed, countsOf, noProductionFeed, photosFeed, recordsFeed, stopsFeed } from "@/lib/server/recordsPage";
import { timed } from "@/lib/server/timing";
import { DAY_STEPS } from "@/lib/tracking/dashboard";

export const metadata = { title: "Records — ATC" };
export const dynamic = "force-dynamic";

type Query = Partial<Record<"view" | "day" | "shift" | "from" | "to" | "output" | "q" | "cell" | "kind" | "paper" | "span" | "row" | "stage" | "show" | "as", string>>;
const VIEWS: Record<string, Exclude<RecordsTab, "machines" | "outside">> = { look: "look", rows: "rows", papers: "papers", attendance: "attendance", stops: "stops", downtime: "stops" };

/** Records, built anew (#1287, ADR 0134): what of the day's papers asks for an answer, every row, each paper and where its
 *  pieces went, the attendance and the stops. The parts "All rows" and "People and stops" of Today (#1326). */
export default function NewRecordsPage(props: { searchParams: Promise<Query> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  // the machines and the work on no order stand on Today itself (#1326)
  if (sp.view === "machines" || sp.view === "outside") {
    const on = new URLSearchParams(sp.view === "outside" ? { view: "outside" } : {});
    for (const k of ["day", "shift", ...(sp.view === "outside" ? ["kind"] as const : [])] as const) { const v = sp[k]; if (typeof v === "string") on.set(k, v); }
    redirect(on.size ? `/today?${on}` : "/today");
  }
  const narrowed = sp.output || sp.q || sp.from || sp.cell || sp.kind;
  const view = VIEWS[sp.view ?? ""] ?? (narrowed ? "rows" : "look"), floor = view === "attendance" || view === "stops";
  await guardTab(floor ? "/shifts" : "/records");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user), may = { papers: !hidden.has("/records"), floor: !hidden.has("/shifts") };
  const can = { canFix: userCan(user, "papers.fix"), canRecord: userCan(user, "papers.record"), canAccept: userCan(user, "quality.accept") };
  // one day, or a period of them for the rows alone (?from=&to=, #455)
  const iso = (v?: string) => (v && parseISODate(v) ? v : null), from = iso(sp.from), to = iso(sp.to), period = view === "rows" && from && to && from < to ? { from, to } : null;
  const d = await pageDay({ ...sp, day: period?.to ?? sp.day ?? (view === "rows" ? sp.from : undefined) });
  const top = <><DayPick d={d} /><NewCounts d={d} /></>;
  // the day opens on its drawing, by BoM (#1398, #1400); what is asked for by name, and a period, is read in the table
  const named = narrowed || sp.paper || sp.row || sp.stage || sp.show;
  if (view === "rows" && !period && (sp.as ? sp.as === "bom" : !named && (await cookies()).get(ROWS_VIEW_COOKIE)?.value !== "table")) return <>{top}<DayTreePage d={d} floor={may.floor} /></>;
  const output = view === "rows" && !period ? DAY_STEPS.find(([stage]) => stage === sp.output)?.[0] : undefined;
  const feed = await timed("new.records", () => recordsFeed(period?.from ?? d.day, period?.to ?? d.day, output));
  if (!feed) return <>{top}<Page><PageHead title="Records" /><Empty title="Nothing is recorded yet">The papers show here once they are recorded.</Empty></Page></>;
  // another day or period opens clean: what was open, picked and typed belongs to the one before
  const on = `${view}|${feed.from}|${feed.to}`, counts: TabCounts = countsOf(feed, d.shift);

  if (view === "attendance") {
    const att = await timed("new.records.attendance", () => attendanceFeed(d.day, user));
    return <>{top}<AttendanceView key={on} d={d} feed={att} papers={may.papers} shots={await photosFeed([...att.rows.map((a) => a.recording), Number(sp.paper) || null])} byPaper={feed.tabs.byPaper} canFix={can.canFix} canRecord={can.canRecord} /></>;
  }
  if (view === "stops") {
    const span = sp.span === "7" ? 7 : sp.span === "30" ? 30 : 1, data = await timed("new.records.stops", () => stopsFeed(addDaysISO(d.day, 1 - span), d.day));
    return <>{top}<StopsView key={on} d={d} data={data} span={span} papers={may.papers} shots={await photosFeed([...data.rows.map((r) => r.recording ?? null), Number(sp.paper) || null])} byPaper={feed.tabs.byPaper} canFix={can.canFix} editable={ROSTER_DEPTS.filter((x) => hasPerm(user, shiftPermKey(x)))} /></>;
  }
  const props = { d, feed, counts, ...can, floor: may.floor };
  if (view === "papers") return <>{top}<PapersView key={on} {...props} noProduction={await noProductionFeed(d.day, user)} /></>;
  return <>{top}<RowsView key={on} {...props} view={view} mapLines={PRODUCT_LINES.filter((l) => userCan(user, "partsMap.edit", l))} /></>;
}

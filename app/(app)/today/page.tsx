import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Page, PageHead } from "@/components/pages/kit";
import { OutsidePage } from "@/components/pages/today/LazyOutside";
import type { OutsideSpan } from "@/components/pages/today/OutsidePage";
import { TodayPage } from "@/components/pages/today/TodayPage";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { canSeePath } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { soonEnough } from "@/lib/server/soonEnough";
import { timed } from "@/lib/server/timing";
import { dayGlance } from "@/lib/server/dayGlance";
import { outsideFeed, todayPage } from "@/lib/server/todayPage";

export const metadata = { title: "Today — ATC" };
export const dynamic = "force-dynamic";

/** Today (#1326, ADR 0141): is the day recorded right, and what did each machine make; `?view=outside` = the work on no order. */
export default function NewTodayPage(props: { searchParams: Promise<{ day?: string; shift?: string; view?: string; span?: string }> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; view?: string; span?: string }> }) {
  const sp = await searchParams, outside = sp.view === "outside";
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user), may = { records: canSeePath(hidden, "/records"), floor: canSeePath(hidden, "/shifts") };
  // the machines are the records' own: who sees the records sees them
  await guardTab(outside || may.records ? "/records" : "/today");
  const d = await pageDay(sp);
  const top = <><DayPick d={d} /><NewCounts d={d} /></>;
  if (outside) {
    const span: OutsideSpan = sp.span === "week" || sp.span === "month" ? sp.span : "day", from = span === "day" ? d.day : span === "week" ? addDaysISO(d.day, -6) : `${d.day.slice(0, 7)}-01`;
    const rows = await timed("new.today.outside", () => outsideFeed(from, d.day));
    return <>{top}<OutsidePage key={`${d.day}|${span}`} d={d} rows={rows} from={from} span={span} floor={may.floor} canFix={userCan(user, "papers.fix")} /></>;
  }
  const lines = PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l)), glance = may.records && lines.length ? dayGlance(d.day, lines) : Promise.resolve(null);
  const [page, soon] = await Promise.all([timed("new.today", () => todayPage(d, { lines, ...may })), soonEnough(glance.then((is) => ({ is }), () => null))]);
  return <>{top}{page ? <TodayPage key={`${d.day}|${d.shift}`} page={page} glance={soon ?? glance} d={d} canAnswer={userCan(user, "quality.accept")} {...may} /> : <Page><PageHead title="Today" /><Empty title="No tracking data yet">The figures show once the plans and papers are in.</Empty></Page>}</>;
}

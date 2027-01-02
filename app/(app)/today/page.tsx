import { opened, ready } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Loading, Page, PageHead } from "@/components/pages/kit";
import { FactoryPage, MachinesPage, OutsidePage, RecordAsks, ThingsNow } from "@/components/pages/today/LazyViews";
import type { OutsideSpan } from "@/components/pages/today/OutsidePage";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { canSeePath } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { factoryDay, toComplete } from "@/lib/server/factoryDay";
import { pageDay } from "@/lib/server/pageDay";
import { dayThings } from "@/lib/server/threeThings";
import { timed } from "@/lib/server/timing";
import { outsideFeed, todayPage } from "@/lib/server/todayPage";

export const metadata = { title: "Today — ATC" };
export const dynamic = "force-dynamic";

type Asked = { day?: string; shift?: string; view?: string; span?: string; open?: string };
/** Today opens on the factory (#1462): each line against its target, and what to do now. `?view=machines` = is the day
 *  recorded right and what did each machine make (#1326, ADR 0141); `?view=outside` = the work on no order. */
export default function NewTodayPage(props: { searchParams: Promise<Asked> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<Asked> }) {
  const sp = await searchParams, outside = sp.view === "outside";
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user), may = { records: canSeePath(hidden, "/records"), floor: canSeePath(hidden, "/shifts") };
  // the machines are the records' own: who sees the records sees them
  await guardTab(outside || may.records ? "/records" : "/today");
  const d = await pageDay(sp), lines = PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l));
  const top = <><DayPick d={d} /><NewCounts d={d} /></>, none = <>{top}<Page><PageHead title="Today" /><Empty title="No tracking data yet">The figures show once the plans and papers are in.</Empty></Page></>;
  if (outside) {
    const span: OutsideSpan = sp.span === "week" || sp.span === "month" ? sp.span : "day", from = span === "day" ? d.day : span === "week" ? addDaysISO(d.day, -6) : `${d.day.slice(0, 7)}-01`;
    const rows = await timed("new.today.outside", () => outsideFeed(from, d.day));
    return <>{top}<OutsidePage key={`${d.day}|${span}`} d={d} rows={rows} from={from} span={span} floor={may.floor} canFix={userCan(user, "papers.fix")} /></>;
  }
  const factory = sp.view !== "machines" && lines.length > 0;
  // an address of a machine is the machines'; the factory counts the whole day, so a shift does not stay on its links
  if (factory && (sp.open || (sp.shift && sp.shift !== "full"))) {
    const q = new URLSearchParams(Object.entries(sp).filter((x): x is [string, string] => typeof x[1] === "string" && x[0] !== "view" && (!!sp.open || x[0] !== "shift")));
    if (sp.open) q.set("view", "machines");
    redirect(q.size ? `/today?${q}` : "/today");
  }
  if (!factory) {
    const feed = await timed("new.today", () => todayPage(d, { lines, ...may }));
    return feed ? <>{top}<MachinesPage key={`${d.day}|${d.shift}`} page={feed} d={d} canAnswer={userCan(user, "quality.accept")} {...may} /></> : none;
  }
  const things = ready(Things({ d, lines }), <section className="tile"><Loading rows={5} label="Reading what to do now" /></section>), complete = may.records ? ready(Complete({ d, floor: may.floor }), <section className="tile"><Loading rows={4} label="Reading the day's record" /></section>) : null;
  const feed = await timed("new.factory", () => factoryDay(d.day, lines));
  return feed ? <>{top}<FactoryPage key={d.day} lines={feed} d={d} {...may} things={await things} complete={await complete} /></> : none;
}
async function Things({ d, lines }: { d: PageDay; lines: readonly ProductLine[] }) { return <ThingsNow of={await timed("new.factory.things", () => dayThings(d.day, lines))} d={d} />; }
async function Complete({ d, floor }: { d: PageDay; floor: boolean }) { return <RecordAsks of={await timed("new.factory.record", () => toComplete(d.day, floor))} day={formatDayShort(d.day)} floor={floor} />; }

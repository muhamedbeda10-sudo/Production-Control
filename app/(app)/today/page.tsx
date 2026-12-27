import { DayShift } from "@/components/pages/DayShift";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Page, PageHead } from "@/components/pages/kit";
import { TodayPage } from "@/components/pages/today/TodayPage";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { canSeePath } from "@/lib/domain/tabs";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { todayPage } from "@/lib/server/todayPage";

export const metadata = { title: "Today — ATC" };
export const dynamic = "force-dynamic";

/** Today, built anew (#1288, ADR 0134): what to decide first over the three lines, the day's steps, the lines by type. */
export default async function NewTodayPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  await guardTab("/today");
  const d = await pageDay(await searchParams), hidden = hiddenTabsOf(await getCurrentUser());
  const page = await timed("new.today", () => todayPage(d, { lines: PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l)), records: canSeePath(hidden, "/records"), floor: canSeePath(hidden, "/shifts") }));
  return (
    <>
      <DayShift d={d} /><NewCounts d={d} />
      {page ? <TodayPage key={`${d.day}|${d.shift}`} page={page} d={d} /> : <Page><PageHead title="Today" /><Empty title="No tracking data yet">The figures show once the plans and papers are in.</Empty></Page>}
    </>
  );
}

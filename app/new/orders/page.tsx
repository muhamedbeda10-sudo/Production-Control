import { DayShift } from "@/components/new/DayShift";
import { NewCounts } from "@/components/new/NewCounts";
import { StationList } from "@/components/new/StationList";
import { Empty, PageHead, Page } from "@/components/new/kit";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { ordersByStation } from "@/lib/server/ordersByStation";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

/** Orders, built anew (ADR 0134): what each station can take now, the latest order first, and one reason written for
 *  several late orders at once. */
export default async function NewOrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  const line = await getActiveLine(), d = await pageDay(await searchParams);
  await guardTab("/new/orders", line);
  const [user, feed] = await Promise.all([getCurrentUser(), timed("new.orders", () => ordersByStation(line, d.day))]);
  const delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered;
  return (
    <>
      <DayShift d={d} /><NewCounts d={d} />
      {feed ? (
        <StationList list={delivered ? feed.list : { ...feed.list, stations: feed.list.stations.filter((s) => s.station !== "Delivered"), rows: feed.list.rows.filter((r) => r.station !== "Delivered") }}
          d={d} mtrTo={line === "TR" ? feed.mtrTo : null} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} />
      ) : <Page><PageHead title="Orders" /><Empty title="No tracking data yet">The orders show once the plans are in.</Empty></Page>}
    </>
  );
}

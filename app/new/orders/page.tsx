import { DayShift } from "@/components/new/DayShift";
import { DelayRecord } from "@/components/new/DelayRecord";
import { NewCounts } from "@/components/new/NewCounts";
import { OrderList } from "@/components/new/OrderList";
import { StationList } from "@/components/new/StationList";
import { Empty, PageHead, Page } from "@/components/new/kit";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { delaysView } from "@/lib/server/delays";
import { getActiveLine } from "@/lib/server/line";
import { ordersByOrder, ordersByStation } from "@/lib/server/ordersByStation";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

const NOTHING = <Page><PageHead title="Orders" /><Empty title="No tracking data yet">The orders show once the plans are in.</Empty></Page>;

/** Orders, built anew (ADR 0134): what each station can take now, the latest order first, and one reason written for
 *  several late orders at once; `?view=order` an order a row, `?view=delays` every delay ever noted, the finished orders' too. */
export default async function NewOrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; view?: string; closed?: string }> }) {
  const line = await getActiveLine(), sp = await searchParams, d = await pageDay(sp);
  if (sp.view === "delays") {
    await guardTab("/orders/delays");
    const record = await timed("new.delays", () => delaysView());
    return <><DayShift d={d} /><NewCounts d={d} /><DelayRecord rows={record.rows} asOf={record.day} d={d} line={line} /></>;
  }
  await guardTab("/new/orders", line);
  if (sp.view === "order") {
    const user = await getCurrentUser(), delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered, withClosed = sp.closed === "1";
    const feed = await timed("new.orders.order", () => ordersByOrder(line, d.day, { withClosed, delivered }));
    return (
      <>
        <DayShift d={d} /><NewCounts d={d} />
        {feed ? <OrderList {...feed} d={d} hasClosed={withClosed} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} /> : NOTHING}
      </>
    );
  }
  const [user, feed] = await Promise.all([getCurrentUser(), timed("new.orders", () => ordersByStation(line, d.day))]);
  const delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered;
  return (
    <>
      <DayShift d={d} /><NewCounts d={d} />
      {feed ? (
        <StationList list={delivered ? feed.list : { ...feed.list, stations: feed.list.stations.filter((s) => s.station !== "Delivered"), rows: feed.list.rows.filter((r) => r.station !== "Delivered") }}
          d={d} mtrTo={line === "TR" ? feed.mtrTo : null} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} />
      ) : NOTHING}
    </>
  );
}

import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { DayPick } from "@/components/pages/DayPick";
import { NewCounts } from "@/components/pages/NewCounts";
import { AskedPage, DelayRecord, FinishedPage, OrderList, StationList, WorkingPage } from "@/components/pages/OrdersLazyViews";
import { CallsPage } from "@/components/pages/orders/CallsPage";
import { HandoverPart } from "./handover";
import { Empty, PageHead, Page } from "@/components/pages/kit";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { ordersAddress } from "@/lib/domain/links";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { deptAsks, nextWorkDay } from "@/lib/server/deptAsks";
import { delaysView } from "@/lib/server/delays";
import { handoverFeed } from "@/lib/server/handoverPage";
import { getActiveLine } from "@/lib/server/line";
import { ordersByOrder, ordersByStation } from "@/lib/server/ordersByStation";
import { finishedOrders, workingOn } from "@/lib/server/ordersNow";
import { ordersToCall } from "@/lib/server/ordersToCall";
import { pageDay } from "@/lib/server/pageDay";
import { weekOrders } from "@/lib/server/planViews";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

const NOTHING = <Page><PageHead title="Orders" /><Empty title="No tracking data yet">The orders show once the plans are in.</Empty></Page>;

/** The lists that are one line's. */
const VIEWS = ["order", "station"];

/** Orders (ADR 0141): which orders to push and who to call, over the lines together; `?view=now` the orders the day's
 *  papers worked on, `?view=finished` those with every unit made, `?view=asked` what the departments were asked for. Its other lists: `?view=order` every
 *  order of a line in one table, `?view=station` what a station can take now, `?view=handover` what Area 2 has to take and
 *  the closing, `?view=delays` every delay ever noted, the finished orders' too. The plans and the week are /plans. */
export default function NewOrdersPage(props: { searchParams: Promise<{ day?: string; shift?: string; view?: string; closed?: string; plan?: string; [word: string]: string | undefined }> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; view?: string; closed?: string; plan?: string; [word: string]: string | undefined }> }) {
  const sp = await searchParams, now = ordersAddress(sp);
  if (now) redirect(now);
  if (sp.view === "handover") return <HandoverPart sp={sp} />;
  const line = await getActiveLine(), d = await pageDay(sp);
  if (sp.view === "delays") {
    await guardTab("/orders/delays");
    const [record, user] = await Promise.all([timed("new.delays", () => delaysView()), getCurrentUser()]);
    return <><DayPick d={d} /><NewCounts d={d} /><DelayRecord rows={record.rows} asOf={record.day} d={d} canNote={!!user && userCan(user, "report.delays") && d.day === record.day} /></>;
  }
  if (!VIEWS.includes(sp.view ?? "")) {
    const user = await getCurrentUser(), hidden = hiddenTabsOf(user), lines = PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l));
    if (!lines.length) await guardTab("/orders", line);
    const closes = canSeePath(hidden, "/handover");
    if (sp.view === "now") {
      const now = await timed("new.orders.now", () => workingOn(d.day, lines, d.shift));
      return <><DayPick d={d} /><NewCounts d={d} />{now ? <WorkingPage feed={now} lines={lines} d={d} /> : NOTHING}</>;
    }
    if (sp.view === "asked") {
      const [asks, next] = await timed("new.orders.asked", () => Promise.all([deptAsks(), nextWorkDay()]));
      return <><DayPick d={d} today /><NewCounts d={d} /><AskedPage asks={{ ...asks, rows: asks.rows.filter((r) => lines.includes(r.line)) }} next={next} d={d} lines={lines} canAsk={!!user && userCan(user, "orders.ask")} /></>;
    }
    if (sp.view === "finished") {
      const finished = await timed("new.orders.finished", () => finishedOrders(d.day, lines));
      return <><DayPick d={d} /><NewCounts d={d} />{finished ? <FinishedPage feed={finished} lines={lines} d={d} closes={closes} /> : NOTHING}</>;
    }
    const [calls, handover] = await Promise.all([timed("new.calls", () => ordersToCall(d.day, lines)), closes ? timed("new.handover", () => handoverFeed(d.day)) : null]);
    return (
      <>
        <DayPick d={d} /><NewCounts d={d} />
        {calls ? <CallsPage feed={calls.feed} later={calls.later} lines={lines} d={d} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)}
          handover={handover && { painted: handover.painted, mtrTo: handover.mtrTo, counts: handover.counts, mtr: canSeePath(hidden, "/records") }} /> : NOTHING}
      </>
    );
  }
  await guardTab("/orders", line);
  if (sp.view === "order") {
    const user = await getCurrentUser(), delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered, withClosed = sp.closed === "1";
    const reading = line === "TR" ? timed("new.orders.week", () => weekOrders(d.day)) : Promise.resolve(null);
    const [feed, week] = await Promise.all([timed("new.orders.order", () => ordersByOrder(line, d.day, { withClosed, delivered, week: reading })), reading]);
    return (
      <>
        <DayPick d={d} /><NewCounts d={d} />
        {feed ? <OrderList {...feed} weekNo={week?.week ?? null} d={d} hasClosed={withClosed} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} /> : NOTHING}
      </>
    );
  }
  // what one station can take now
  const [user, feed] = await Promise.all([getCurrentUser(), timed("new.orders", () => ordersByStation(line, d.day))]);
  const delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered;
  return (
    <>
      <DayPick d={d} /><NewCounts d={d} />
      {feed ? (
        <StationList list={delivered ? feed.list : { ...feed.list, stations: feed.list.stations.filter((s) => s.station !== "Delivered"), rows: feed.list.rows.filter((r) => r.station !== "Delivered") }}
          d={d} mtrTo={line === "TR" ? feed.mtrTo : null} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} canAsk={!!user && userCan(user, "orders.ask", line)} />
      ) : NOTHING}
    </>
  );
}

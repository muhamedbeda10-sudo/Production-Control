import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DayShift } from "@/components/pages/DayShift";
import { DelayRecord } from "@/components/pages/DelayRecord";
import { NewCounts } from "@/components/pages/NewCounts";
import { OrderList } from "@/components/pages/OrderList";
import { EndedAt, WeekView } from "@/components/pages/WeekView";
import { PlansView, WeekPlans } from "@/components/pages/PlansView";
import { CallsPage } from "@/components/pages/orders/CallsPage";
import { StationList } from "@/components/pages/StationList";
import { HandoverPart } from "./handover";
import { Empty, Loading, PageHead, Page } from "@/components/pages/kit";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { ordersAddress } from "@/lib/domain/links";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { delaysView } from "@/lib/server/delays";
import { handoverFeed } from "@/lib/server/handoverPage";
import { getActiveLine } from "@/lib/server/line";
import { ordersByOrder, ordersByStation } from "@/lib/server/ordersByStation";
import { ordersToCall } from "@/lib/server/ordersToCall";
import { pageDay } from "@/lib/server/pageDay";
import { monthPlans, weekOrders, weekPlan, weekPlans } from "@/lib/server/planViews";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

const NOTHING = <Page><PageHead title="Orders" /><Empty title="No tracking data yet">The orders show once the plans are in.</Empty></Page>;

/** The lists that are one line's. */
const VIEWS = ["order", "station", "plans"];

/** Orders (ADR 0141): which orders to push and who to call, over the lines together. Its other lists: `?view=order` every
 *  order of a line in one table, `?view=station` what a station can take now, `?view=handover` what Area 2 has to take and
 *  the closing, `?view=week` one week's promises by oven day (the transformers' alone), `?view=plans` the month and week
 *  plans and what happened to them, `?view=delays` every delay ever noted, the finished orders' too. */
export default async function NewOrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; view?: string; closed?: string; plan?: string; [word: string]: string | undefined }> }) {
  const sp = await searchParams, now = ordersAddress(sp);
  if (now) redirect(now);
  if (sp.view === "handover") return <HandoverPart sp={sp} />;
  const line = await getActiveLine(), d = await pageDay(sp);
  if (sp.view === "delays") {
    await guardTab("/orders/delays");
    const [record, user] = await Promise.all([timed("new.delays", () => delaysView()), getCurrentUser()]);
    return <><DayShift d={d} /><NewCounts d={d} /><DelayRecord rows={record.rows} asOf={record.day} d={d} line={line} canNote={!!user && userCan(user, "report.delays") && d.day === record.day} /></>;
  }
  if (sp.view === "week") {
    await guardTab("/orders", "TR");
    const user = await getCurrentUser(), delivered = trackerPartsSeen(hiddenTabsOf(user), "TR").delivered;
    const feed = await timed("new.week", () => weekPlan(Number(sp.plan) || null, d.day));
    return (
      <><DayShift d={d} /><NewCounts d={d} />
        {feed ? <WeekView key={feed.plan.planNo} {...feed} d={d} line={line} seeDelivered={delivered}><Suspense><Ended day={d.day} week={feed.plan.planNo!} /></Suspense></WeekView>
          : <Page><PageHead title="Weekly plan" /><Empty title="No weekly plan yet">It shows once a weekly sheet is in.</Empty></Page>}</>
    );
  }
  if (!VIEWS.includes(sp.view ?? "")) {
    const user = await getCurrentUser(), hidden = hiddenTabsOf(user), lines = PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l));
    if (!lines.length) await guardTab("/orders", line);
    const closes = canSeePath(hidden, "/handover");
    const [calls, handover] = await Promise.all([timed("new.calls", () => ordersToCall(d.day, lines)), closes ? timed("new.handover", () => handoverFeed(d.day)) : null]);
    return (
      <>
        <DayShift d={d} shift={false} /><NewCounts d={d} />
        {calls ? <CallsPage feed={calls.feed} later={calls.later} lines={lines} d={d} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)}
          record={canSeePath(hidden, "/orders/delays")} handover={handover && { painted: handover.painted, mtrTo: handover.mtrTo, counts: handover.counts, mtr: canSeePath(hidden, "/records") }} /> : NOTHING}
      </>
    );
  }
  await guardTab("/orders", line);
  if (sp.view === "plans") {
    const plans = await timed("new.plans", () => monthPlans(d.day)), hidden = hiddenTabsOf(await getCurrentUser()), sees = (l: ProductLine) => canSeePath(hidden, "/orders", l);
    return <><DayShift d={d} /><NewCounts d={d} />{plans ? <PlansView plans={plans.filter((p) => sees(p.line))} d={d} line={line}>{sees("TR") && <Suspense fallback={<Loading />}><Weeks day={d.day} /></Suspense>}</PlansView> : NOTHING}</>;
  }
  if (sp.view === "order") {
    const user = await getCurrentUser(), delivered = trackerPartsSeen(hiddenTabsOf(user), line).delivered, withClosed = sp.closed === "1";
    const reading = line === "TR" ? timed("new.orders.week", () => weekOrders(d.day)) : Promise.resolve(null);
    const [feed, week] = await Promise.all([timed("new.orders.order", () => ordersByOrder(line, d.day, { withClosed, delivered, week: reading })), reading]);
    return (
      <>
        <DayShift d={d} /><NewCounts d={d} />
        {feed ? <OrderList {...feed} weekNo={week?.week ?? null} d={d} hasClosed={withClosed} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)} /> : NOTHING}
      </>
    );
  }
  // what one station can take now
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

/** The week plans come in after the month plans: a week that is over is read on its own last day's run. */
async function Weeks({ day }: { day: string }) {
  return <WeekPlans weeks={await timed("new.plans.weeks", () => weekPlans(day))} />;
}

/** What the weeks before the one on the page ended at, after the page itself for the same reason. */
async function Ended({ day, week }: { day: string; week: number }) {
  return <EndedAt weeks={(await timed("new.plans.weeks", () => weekPlans(day))).filter((w) => w.replacedBy !== null && w.week <= week)} />;
}

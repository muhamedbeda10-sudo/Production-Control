import { ClipboardList } from "lucide-react";
import { EmptyState } from "@/components/primitives";
import { DelaysView, WeeklyPlanTrackerTable } from "@/components/flow/LazyOrders";
import { DayBar } from "@/components/flow/DayBar";
import { OrdersTabs } from "@/components/flow/OrdersTabs";
import { TopCounts } from "@/components/flow/TopCounts";
import { OrderBoardView, type BomFacts } from "@/components/flow/OrderBoardView";
import { MtrNote, UnplacedShotNote } from "@/components/MtrNote";
import { PrintHeader } from "@/components/PrintHeader";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import type { ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { engineActiveBoms } from "@/lib/server/bomMap";
import { delaysView } from "@/lib/server/delays";
import { getActiveLine } from "@/lib/server/line";
import { ordersFeed } from "@/lib/server/orderBoard";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";
import { engineWeekly } from "@/lib/server/tracking";
import { latestNotes } from "@/lib/tracking/delays";

export const metadata = { title: "Orders — ATC" };
export const dynamic = "force-dynamic";

type Query = { day?: string; shift?: string; closed?: string; view?: string; plan?: string };

/** The one Orders page (#1256, #1271): a line's open orders, a row each, grouped by the station they wait at, by BoM, week
 *  or due date, with why each late one is late written from its row; `?view=week` one week's promises day by day,
 *  `?view=delays` every delay ever noted. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const line = await getActiveLine(), sp = await searchParams, d = await pageDay(sp);
  if (sp.view === "week") return <WeekView sp={sp} d={d} line={line} />;
  if (sp.view === "delays") return <DelayRecord d={d} line={line} />;
  await guardTab("/orders", line);
  const user = await getCurrentUser(), withClosed = sp.closed === "1";
  const [feed, boms, delays] = await Promise.all([
    ordersFeed(line, d.day, { withClosed, delivered: trackerPartsSeen(hiddenTabsOf(user), line).delivered }),
    timed("orders.boms", () => engineActiveBoms(line)).catch(() => null), timed("orders.delays", () => delaysView()).catch(() => null),
  ]);
  return (
    <div className="fl-page fl-page-tight">
      <DayBar d={d} /><TopCounts d={d} />
      {!feed ? <EmptyState icon={ClipboardList} title="No tracking data yet" hint="The orders show once the plans are in." /> : (
        <OrderBoardView board={feed.board} d={d} account={user?.id ?? 0} focus={feed.focus} closed={feed.closed} hasClosed={withClosed}
          boms={Object.fromEntries((boms?.boms ?? []).map((b): [string, BomFacts] => [b.bom, { missing: b.missing, inWeek: b.inWeek, openMos: b.openMos }]))}
          delays={latestNotes(delays?.rows ?? [], d.day)} canNote={!!user && userCan(user, "report.delays") && d.days.includes(d.day)}
          notes={line === "TR" && <><MtrNote mtrTo={feed.mtrTo} papersTo={feed.papersTo} countedTo={feed.countedTo} /><UnplacedShotNote unplaced={feed.shotUnplaced} /></>} />
      )}
    </div>
  );
}

/** The weekly plan when the tracking data holds no week. */
const NO_WEEK: WeeklyPlanTracker = { planNo: null, planNos: [], currentPlanNo: null, days: [], req: 0, covered: 0 };

/** One week's promises day by day with the engine's progress (this week's unless `?plan=` names another), read only. The
 *  transformers' alone: the panels' and meter boxes' plans carry no week. */
async function WeekView({ sp, d, line }: { sp: Query; d: PageDay; line: ProductLine }) {
  await guardTab("/orders", "TR");
  const [week, me] = await Promise.all([engineWeekly(Number(sp.plan) || null), getCurrentUser()]), data = week ?? NO_WEEK;
  return (
    <>
      {/* this week's plan is the default: kept as "this week", so the next plan opens by itself when its week begins */}
      {/* the day and shift only pass through this view: kept, they would bring an older day back with it */}
      <RememberLastVisit storageKey="orders" view="week" forget={["day", "shift", ...(data.planNo === data.currentPlanNo ? ["plan"] : [])]} />
      <TopCounts d={d} />
      <PrintHeader title="Weekly plan" />
      <WeeklyPlanTrackerTable data={data} tabs={<OrdersTabs here="week" d={d} line={line} />} seeDelivered={trackerPartsSeen(hiddenTabsOf(me), "TR").delivered} />
    </>
  );
}

/** Every delay note ever typed, each with its MO as it stands now (#1006). */
async function DelayRecord({ d, line }: { d: PageDay; line: ProductLine }) {
  await guardTab("/orders/delays");
  const [user, view] = await Promise.all([getCurrentUser(), timed("delays", () => delaysView())]);
  return (
    <div className="fl-page fl-page-tight">
      <TopCounts d={d} />
      <div className="fl-bar"><h1>Orders</h1><OrdersTabs here="delays" d={d} line={line} /></div>
      <DelaysView rows={view.rows} day={view.day} canNote={!!user && userCan(user, "report.delays")} />
    </div>
  );
}

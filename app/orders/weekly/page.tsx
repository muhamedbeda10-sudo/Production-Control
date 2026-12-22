import { OrdersTabs } from "@/components/flow/OrdersTabs";
import { TopCounts } from "@/components/flow/TopCounts";
import { PrintHeader } from "@/components/PrintHeader";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { WeeklyPlanTrackerTable } from "@/components/WeeklyPlanTrackerTable";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { lineParam } from "@/lib/domain/lines";
import { engineWeekly } from "@/lib/server/tracking";

export const metadata = { title: "Weekly plan — ATC" };
export const dynamic = "force-dynamic";

/** The weekly plan when the tracking data holds no week. */
const NO_WEEK: WeeklyPlanTracker = { planNo: null, planNos: [], currentPlanNo: null, days: [], req: 0, covered: 0 };

/** Orders › Weekly plan: one week's promises day by day with the engine's progress (this week's unless `?plan=` names
 *  another), read only. The transformers' alone: the panels' and meter boxes' plans carry no week. */
export default async function WeeklyPlanPage({ searchParams }: { searchParams: Promise<{ plan?: string; on?: string }> }) {
  await guardTab("/orders", "TR");
  const sp = await searchParams;
  const [week, me, d] = await Promise.all([engineWeekly(Number(sp.plan) || null), getCurrentUser(), pageDay({})]);
  const data = week ?? NO_WEEK;
  return (
    <>
      {/* this week's plan is the default: kept as "this week", so the next plan opens by itself when its week begins */}
      <RememberLastVisit storageKey="tracker:weekly" forget={data.planNo === data.currentPlanNo ? ["plan", "on"] : ["on"]} />
      <TopCounts d={d} />
      <PrintHeader title="Weekly plan" />
      <WeeklyPlanTrackerTable data={data} tabs={<OrdersTabs here="weekly" line={lineParam(sp.on)} />} seeDelivered={trackerPartsSeen(hiddenTabsOf(me), "TR").delivered} />
    </>
  );
}

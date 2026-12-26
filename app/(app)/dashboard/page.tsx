import { Suspense } from "react";
import { DayShift } from "@/components/pages/DayShift";
import { NewCounts } from "@/components/pages/NewCounts";
import { DaysPart } from "@/components/pages/dashboard/DaysPart";
import { PeriodPick } from "@/components/pages/dashboard/PeriodPick";
import { PlanPart } from "@/components/pages/dashboard/PlanPart";
import { Empty, Loading, Page, PageHead } from "@/components/pages/kit";
import { periodOf, type DashboardPeriod } from "@/lib/domain/dashboardPeriod";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { canSeePath } from "@/lib/domain/tabs";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { dashboardDays, dashboardPlan, periodDays, type DashboardSees } from "@/lib/server/dashboardPage";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Dashboard — ATC" };
export const dynamic = "force-dynamic";

/** The Dashboard (#1320, ADR 0140): will the month's plan finish, and what holds it. The plans and the queues as of the day;
 *  under them the units, the late orders, the departments and the machines over the days picked. */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ day?: string; period?: string }> }) {
  await guardTab("/dashboard");
  const sp = await searchParams, d = await pageDay({ day: sp.day }), period = periodOf(sp.period), hidden = hiddenTabsOf(await getCurrentUser());
  const sees: DashboardSees = { lines: PRODUCT_LINES.filter((l) => canSeePath(hidden, "/orders", l)), records: !hidden.has("/records"), floor: !hidden.has("/shifts") };
  const { from, to } = periodDays(d, period);
  const top = <><DayShift d={d} shift={false} /><NewCounts d={d} /></>;
  if (!d.days.length) return <>{top}<Page><PageHead title="Dashboard" /><Empty title="No tracking data yet">The figures show once the plans and papers are in.</Empty></Page></>;
  if (!sees.lines.length) return <>{top}<Page><PageHead title="Dashboard" /><Empty title="The Dashboard reads the orders">Your account does not see the Orders page of any line.</Empty></Page></>;
  return (
    <>
      {top}
      <Page>
        <PageHead title="Dashboard" sub={`Will the month's plan finish, and what holds it. ${d.day === d.newest ? "The last day with papers" : "As it stood"}: ${formatDayShort(d.day)}, both shifts`} />
        <div className="new-today">
          <Suspense key={d.day} fallback={<Loading rows={8} label="Working out the plans" />}><Plan d={d} sees={sees} /></Suspense>
          <PeriodPick period={period} day={d.day} says={from === to ? formatDayShort(from) : `${formatDayShort(from)} to ${formatDayShort(to)}`} />
          <Suspense key={`${d.day}|${period}`} fallback={<Loading rows={8} label="Working out the days" />}><Days d={d} period={period} sees={sees} /></Suspense>
        </div>
      </Page>
    </>
  );
}

async function Plan({ d, sees }: { d: PageDay; sees: DashboardSees }) {
  const plan = await timed("dashboard.plan", () => dashboardPlan(d, sees));
  return plan ? <PlanPart plan={plan} d={d} /> : <Empty title="The plans could not be read">Refresh the page to try again.</Empty>;
}
async function Days({ d, period, sees }: { d: PageDay; period: DashboardPeriod; sees: DashboardSees }) {
  const days = await timed("dashboard.days", () => dashboardDays(d, period, sees));
  return days ? <DaysPart days={days} d={d} floor={sees.floor} records={sees.records} /> : <Empty title="These days could not be read">Refresh the page to try again.</Empty>;
}

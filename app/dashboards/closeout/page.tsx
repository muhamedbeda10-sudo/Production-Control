import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { DashboardLayoutProvider } from "@/components/DashboardLayout";
import { dashboardLayoutFor } from "@/components/CustomChart";
import { getCloseoutDashboard } from "@/lib/server/closeout";
import { resolveBasis, resolveBom, resolveCompare, resolvePeriod, resolveProduct } from "@/lib/domain/closeoutStats";
import { factoryDayISO, factoryToday } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { CloseoutBasisPicker, CloseoutBomPicker, CloseoutComparePicker } from "@/components/CloseoutPickers";
import { CloseoutDashboard } from "@/components/LazyCharts";
import { PageHead } from "@/components/ui";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";

export const metadata = { title: "Close-out dashboard — ATC" };
export const dynamic = "force-dynamic";

// the ERP's dashboard, in the Dashboards tab: closed quantities per product and
// the close-out time, both lines. Seen with the Close-out screen (its tab id); the
// close-out log is a view of Plan Tracker.
export default async function CloseoutDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; basis?: string; bom?: string; compare?: string; product?: string }>;
}) {
  await guardTab("/dashboards/closeout");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  // the factory's day (Cairo), as the slicer and the closed-day buckets read it
  const period = resolvePeriod(sp, factoryToday());
  const basis = resolveBasis(sp);
  const [data, dash] = await Promise.all([
    getCloseoutDashboard(period, basis, resolveBom(sp), resolveCompare(sp), resolveProduct(sp)),
    // the page as the assistant arranged it, its own charts read as this person (streamed)
    dashboardLayoutFor("closeout", me, { from: period.fromISO, to: period.fromISO ? period.toISO : null }),
  ]);
  const today = factoryDayISO(new Date());

  return (
    <DashboardLayoutProvider {...dash}>
    <div className="space-y-3">
      <RememberLastVisit storageKey="dashboards:closeout" />
      <PageHead title="Close-out" sub="Dashboard · both lines" />
      <UrlDateSlicer
        encoding="closeoutDash" from={period.fromISO} to={period.fromISO ? period.toISO : null} min={addDaysISO(today, -120)} max={today} today={today}
        presets={["today", "yesterday", "last7", "thisMonth", "lastMonth", "last30", "last90"]} allLabel="All time"
        end={<><CloseoutBasisPicker basis={basis} /><CloseoutBomPicker bom={data.bom} boms={data.boms} /><CloseoutComparePicker compare={data.compare} /></>}
      />
      <CloseoutDashboard data={data} />
    </div>
    </DashboardLayoutProvider>
  );
}

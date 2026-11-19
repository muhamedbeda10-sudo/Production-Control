import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { getConsumablesData, getItemUsesByMonth } from "@/lib/server/consumables";
import { itemTrend } from "@/lib/domain/consumablesItems";
import { getCatalogue, getCurrentStandings } from "@/lib/server/consumableLimits";
import { consumablesPeriod, readLogIds } from "@/lib/domain/consumables";
import { PowderScrap } from "@/components/PowderScrap";
import { getPowderReport } from "@/lib/server/powderScrap";
import { SCRAP_LIMITS } from "@/lib/domain/powderScrap";
import { monthLong, pastMonthOf, shiftMonth } from "@/lib/domain/consumableMonthly";
import { PrintHeader } from "@/components/PrintHeader";
import { factoryDayISO } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { PageHead } from "@/components/ui";
import { ViewTabs } from "@/components/ViewTabs";
import { ConsumablesClient } from "@/components/ConsumablesClient";
import { RememberLastVisit } from "@/components/RememberLastVisit";

export const metadata = { title: "Consumables — ATC" };
export const dynamic = "force-dynamic";

export default async function ConsumablesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; view?: string; month?: string; ids?: string }>;
}) {
  await guardTab("/consumables");
  // viewing the log is free for every account, like the rest of the app; the
  // the hand-outs kept on the log, never typed or corrected here; an item's
  // limits (clicked on its row) are consumables.edit
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  // the dashboard and its monthly review live in the Dashboards tab now — an
  // old ?view=dashboard (or ?view=monthly) link lands there, period and month kept
  if (sp.view === "dashboard" || sp.view === "monthly") {
    const q = new URLSearchParams();
    for (const k of ["from", "to", "month"] as const) if (sp[k]) q.set(k, sp[k]!);
    redirect(`/dashboards/consumables${q.size ? `?${q}` : ""}`);
  }
  const today = factoryDayISO(new Date());
  // the items are read month by month — a limit's own window: this month,
  // or the one picked; a dashboard row's hand-outs (?ids=) keep its period
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(thisMonth, -i));
  const month = pastMonthOf(sp.month, today) && months.includes(sp.month!) ? sp.month! : thisMonth;
  const monthEnd = addDaysISO(`${shiftMonth(month, 1)}-01`, -1);
  const ids = readLogIds(sp.ids);
  const fromDashboard = ids && sp.from ? consumablesPeriod(sp, today) : null;
  const from = fromDashboard?.from ?? `${month}-01`;
  const to = fromDashboard?.to ?? (monthEnd < today ? monthEnd : today);
  const periodLabel = fromDashboard?.label ?? `in ${monthLong(month)}`;

  // the items, and powder scrap (an old Limits, Recipients or Edits link lands on the items)
  const view = sp.view === "powder" ? "powder" : "log";
  const hrefFor = (v: "log" | "powder") => (v === "log" ? "/consumables" : "/consumables?view=powder");
  // the tab's other views, top right — the same switch every tab carries
  const viewSwitch = (
    <ViewTabs
      views={[
        { href: hrefFor("log"), label: "Items", title: "Each item: what went out of it, and where its limits stand", icon: "items" },
        { href: hrefFor("powder"), label: "Powder", title: "Powder scrap", icon: "powder" },
      ]}
      current={hrefFor(view)}
      label="Consumables view"
    />
  );
  if (view === "powder") {
    // month by month, like the monthly review
    const month = pastMonthOf(sp.month, today) ?? today.slice(0, 7);
    const r = await getPowderReport(month, { id: me.id, isAdmin: me.isAdmin, canRecord: hasPerm(me, "consumables.edit") });
    return (
      <div className="space-y-3">
        <RememberLastVisit storageKey="consumables:views" view={view} carry={["month"]} />
        <PrintHeader title="Powder scrap" />
        <PageHead title="Consumables" sub={`Powder scrap · ${monthLong(month)}`} views={viewSwitch} />
        <PowderScrap r={r} canRecord={hasPerm(me, "consumables.edit")} isAdmin={me.isAdmin} today={today} earliest={addDaysISO(today, -SCRAP_LIMITS.daysBack)} />
      </div>
    );
  }

  // the limits stand in the window holding the period's last day, as the dashboard counts
  // and each item's trend: the month and the three before it
  const trendMonths = [3, 2, 1, 0].map((n) => shiftMonth(month, -n));
  const [data, catalogue, standings, uses] = await Promise.all([
    getConsumablesData(from, to), getCatalogue(), getCurrentStandings(to),
    getItemUsesByMonth(`${trendMonths[0]}-01`, monthEnd < today ? monthEnd : today),
  ]);

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="consumables:views" view={view} carry={["month"]} />
      <PageHead title="Consumables" sub={`Items · ${monthLong(month)}`} />
      <ConsumablesClient
        data={data}
        catalogue={catalogue}
        standings={standings}
        canEdit={hasPerm(me, "consumables.edit")}
        periodLabel={periodLabel}
        month={month}
        months={months}
        trend={itemTrend(uses, trendMonths)}
        trendShare={month === thisMonth ? Number(today.slice(8, 10)) / Number(monthEnd.slice(8, 10)) : 1}
        trendMonths={trendMonths}
        views={viewSwitch}
        onlyIds={ids}
      />
    </div>
  );
}

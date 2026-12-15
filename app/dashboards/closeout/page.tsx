import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getClosedDashboard } from "@/lib/server/closeout";
import { CLOSED_BASES, CLOSED_BASIS_LABEL, resolveClosedBasis, resolveClosedPeriod, type ClosedBasis } from "@/lib/domain/closeoutStats";
import { factoryDayISO } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure as fmt } from "@/lib/domain/format";
import { productColor } from "@/lib/domain/productColors";
import { PageHead } from "@/components/ui";
import { ViewTabs } from "@/components/ViewTabs";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { ChartCard, DeltaChip } from "@/components/charts/kit";
import { Badge } from "@/components/Badge";
import { CalendarCheck, CalendarPlus } from "lucide-react";
import { ClosedPerDayChart, ClosedVsPreviousChart } from "@/components/LazyCharts";
import { timed } from "@/lib/server/timing";
import { Segmented } from "@/components/primitives";

export const metadata = { title: "Closed dashboard — ATC" };
export const dynamic = "force-dynamic";

/** The change against the days just before: in % once there was something
 *  before, "new" when there was nothing, none for "All". */
function Change({ cur, prev, unit, prevLabel }: { cur: number; prev: number | null; unit: string; prevLabel: string }) {
  if (prev === null) return null;
  const title = `${prevLabel}: ${fmt(prev)} ${unit}`;
  if (prev === 0) return cur === 0 ? <DeltaChip value={0} title={title} /> : <Badge tone="success" title={title}>new</Badge>;
  return <DeltaChip value={Math.round(((cur - prev) / prev) * 1000) / 10} unit="%" up="good" title={title} />;
}

const BASIS_ICON = { closed: CalendarCheck, logged: CalendarPlus } as const;
const BASIS_TITLE: Record<ClosedBasis, string> = {
  closed: "Count each closing on the day it was marked Done",
  logged: "Count each closing on the day it was logged on the Closing page",
};

// The Closed dashboard: only what the office closed on the ERP — the Closed
// log's rows marked Done, each on the day it was marked (or, by the switch,
// the day it was logged) — both lines, day by day per product, against the
// days just before. Seen with the Closed log (its tab id).
export default async function ClosedDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; basis?: string }>;
}) {
  await guardTab("/dashboards/closeout");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  const period = resolveClosedPeriod(sp, today);
  const basis = resolveClosedBasis(sp);
  const data = await timed("closed-dashboard", () => getClosedDashboard(period, basis));
  // the switch keeps the period: each side is a link, so a bookmark opens the same count
  const basisHref = (b: ClosedBasis) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "basis" && typeof v === "string") as [string, string][]);
    if (b !== "closed") p.set("basis", b);
    const q = p.toString();
    return `/dashboards/closeout${q ? `?${q}` : ""}`;
  };
  const dayWord = basis === "logged" ? "logged" : "marked Done";
  const prevLabel = data.prev ? `${formatDayShort(data.prev.fromISO)} – ${formatDayShort(data.prev.toISO)}` : "";
  // a product's daily average: its quantity over every day of the period, the empty ones included
  const dayCount = data.days.length;
  const perDay = (qty: number) => (dayCount ? Math.round((qty / dayCount) * 10) / 10 : 0);

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="dashboards:closeout" />
      <PageHead
        title="Closed dashboard"
        sub="What was closed on the ERP · both lines"
      >
        <ViewTabs faces={ENTRY_FACES.closing} label="Closing" />
      </PageHead>
      <UrlDateSlicer
        encoding="closeoutDash" from={period.fromISO} to={period.fromISO ? period.toISO : null} min={addDaysISO(today, -365)} max={today} today={today}
        presets={["today", "yesterday", "last7", "thisMonth", "lastMonth", "last30", "last90"]} allLabel="All time"
        end={
          <Segmented label="Count by" value={basis} scroll={false} options={CLOSED_BASES.map((b) => {
            const Icon = BASIS_ICON[b];
            return { value: b, label: CLOSED_BASIS_LABEL[b], title: BASIS_TITLE[b], icon: <Icon size={15} aria-hidden />, word: CLOSED_BASIS_LABEL[b], href: basisHref(b) };
          })} />
        }
      />

      {data.products.length > 0 ? (
        <>
          <ul className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]" aria-label="Closed per product">
            {data.products.map((p) => (
              <li key={p.series} className="bg-surface border rounded-xl px-3 py-2 flex flex-col gap-1" style={{ borderInlineStartWidth: 4, borderInlineStartColor: productColor(p.series) }}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold text-muted leading-tight">{p.series}</span>
                  <Change cur={p.qty} prev={p.prevQty} unit="pcs" prevLabel={prevLabel} />
                </div>
                <div className="text-xl font-semibold tabnum ltr leading-tight">{fmt(p.qty)}<span className="text-sm text-muted ms-1">pcs</span></div>
                <div className="text-xs text-muted" title={`${fmt(p.qty)} pcs over ${dayCount} day${dayCount === 1 ? "" : "s"}, the days with nothing closed included`}>
                  Daily avg <span className="font-semibold text-foreground tabnum ltr">{fmt(perDay(p.qty))}</span> pcs/day
                </div>
              </li>
            ))}
          </ul>

          <ChartCard
            title={basis === "logged" ? "Closed per logged day, by product" : "Closed per day, by product"}
            about={`Each column is a factory day; its segments are the quantity of each closed product ${dayWord} that day, the cap the day's total.`}
            data={data.days.map((d) => ({ Day: d.dayISO, ...Object.fromEntries(data.series.map((s) => [s, d.byProduct[s] ?? 0])), Total: d.total }))}
            table
          >
            <ClosedPerDayChart data={data} />
          </ChartCard>

          {data.prev && (
            <ChartCard
              title="This period vs the days before, per product"
              about={`Each product's closed quantity ${dayWord} in the period beside the same number of days just before it (${prevLabel}).`}
              data={data.products.map((p) => ({ Product: p.series, "This period": p.qty, "Days before": p.prevQty ?? 0, Change: Math.round((p.qty - (p.prevQty ?? 0)) * 1000) / 1000 }))}
              table
            >
              <ClosedVsPreviousChart data={data} />
            </ChartCard>
          )}
        </>
      ) : (
        <div className="bg-surface border rounded-xl p-6 text-center text-muted">Nothing was closed in this period.</div>
      )}
    </div>
  );
}

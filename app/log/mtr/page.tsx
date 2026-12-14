import { guardTab } from "@/lib/server/auth";
import { mtrPageView, mtrReconcileView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { MtrRowsView } from "@/components/MtrRowsView";
import { PERIOD_PRESETS, periodFromAddress, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { factoryDayISO } from "@/lib/domain/dates";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "MTR — ATC" };
export const dynamic = "force-dynamic";

// The MTR rows (Beda 12-12, #456: "where are the MTR records n8n pulls from the sheet?"): the supply SF01 → PF01 the
// hourly sync takes from the MTR sheet (ADR 0008), as stored and counted, and the sync's last runs.
export default async function MtrPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await guardTab("/log");
  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  // the last 30 days unless a period is in the address
  const { from, to, fallback: month } = periodFromAddress(sp, "last30", today);
  const [view, recon] = await Promise.all([timed("mtr", () => mtrPageView(from, to)), timed("mtr-recon", () => mtrReconcileView().catch(() => null))]);
  return (
    <div className="space-y-3">
      <PageHead title="MTR deliveries" sub="The MTR sheet's rows as the hourly sync takes them, where the supply went, its balance and the sync's runs" />
      <MtrRowsView rows={view.rows} runs={view.runs} recon={recon} readAt={view.readAt} from={from} to={to} today={today} month={month}
        min={slicerMin(PERIOD_PRESETS, today, view.days[0], from)} max={slicerMax(today, view.days.at(-1), to)} days={view.days} />
    </div>
  );
}

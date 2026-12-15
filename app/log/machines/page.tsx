import { guardTab } from "@/lib/server/auth";
import { machineOutputView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { ViewTabs } from "@/components/ViewTabs";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { MachineOutputView } from "@/components/MachineOutputView";
import { PERIOD_PRESETS, periodFromAddress, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { factoryDayISO } from "@/lib/domain/dates";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Machine output — ATC" };
export const dynamic = "force-dynamic";

// Machine output (Beda 12-12, #454): what each machine made over a period, part by part (Parts #), from the recorded
// production rows — the Log's Day summary over any period, by machine. All three lines.
export default async function MachineOutputPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await guardTab("/log");
  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  // the last 7 days unless a period is in the address
  const { from, to, fallback: week } = periodFromAddress(sp, "last7", today);
  const view = await timed("machines", () => machineOutputView(from, to));
  return (
    <div className="space-y-3">
      <PageHead title="Machine output" sub="What each machine made over a period, part by part"><ViewTabs faces={ENTRY_FACES.log} label="Log" /></PageHead>
      {view ? (
        <MachineOutputView entries={view.entries} from={from} to={to} today={today} week={week}
          min={slicerMin(PERIOD_PRESETS, today, view.days[0], from)} max={slicerMax(today, view.days.at(-1), to)} days={view.days} />
      ) : (
        <p className="text-muted">Nothing is recorded yet.</p>
      )}
    </div>
  );
}

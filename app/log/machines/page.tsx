import { guardTab } from "@/lib/server/auth";
import { machineOutputView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { MachineOutputView } from "@/components/MachineOutputView";
import { addDaysISO, PERIOD_PRESETS, slicerMin } from "@/lib/domain/dateSlicer";
import { factoryDayISO } from "@/lib/domain/dates";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Machine output — ATC" };
export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// Machine output (Beda 12-12, #454): what each machine made over a period, part by part (Parts #), from the recorded
// production rows — the Log's Day summary over any period, by machine. All three lines.
export default async function MachineOutputPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await guardTab("/log");
  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  // the last 7 days unless a period is in the address
  const week = { label: "Last 7 days", from: addDaysISO(today, -6), to: today };
  const picked = ISO.test(sp.from ?? "") && ISO.test(sp.to ?? "") && sp.from! <= sp.to!;
  const from = picked ? sp.from! : week.from, to = picked ? sp.to! : week.to;
  const view = await timed("machines", () => machineOutputView(from, to));
  return (
    <div className="space-y-3">
      <PageHead title="Machine output" sub="What each machine made over a period, part by part" />
      {view ? (
        <MachineOutputView entries={view.entries} from={from} to={to} today={today} week={week}
          min={slicerMin(PERIOD_PRESETS, today, view.days[0], from)} max={[today, view.days.at(-1) ?? today, to].sort().at(-1)!} days={view.days} />
      ) : (
        <p className="text-muted">Nothing is recorded yet.</p>
      )}
    </div>
  );
}

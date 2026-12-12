import { guardTab } from "@/lib/server/auth";
import { mtrPageView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { MtrRowsView } from "@/components/MtrRowsView";
import { addDaysISO, PERIOD_PRESETS, slicerMin } from "@/lib/domain/dateSlicer";
import { factoryDayISO } from "@/lib/domain/dates";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "MTR — ATC" };
export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// The MTR rows (Beda 12-12, #456: "where are the MTR records n8n pulls from the sheet?"): the supply SF01 → PF01 the
// hourly sync takes from the MTR sheet (ADR 0008), as stored and counted, and the sync's last runs.
export default async function MtrPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await guardTab("/log");
  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  // the last 30 days unless a period is in the address
  const month = { label: "Last 30 days", from: addDaysISO(today, -29), to: today };
  const picked = ISO.test(sp.from ?? "") && ISO.test(sp.to ?? "") && sp.from! <= sp.to!;
  const from = picked ? sp.from! : month.from, to = picked ? sp.to! : month.to;
  const view = await timed("mtr", () => mtrPageView(from, to));
  return (
    <div className="space-y-3">
      <PageHead title="MTR deliveries" sub="The MTR sheet's rows as the hourly sync takes them, and its runs" />
      <MtrRowsView rows={view.rows} runs={view.runs} readAt={view.readAt} from={from} to={to} today={today} month={month}
        min={slicerMin(PERIOD_PRESETS, today, view.days[0], from)} max={[today, view.days.at(-1) ?? today, to].sort().at(-1)!} days={view.days} />
    </div>
  );
}

import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import { linePermKey } from "@/lib/domain/permissions";
import { getCloseoutData, getClosingWaits } from "@/lib/server/closeout";
import { CLOSING_FROM } from "@/lib/tracking/closingFeed";
import { ClosingWaits } from "@/components/ClosingWaits";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { factoryDayISO } from "@/lib/domain/dates";
import { closeoutScopeKey, parseCloseoutScope } from "@/lib/domain/closeout";
import { PageHead } from "@/components/ui";
import { CloseoutClient } from "@/components/CloseoutClient";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { slicerMin, type PresetKey } from "@/lib/domain/dateSlicer";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Closing — ATC" };
export const dynamic = "force-dynamic";

const CLOSING_PRESETS: readonly PresetKey[] = ["today", "yesterday", "last3", "last7", "thisMonth", "lastMonth", "last30"];

export default async function CloseoutPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; view?: string; range?: string; from?: string; to?: string; basis?: string; bom?: string; compare?: string; product?: string }>;
}) {
  await guardTab("/closeout");
  // viewing is free for every account, like the rest of the app; recording is
  // gated on each row's own line's Close-out key (closeout.edit / lv.closeout). Both lines
  // share the tab and its dashboard.
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  // every day by default: a row waits until it is closed, whatever day it was
  // logged ("All days", ?day=all), or one day, or a from..to period. The rows
  // closed on the ERP are not read here — they are the Closed dashboard's.
  const today = factoryDayISO(new Date());
  const scope = parseCloseoutScope(sp.day ?? "all", today);
  const day = closeoutScopeKey(scope);
  // kept by hand: the office types each row's MO and moves its status itself
  // the 🧱's colours on each row, as on the Plan Tracker — read only for whom
  // the Plan Tracker's 🧱 is on
  const seeMaterial = trackerPartsSeen(hiddenTabsOf(me), "TR").material;
  const [{ entries, days, knownSois, totalRows, openRows }, waits] = await Promise.all([timed("closing", () => getCloseoutData(scope, { material: seeMaterial })), getClosingWaits()]);
  const canEditLine = Object.fromEntries(PRODUCT_LINES.map((l) => [l, hasPerm(me, linePermKey(l, "closeout"))])) as Record<ProductLine, boolean>;

  // the strip runs from the first logged day (and every quick pick) to today
  const min = slicerMin(CLOSING_PRESETS, today, days.at(-1));
  const sel = scope.kind === "all" ? { from: null, to: null } : scope.kind === "day" ? { from: scope.iso, to: scope.iso } : { from: scope.from, to: scope.to };

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="closeout:log" />
      <PageHead title="Closing" sub="What still waits to be closed on the ERP (Odoo) · every line — a closed row moves to the Closed dashboard" />
      <ClosingWaits waits={waits} from={CLOSING_FROM} canAdd={canEditLine} />
      <CloseoutClient
        period={
          <UrlDateSlicer
            inline encoding="closeoutDay" from={sel.from} to={sel.to} min={min} max={[today, days[0] ?? today].sort().reverse()[0]} today={today}
            presets={CLOSING_PRESETS} allLabel="All days" marks={days}
          />
        }
        entries={entries}
        day={day}
        knownSois={knownSois}
        canEditLine={canEditLine}
        totalRows={totalRows}
        openRows={openRows}
        seeMaterial={seeMaterial}
      />
    </div>
  );
}

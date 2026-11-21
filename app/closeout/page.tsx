import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import { linePermKey } from "@/lib/domain/permissions";
import { getCloseoutData } from "@/lib/server/closeout";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { factoryDayISO } from "@/lib/domain/dates";
import { closeoutScopeKey, parseCloseoutScope } from "@/lib/domain/closeout";
import { PageHead } from "@/components/ui";
import { CloseoutClient } from "@/components/CloseoutClient";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { addDaysISO } from "@/lib/domain/dateSlicer";

export const metadata = { title: "Close-out log — ATC" };
export const dynamic = "force-dynamic";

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
  // the last 30 days by default (the whole log grows without end and made the
  // page heavy), "All days" (?day=all), one day, or a from..to period
  const today = factoryDayISO(new Date());
  const scope = parseCloseoutScope(sp.day ?? `${addDaysISO(today, -29)}..${today}`, today);
  const day = closeoutScopeKey(scope);
  // the dashboard lives in the Dashboards tab now — an old ?view=dashboard link
  // lands there with its period, basis and picks
  if (sp.view === "dashboard") {
    const q = new URLSearchParams();
    for (const k of ["range", "from", "to", "basis", "bom", "compare", "product"] as const) if (sp[k]) q.set(k, sp[k]!);
    redirect(`/dashboards/closeout${q.size ? `?${q}` : ""}`);
  }

  // kept by hand: the office types each row's MO and moves its status itself
  // the 🧱's colours on each row, as on the Plan Tracker — read only for whom
  // the Plan Tracker's 🧱 is on
  const seeMaterial = trackerPartsSeen(hiddenTabsOf(me), "TR").material;
  const { entries, days, knownSois, totalRows, openRows } = await getCloseoutData(scope, { material: seeMaterial });

  // the strip runs from the first logged day (a month back at least) to today
  const oldest = days.length ? days[days.length - 1] : today;
  const min = [oldest, addDaysISO(today, -30)].sort()[0];
  const sel = scope.kind === "all" ? { from: null, to: null } : scope.kind === "day" ? { from: scope.iso, to: scope.iso } : { from: scope.from, to: scope.to };

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="closeout:log" />
      <PageHead title="Close-out log" sub="The daily close-out log on the ERP · both lines" />
      <CloseoutClient
        period={
          <UrlDateSlicer
            inline encoding="closeoutDay" from={sel.from} to={sel.to} min={min} max={[today, days[0] ?? today].sort().reverse()[0]} today={today}
            presets={["today", "yesterday", "last3", "last7", "thisMonth", "lastMonth", "last30"]} allLabel="All days" marks={days}
          />
        }
        entries={entries}
        day={day}
        knownSois={knownSois}
        canEditLine={{ TR: hasPerm(me, linePermKey("TR", "closeout")), LV: hasPerm(me, linePermKey("LV", "closeout")) }}
        totalRows={totalRows}
        openRows={openRows}
        seeMaterial={seeMaterial}
      />
    </div>
  );
}

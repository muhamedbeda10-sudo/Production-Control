import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import { WeeklyPlanTrackerTable } from "@/components/WeeklyPlanTrackerTable";
import { PrintHeader } from "@/components/PrintHeader";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { trackerPartsSeen } from "@/lib/domain/tabs";
import { LinePicker } from "@/components/LinePicker";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { PageHead } from "@/components/ui";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { getActiveLine } from "@/lib/server/line";
import { redirect } from "next/navigation";
import { LINE_LABEL, LINE_UNIT, hasWeeklyPlan, hrefWithLine, isBoxLine, trackerFamilyHref } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import { engineTracker, engineWeekly } from "@/lib/server/tracking";
import { getUserPrefs } from "@/lib/server/userPrefs";
import { LV_TRACKER_PREF_KEYS, TRACKER_PREF_KEYS } from "@/lib/domain/userPrefs";
import { openFirst } from "@/lib/domain/trackerSummary";
import { bomsWithoutMap } from "@/lib/tracking/partsMap";
import { trackerFocus } from "@/lib/tracking/readiness";
import { lineOrders } from "@/lib/tracking/bomMap";
import type { OrderDues } from "@/lib/domain/orderSummary";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";

export const dynamic = "force-dynamic";

// The tab reopens where it was left — the line and its filters with it
// (components/RememberLastVisit.tsx). What only a link names is not kept: the
// monthly sheet is the default view, and a plan number means nothing on it.
// The weekly view keeps a memory of its own (WEEKLY_MEMORY), reopened by the
// Monthly ↔ Weekly switch, so neither view's filters land on the other.
const SHEET_FORGETS = ["view", "plan"];
const WEEKLY_MEMORY = "tracker:weekly";
/** The Weekly view when the tracking data holds no week. */
/** The engine's due day and delivery word of a line's orders, by MO (the Summary view, #862). */
const duesOf = (eng: Parameters<typeof lineOrders>[0] | null, line: Parameters<typeof lineOrders>[1]): OrderDues =>
  eng ? Object.fromEntries(lineOrders(eng, line).map((o) => [o.mo, { status: o.status, due: o.due }])) : {};
const NO_WEEK: WeeklyPlanTracker = { planNo: null, planNos: [], currentPlanNo: null, days: [], req: 0, covered: 0 };

// No page header — how the plan is doing lives on the home page (the
// planner's cockpit), and the title lives in the nav tab. The filter bar's Plan toggle
// switches between the two readings of "the plan":
//   monthly — the order registry, one row per MO, capped at the order qty
//   weekly  — one weekly plan day by day (this week's unless another is picked)
export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; plan?: string; closed?: string; family?: string }>;
}) {
  const sp = await searchParams;
  // an old link to the LV sheet filtered to the meter boxes (before ADR 0026): the meter boxes' own line now
  if (sp.family) redirect(trackerFamilyHref(sp));
  // each line's Plan Tracker is a screen of its own, switched on and off apart
  const line = await getActiveLine();
  await guardTab("/tracker", line);
  // the line's sheets' parts switched off for this account: the Delivered column
  const hidden = hiddenTabsOf(await getCurrentUser());
  const sees = trackerPartsSeen(hidden, line);

  // The LV panels' and meter boxes' side: one order per row and its stages. It
  // only reads: every stage is recorded from the papers through the API. The weekly plan is
  // the transformers' alone (their plans carry no week), so these lines have no
  // Weekly view: an old link or a line switch from the transformers' Weekly lands
  // on the line's monthly sheet (#415; was an empty page, audit UI-1).
  if (!hasWeeklyPlan(line) && sp.view === "weekly") redirect(hrefWithLine("/tracker", line));

  if (isBoxLine(line)) {
    const user = await getCurrentUser(); // already read by guardTab — cached
    // the rows are the tracking engine's LV or MB plan (lib/tracking/oldTracker.ts)
    const [eng, lvPrefs] = await Promise.all([engineTracker(), getUserPrefs(user?.id, LV_TRACKER_PREF_KEYS)]);
    const lvRows = rowsOfLine(eng?.lv ?? [], line);
    const lvView = openFirst(lvRows, sp.closed === "1");
    return (
      <>
        <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
        <PrintHeader title={`Plan Tracker — ${LINE_LABEL[line]}`} />
        <LvTrackerTable
          line={line}
          {...lvView}
          account={user?.id ?? 0} focus={trackerFocus(eng,line,sees.delivered)}
          dues={duesOf(eng, line)}
          prefs={lvPrefs}
          // the numbers are the engine's: recorded from the papers only (Beda 09-12, the one count), never typed here
          head={<>
            <PageHead title="Plan Tracker" sub={`One row per ${LINE_UNIT[line]} order, every stage`} />
          </>}
        />
      </>
    );
  }

  if (sp.view === "weekly") {
    // the sheet's Weekly Plan tab (W31..; ?plan= is its week number), the engine's progress (audit fix 2, 09-12), read
    // only. No inputs or no week: the sheet says so — the old registry's plans are never shown as current (DATA-5)
    const data = (await engineWeekly(Number(sp.plan) || null)) ?? NO_WEEK;
    return (
      <>
        {/* this week's plan is the default: kept as "this week", so the next plan opens by itself when its week begins */}
        <RememberLastVisit storageKey={WEEKLY_MEMORY} view="weekly" forget={data.planNo === data.currentPlanNo ? ["plan"] : []} />
        <PrintHeader title="Plan Tracker — Weekly" />
        <PageHead title="Plan Tracker" sub={`Weekly plan${data.planNo === null ? "" : ` ${data.planNo}`}, day by day`} />
        <WeeklyPlanTrackerTable
          data={data}
          lineSwitch={<LinePicker mode="route" />}
          seeDelivered={sees.delivered}
        />
      </>
    );
  }

  const user = await getCurrentUser(); // already read by guardTab — cached
  // this person's own sheet (columns, folded and hidden components) beside the sheet's data
  // the rows are the tracking engine's TX plan (lib/tracking/oldTracker.ts)
  const [eng, prefs] = await Promise.all([engineTracker(), getUserPrefs(user?.id, TRACKER_PREF_KEYS)]);
  const view = openFirst(eng?.tr ?? [], sp.closed === "1");
  // the BOMs with no parts map (#268): their Parts # papers make no units
  const noPartsMap = eng ? bomsWithoutMap(eng.pmap, view.rows.map((r) => r.bom)).map((b) => b.toLowerCase()) : [];
  return (
    <>
      <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
      <PrintHeader title="Plan Tracker — Monthly" />
      <MasterTrackerTable
        {...view}
        account={user?.id ?? 0} focus={trackerFocus(eng,line,sees.delivered)}
        noPartsMap={noPartsMap}
        dues={duesOf(eng, "TR")}
        prefs={prefs}
        seeDelivered={sees.delivered}
        // Delivered / Finished go by the MTR (audit LOG-6); the shot blasting no order could take (LOG-7)
        mtrTo={eng?.mtrTo ?? null}
        papersTo={eng?.papersTo ?? null}
        countedTo={eng?.countedTo ?? null}
        shotUnplaced={eng?.shot.unplaced ?? null}
      />
    </>
  );
}

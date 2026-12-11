import { trackerMaterialMarks } from "@/lib/server/moMaterial";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import { WeeklyPlanTrackerTable } from "@/components/WeeklyPlanTrackerTable";
import { PrintHeader } from "@/components/PrintHeader";
import { getCurrentUser, hasPerm, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { planPermKey } from "@/lib/domain/permissions";
import { LinePicker } from "@/components/LinePicker";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { TableEmpty } from "@/components/DataTable";
import { PageHead } from "@/components/ui";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { PlanViewToggle } from "@/components/PlanViewToggle";
import { getActiveLine } from "@/lib/server/line";
import { redirect } from "next/navigation";
import { LINE_LABEL, LINE_UNIT, LINE_WORD, isBoxLine, trackerFamilyHref, type ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import { lvClosedUnits } from "@/lib/tracking/trackerRows";
import { closedOf } from "@/lib/server/closeoutClosings";
import { engineTracker, engineWeekly } from "@/lib/server/tracking";
import { userCan } from "@/lib/server/access";
import { ReportIntake } from "@/components/report/ReportIntake";
import { PlanOrdersButton } from "@/components/report/PlanOrdersButton";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { apiKeyOf } from "@/lib/server/ai/access";
import { factoryDayISO } from "@/lib/domain/dates";
import { getUserPrefs } from "@/lib/server/userPrefs";
import { LV_TRACKER_PREF_KEYS, TRACKER_PREF_KEYS } from "@/lib/domain/userPrefs";
import { openFirst } from "@/lib/domain/trackerSummary";
import { bomPrepMarks } from "@/lib/server/bomPrep";
import { bomsWithNoPartsMap } from "@/lib/server/partsMap";
import type { User } from "@prisma/client";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";

export const dynamic = "force-dynamic";

/** The sheet bar's tools (Beda 09-12 15:33: the old screens, with the new ideas added): "Read papers" — production
 *  and attendance read by the AI, checked, then recorded into the tracking engine's inputs, the one count every number
 *  here comes from — for whom records papers; "Plan orders" (D219, D220, #243) — a monthly plan file (TX; LV panels; meter boxes) or one
 *  order by hand, reviewed then confirmed into the plan list — for whom imports that plan. The report's Excel file is on the Dashboard only (Beda 09-12 17:23). */
async function barToolsFor(user: User | null, line: ProductLine) {
  if (!user) return null;
  const record = userCan(user, "papers.record", line), filesOn = record && (await aiImportsOn(user)), ai = filesOn && !!apiKeyOf();
  // the plan this line's tracker brings in: the transformers' (TX), the LV panels' or the meter boxes' (#243)
  const plans = ([line === "TR" ? "TX" : line] as const).filter((k) => hasPerm(user, planPermKey(k)));
  if (!record && !plans.length) return null;
  return (
    <>
      {record && <ReportIntake enabled={ai} offReason={!filesOn ? AI_IMPORTS_OFF : "There is no Claude API key: set ANTHROPIC_API_KEY and restart the app."} todayISO={factoryDayISO(new Date())} />}
      {plans.length > 0 && <PlanOrdersButton plans={plans} />}
    </>
  );
}

// The tab reopens where it was left — the line and its filters with it
// (components/RememberLastVisit.tsx). What only a link names is not kept: the
// monthly sheet is the default view, and a plan number means nothing on it.
// The weekly view keeps a memory of its own (WEEKLY_MEMORY), reopened by the
// Monthly ↔ Weekly switch, so neither view's filters land on the other.
const SHEET_FORGETS = ["view", "plan"];
const WEEKLY_MEMORY = "tracker:weekly";
/** The Weekly view when the tracking data holds no week. */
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
  // the line's sheets' parts switched off for this account: the Close-out column,
  // the Delivered column and the 🧱 — the ERP's closings and the 🧱 marks are
  // not even read for whom they are off
  const hidden = hiddenTabsOf(await getCurrentUser());
  // no Closed column: the sheet carries no ERP closings (the old ones were deleted 09-12), so it would only read empty
  const sees = { ...trackerPartsSeen(hidden, line), closeout: false };

  // The LV panels' side: one panel per row and its three stages (with the
  // press, on the parts pressed after their punch) — no Delivered column. It
  // only reads: every stage is recorded through Read papers.
  if (isBoxLine(line) && sp.view === "weekly") {
    // the Weekly Plan holds transformer weeks only: the engine's MB and LV
    // plans carry no week (D219 — their plans come later). The view is still
    // here, so the switch and a link never land on the monthly sheet unasked
    // (audit UI-1), and it says plainly why it is empty.
    return (
      <>
        <RememberLastVisit storageKey={WEEKLY_MEMORY} view="weekly" forget={["plan"]} />
        <PrintHeader title={`Plan Tracker — ${LINE_LABEL[line]}, Weekly`} />
        {/* the switches in the top bar, where the other Plan Tracker views have them */}
        <PageHead title="Plan Tracker" sub="Weekly plan, day by day">
          <LinePicker mode="route" />
          <PlanViewToggle value="weekly" />
        </PageHead>
        <TableEmpty framed title={`No weekly plan for ${LINE_WORD[line]} yet`} hint="The Weekly Plan holds transformer weeks only. Their orders are on the Monthly view." />
      </>
    );
  }

  if (isBoxLine(line)) {
    const user = await getCurrentUser(); // already read by guardTab — cached
    // the rows are the tracking engine's LV or MB plan (lib/tracking/oldTracker.ts); the Closed column the ERP's closings
    const [eng, lvPrefs] = await Promise.all([engineTracker(), getUserPrefs(user?.id, LV_TRACKER_PREF_KEYS)]);
    let lvRows = rowsOfLine(eng?.lv ?? [], line);
    if (sees.closeout) {
      const closed = await closedOf(lvRows.map((r) => r.mo), line);
      lvRows = lvRows.map((r) => ({ ...r, closeoutClosed: lvClosedUnits(closed, r.mo, r.parts) }));
    }
    const lvView = openFirst(lvRows, sp.closed === "1");
    // each BOM's drawing & nesting mark (lib/domain/bomPrep.ts) — a failed read leaves the sheet without them
    const [lvPrep, barTools] = await Promise.all([bomPrepMarks(line, lvView.rows.map((r) => r.bom)).catch(() => ({})), barToolsFor(user, line)]);
    return (
      <>
        <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
        <PrintHeader title={`Plan Tracker — ${LINE_LABEL[line]}`} />
        <LvTrackerTable
          line={line}
          {...lvView}
          prepMarks={lvPrep}
          canPrep={!!user && userCan(user, "prep.mark", line)}
          seeCloseout={sees.closeout}
          prefs={lvPrefs}
          // the numbers are the engine's: recorded through Read papers only (Beda 09-12, the one count), never typed here
          barTools={barTools}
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
    const prepMarks = await bomPrepMarks("TR", data.days.flatMap((d) => d.rows.map((r) => r.bom))).catch(() => ({}));
    return (
      <>
        {/* this week's plan is the default: kept as "this week", so the next plan opens by itself when its week begins */}
        <RememberLastVisit storageKey={WEEKLY_MEMORY} view="weekly" forget={data.planNo === data.currentPlanNo ? ["plan"] : []} />
        <PrintHeader title="Plan Tracker — Weekly" />
        <PageHead title="Plan Tracker" sub={`Weekly plan${data.planNo === null ? "" : ` ${data.planNo}`}, day by day`} />
        <WeeklyPlanTrackerTable
          data={data}
          lineSwitch={<LinePicker mode="route" />}
          seeCloseout={sees.closeout}
          seeDelivered={sees.delivered}
          prepMarks={prepMarks}
        />
      </>
    );
  }

  const user = await getCurrentUser(); // already read by guardTab — cached
  // this person's own sheet (columns, folded and hidden components) beside the sheet's data
  // the rows are the tracking engine's TX plan (lib/tracking/oldTracker.ts); the Closed column the ERP's closings
  const [eng, prefs] = await Promise.all([engineTracker(), getUserPrefs(user?.id, TRACKER_PREF_KEYS)]);
  let trRows = eng?.tr ?? [];
  if (sees.closeout) {
    const closed = await closedOf(trRows.map((r) => r.mo), "TR");
    trRows = trRows.map((r) => ({ ...r, items: Object.fromEntries(Object.entries(r.items).map(([it, c]) => [it, { ...c, closeoutClosed: c.eligible ? closed(r.mo, it) : 0 }])) as typeof r.items }));
  }
  const view = openFirst(trRows, sp.closed === "1");
  // the 🧱 beside each order: green every BOM material entered, red none, yellow some
  // and each BOM's drawing & nesting mark (lib/domain/bomPrep.ts) — a failed read leaves the sheet without them
  // and the BOMs with no parts map (#268): their Parts # papers make no units
  const [materialMarks, prepMarks, noPartsMap, barTools] = await Promise.all([
    sees.material ? trackerMaterialMarks(view.rows).catch(() => ({})) : {},
    bomPrepMarks("TR", view.rows.map((r) => r.bom)).catch(() => ({})),
    bomsWithNoPartsMap(view.rows.map((r) => r.bom)).catch(() => []),
    barToolsFor(user, "TR"),
  ]);
  return (
    <>
      <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
      <PrintHeader title="Plan Tracker — Monthly" />
      <MasterTrackerTable
        {...view}
        materialMarks={materialMarks}
        prepMarks={prepMarks}
        noPartsMap={noPartsMap}
        prefs={prefs}
        // the orders and their numbers are the plan's and the engine's: nothing on an order is changed here
        features={user && hasPerm(user, "tracker.prep") ? ["tracker.prep"] : []}
        seeCloseout={sees.closeout}
        closeoutLog={canSeePath(hidden, "/closeout")}
        seeDelivered={sees.delivered}
        seeMaterial={sees.material}
        barTools={barTools}
        // Delivered / Finished go by the MTR (audit LOG-6); the shot blasting no order could take (LOG-7)
        mtrTo={eng?.mtrTo ?? null}
        papersTo={eng?.papersTo ?? null}
        countedTo={eng?.countedTo ?? null}
        shotUnplaced={eng?.shot.unplaced ?? null}
      />
    </>
  );
}

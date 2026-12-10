import { trackerMaterialMarks } from "@/lib/server/moMaterial";
import { getWeeklyPlanTracker } from "@/lib/server/weeklyPlanTracker";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import { WeeklyPlanTrackerTable } from "@/components/WeeklyPlanTrackerTable";
import { PrintHeader } from "@/components/PrintHeader";
import { getCurrentUser, hasPerm, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { linePermKey } from "@/lib/domain/permissions";
import { mayEditOrders } from "@/lib/server/orderEditRights";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { PageHead } from "@/components/ui";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { getActiveLine } from "@/lib/server/line";
import { lvClosedUnits } from "@/lib/server/lvTracker";
import { closedOf } from "@/lib/server/closeoutClosings";
import { engineTracker, engineWeekly } from "@/lib/server/tracking";
import { INTAKE_PERM } from "@/lib/tracking/intake";
import { ReportIntake } from "@/components/report/ReportIntake";
import { PlanUpload } from "@/components/report/PlanUpload";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { apiKeyOf } from "@/lib/server/ai/access";
import { factoryDayISO } from "@/lib/domain/dates";
import { getUserPrefs } from "@/lib/server/userPrefs";
import { LV_TRACKER_PREF_KEYS, TRACKER_PREF_KEYS } from "@/lib/domain/userPrefs";
import { openFirst } from "@/lib/domain/trackerSummary";
import { bomPrepMarks } from "@/lib/server/bomPrep";
import type { User } from "@prisma/client";

export const dynamic = "force-dynamic";

/** The sheet bar's tools (Beda 09-12 15:33: the old screens, with the new ideas added): "Read papers" — production
 *  and attendance read by the AI, checked, then recorded into the tracking engine's inputs, the one count every number
 *  here comes from — for whom records papers; "Plan orders" (D219, D220) — the TX monthly plan file or one order by
 *  hand, reviewed then confirmed into the plan list — for whom imports the transformer plan. The report's Excel file is on the Dashboard only (Beda 09-12 17:23). */
function barToolsFor(user: User | null, line: "TR" | "LV") {
  if (!user) return null;
  const record = hasPerm(user, INTAKE_PERM), ai = aiImportsOn() && !!apiKeyOf(), plan = line === "TR" && hasPerm(user, linePermKey("TR", "import")); // LV / MB plan files: not yet (D219)
  if (!record && !plan) return null;
  return (
    <>
      {record && <ReportIntake enabled={ai} offReason={!aiImportsOn() ? AI_IMPORTS_OFF : "There is no Claude API key: set ANTHROPIC_API_KEY and restart the app."} todayISO={factoryDayISO(new Date())} />}
      {plan && <PlanUpload />}
    </>
  );
}

// The tab reopens where it was left — the line and the plan's view with it
// (components/RememberLastVisit.tsx). What only a link names is not kept: the
// monthly sheet is the default view, and a plan number means nothing on it.
const SHEET_FORGETS = ["status", "view", "plan"];

// No page header — how the plan is doing lives on the home page (the
// planner's cockpit), and the title lives in the nav tab. The filter bar's Plan toggle
// switches between the two readings of "the plan":
//   monthly — the order registry, one row per MO, capped at the order qty
//   weekly  — one weekly plan day by day (this week's unless another is picked)
export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; plan?: string; closed?: string }>;
}) {
  // each line's Plan Tracker is a screen of its own, switched on and off apart
  const line = await getActiveLine();
  await guardTab("/tracker", line);
  const sp = await searchParams;
  // the line's sheets' parts switched off for this account: the Close-out column,
  // the Delivered column and the 🧱 — the ERP's closings and the 🧱 marks are
  // not even read for whom they are off
  const hidden = hiddenTabsOf(await getCurrentUser());
  // no Closed column: the sheet carries no ERP closings (the old ones were deleted 09-12), so it would only read empty
  const sees = { ...trackerPartsSeen(hidden, line), closeout: false };

  // The LV panels' side: one panel per row and its three stages (with the
  // press, on the parts pressed after their punch) — no Delivered column. It
  // only reads: every stage is recorded on its own Floor page.
  if (line === "LV") {
    const user = await getCurrentUser(); // already read by guardTab — cached
    // the rows are the tracking engine's MB and LV plans (lib/tracking/oldTracker.ts); the Closed column the ERP's closings
    const [eng, lvPrefs] = await Promise.all([engineTracker(), getUserPrefs(user?.id, LV_TRACKER_PREF_KEYS)]);
    let lvRows = eng?.lv ?? [];
    if (sees.closeout) {
      const closed = await closedOf(lvRows.map((r) => r.mo), "LV");
      lvRows = lvRows.map((r) => ({ ...r, closeoutClosed: lvClosedUnits(closed, r.mo, r.parts) }));
    }
    const lvView = openFirst(lvRows, sp.closed === "1");
    // each BOM's drawing & nesting mark (lib/domain/bomPrep.ts) — a failed read leaves the sheet without them
    const lvPrep = await bomPrepMarks("LV", lvView.rows.map((r) => r.bom)).catch(() => ({}));
    return (
      <>
        <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
        <PrintHeader title="Plan Tracker — LV Panels" />
        <LvTrackerTable
          {...lvView}
          prepMarks={lvPrep}
          canPrep={!!user && hasPerm(user, linePermKey("LV", "prep"))}
          canStatus={false}
          canPriority={false}
          seeCloseout={sees.closeout}
          canEdit={false}
          prefs={lvPrefs}
          barTools={barToolsFor(user, "LV")}
          // the numbers are the engine's: recorded through Read papers only (Beda 09-12, the one count), never typed here
          editableStages={[]}
          head={<>
            <PageHead title="Plan Tracker" sub="One row per panel or meter box order, every stage" />
          </>}
        />
      </>
    );
  }

  if (sp.view === "weekly") {
    // an unknown ?plan= falls back to this week's plan inside the loader
    // read-only: production is recorded on the monthly sheet
    // the sheet's Weekly Plan tab (W31..; ?plan= is its week number), the engine's progress (audit fix 2, 09-12); the old
    // plans only when there are no inputs or the tab has no week
    const data = (await engineWeekly(Number(sp.plan) || null)) ?? (await getWeeklyPlanTracker(Number(sp.plan) || null, { closeout: sees.closeout }));
    const prepMarks = await bomPrepMarks("TR", data.days.flatMap((d) => d.rows.map((r) => r.bom))).catch(() => ({}));
    return (
      <>
        {/* this week's plan is the default: kept as "this week", so the next plan opens by itself when its week begins */}
        <RememberLastVisit storageKey="tracker:last" keepLine forget={data.planNo === data.currentPlanNo ? ["status", "plan"] : ["status"]} />
        <PrintHeader title="Plan Tracker — Weekly" />
        <PageHead title="Plan Tracker" sub={`Weekly plan${data.planNo === null ? "" : ` ${data.planNo}`}, day by day`} />
        <WeeklyPlanTrackerTable
          data={data}
          lineSwitch={<LineSwitch />}
          seeCloseout={sees.closeout}
          seeDelivered={sees.delivered}
          canEdit={mayEditOrders(await getCurrentUser(), "TR")}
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
  const [materialMarks, prepMarks] = await Promise.all([
    sees.material ? trackerMaterialMarks(view.rows).catch(() => ({})) : {},
    bomPrepMarks("TR", view.rows.map((r) => r.bom)).catch(() => ({})),
  ]);
  return (
    <>
      <RememberLastVisit storageKey="tracker:last" keepLine forget={SHEET_FORGETS} />
      <PrintHeader title="Plan Tracker — Monthly" />
      <MasterTrackerTable
        {...view}
        materialMarks={materialMarks}
        prepMarks={prepMarks}
        prefs={prefs}
        // the orders and their numbers are the plan's and the engine's: nothing on an order is changed here
        features={user && hasPerm(user, "tracker.prep") ? ["tracker.prep"] : []}
        // every column reads; whoever holds the Plan Tracker's own key types every stage
        // here too (Delivered when they see it) — each stage is otherwise recorded on its Floor page
        editableDepts={[]}
        seeCloseout={sees.closeout}
        closeoutLog={canSeePath(hidden, "/closeout")}
        seeDelivered={sees.delivered}
        seeMaterial={sees.material}
        barTools={barToolsFor(user, "TR")}
        // Delivered / Finished go by the MTR (audit LOG-6); the shot blasting no order could take (LOG-7)
        mtrTo={eng?.mtrTo ?? null}
        papersTo={eng?.papersTo ?? null}
        shotUnplaced={eng?.shot.unplaced ?? null}
      />
    </>
  );
}

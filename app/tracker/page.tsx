import { getMasterTracker, getTrackerSheet } from "@/lib/server/masterTracker";
import { trackerMaterialMarks } from "@/lib/server/moMaterial";
import { getWeeklyPlanTracker, getWeekPlansAsking } from "@/lib/server/weeklyPlanTracker";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import { WeeklyPlanTrackerTable } from "@/components/WeeklyPlanTrackerTable";
import { PrintHeader } from "@/components/PrintHeader";
import { getCurrentUser, hasPerm, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { trackerWeekNeed } from "@/lib/domain/weeklyPlanView";
import { TRACKER_EDIT_ALL, linePermKey } from "@/lib/domain/permissions";
import { mayEditOrders } from "@/lib/server/orderEditRights";
import { DEPTS, DELIVERED_STAGE } from "@/lib/domain/constants";
import { LV_STAGES, LV_PRESS, LV_DELIVERED } from "@/lib/domain/lv";
import { getLooseOutput } from "@/lib/server/looseOutput";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { PageHead } from "@/components/ui";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { getActiveLine } from "@/lib/server/line";
import { getLvTracker, getLvTrackerWithCloseout } from "@/lib/server/lvTracker";
import { getUserPrefs } from "@/lib/server/userPrefs";
import { LV_TRACKER_PREF_KEYS, TRACKER_PREF_KEYS } from "@/lib/domain/userPrefs";
import { openFirst } from "@/lib/domain/trackerSummary";
import { bomPrepMarks } from "@/lib/server/bomPrep";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { photoDeptsOf } from "@/lib/server/photoOutput";
import { dailyRightsOf, recordsAnything } from "@/lib/server/dailySheet";
import { PhotoOutputReader } from "@/components/PhotoOutputReader";
import { DailySheetImport } from "@/components/DailySheetImport";
import { ShiftPicker } from "@/components/ShiftPicker";
import type { User } from "@prisma/client";

export const dynamic = "force-dynamic";

/** The sheet bar's recording tools, for whom they are open: "Read a photo" of
 *  a department's sheet (the departments or stages this person records, when
 *  the AI is open to them) and the daily report's Excel upload (whoever
 *  records a department, a stage or a shift log). Each records through the
 *  Floor's own rules; the sheet's cells still only read. */
async function barToolsFor(user: User | null, line: "TR" | "LV") {
  if (!user) return null;
  const ai = await aiVisibleFor(user);
  const photo = ai ? photoDeptsOf(user, line) : [];
  const sheet = recordsAnything(dailyRightsOf(user));
  // whoever records here picks the shift every record goes on (spec #130)
  const canType = hasPerm(user, TRACKER_EDIT_ALL);
  if (!photo.length && !sheet && !canType) return null;
  return <><ShiftPicker />{photo.length > 0 && <PhotoOutputReader depts={photo} line={line} iconOnly />}{sheet && <DailySheetImport line={line} iconOnly />}</>;
}

// The tab reopens where it was left — the line and the plan's view with it
// (components/RememberLastVisit.tsx). What only a link names is not kept: the
// monthly sheet is the default view, and a plan number means nothing on it.
const SHEET_FORGETS = ["status", "view", "plan"];

// The tracker types each line's FIRST stage (Fab; the panels' Punch, with
// its Press) and the panels' Bend, each behind that department's own key;
// every stage after the first is recorded on its Floor page, on what the one
// before handed over — the panels' Bending on either. The
// order-level features each carry their own key.
const FEATURE_KEYS = ["tracker.status", "tracker.components", "tracker.qty", "tracker.priority", "tracker.push", "tracker.prep"];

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
  const sees = trackerPartsSeen(hidden, line);

  // The LV panels' side: one panel per row and its three stages (with the
  // press, on the parts pressed after their punch) — no Delivered column. It
  // only reads: every stage is recorded on its own Floor page.
  if (line === "LV") {
    const user = await getCurrentUser(); // already read by guardTab — cached
    const [lvRows, lvPrefs] = await Promise.all([sees.closeout ? getLvTrackerWithCloseout() : getLvTracker(), getUserPrefs(user?.id, LV_TRACKER_PREF_KEYS)]);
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
          canStatus={!!user && hasPerm(user, linePermKey("LV", "status"))}
          canPriority={!!user && hasPerm(user, linePermKey("LV", "priority"))}
          seeCloseout={sees.closeout}
          canEdit={mayEditOrders(user, "LV")}
          prefs={lvPrefs}
          barTools={await barToolsFor(user, "LV")}
          editableStages={user && hasPerm(user, TRACKER_EDIT_ALL) ? [...LV_STAGES, LV_PRESS, LV_DELIVERED] : []}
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
    const data = await getWeeklyPlanTracker(Number(sp.plan) || null, { closeout: sees.closeout });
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
  const [trRows, prefs, loose, weeks] = await Promise.all([sees.closeout ? getTrackerSheet() : getMasterTracker(), getUserPrefs(user?.id, TRACKER_PREF_KEYS), getLooseOutput(), getWeekPlansAsking()]);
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
        features={user ? [...FEATURE_KEYS.filter((k) => hasPerm(user, k)), ...(user.isAdmin ? ["admin"] : []), ...(mayEditOrders(user, "TR") ? ["order.edit"] : [])] : []}
        // every column reads; whoever holds the Plan Tracker's own key types every stage
        // here too (Delivered when they see it) — each stage is otherwise recorded on its Floor page
        editableDepts={user && hasPerm(user, TRACKER_EDIT_ALL) ? [...DEPTS, ...(sees.delivered ? [DELIVERED_STAGE] : [])] : []}
        seeCloseout={sees.closeout}
        closeoutLog={canSeePath(hidden, "/closeout")}
        seeDelivered={sees.delivered}
        seeMaterial={sees.material}
        weekNeeds={weeks.map(trackerWeekNeed)}
        loose={loose}
        barTools={await barToolsFor(user, "TR")}
      />
    </>
  );
}

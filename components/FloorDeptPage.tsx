import { Factory } from "lucide-react";
import { LiftedBar } from "@/components/FilterControls";
import { PageHead } from "@/components/ui";
import { PrintHeader } from "@/components/PrintHeader";
import { FloorList } from "@/components/FloorList";
import { EmptyState } from "@/components/primitives";
import { formatDate } from "@/lib/domain/format";
import { factoryDayISO } from "@/lib/domain/dates";
import { canEditDept, getCurrentUser, hasPerm } from "@/lib/server/auth";
import { getFabFloorList, getFloorList, getLvFloorList } from "@/lib/server/floorList";
import { getRecordingCalendar } from "@/lib/server/recordingSlot";
import { RecordingSlotChip } from "@/components/RecordingSlotChip";
import { TRACKER_RECORD_DEPT, isFloorRecordDept } from "@/lib/domain/constants";
import { isLvFloorStage, lvDeptPermKey, type LvStage } from "@/lib/domain/lv";
import { reminderDeptLabel, reminderReceivers, reminderTargets, type ReminderLine } from "@/lib/domain/floorReminder";
import { openRemindersFor, sentReminders } from "@/lib/server/floorReminders";
import { FloorReminderTools } from "@/components/FloorReminders";

/** A department with a page on the Floor. */
export type FloorDept = "Cut" | "Welding" | "Painting" | "ShotBlast";

// A department's page on the Floor: its lines — what the department before
// handed over and it has not done yet (lib/server/floorList.ts). Fabrication,
// the transformers' first stage, records here AND on the Plan Tracker: its
// page is what the weekly plans ask of it by today, the backlog with it. The
// panels' Punching is recorded on the LV Plan Tracker: its page has no lines,
// only the reminders.
//
// Every page carries the Floor's reminders (components/FloorReminders.tsx) in
// its bar, for whoever records here: the button that reminds a department
// before this one of pieces it has not recorded, and the count of the
// reminders waiting on this department.

export async function FloorDeptPage({ dept, title, sub, lvStage }: {
  /** The department — on an LV page, the bay the panel stage works in. */
  dept: FloorDept;
  title: string;
  sub: string;
  /** On an LV page, the panel stage it is for: its key records here in place of the bay's own. */
  lvStage?: LvStage;
}) {
  const dayISO = factoryDayISO(new Date());
  const user = await getCurrentUser();
  const canEdit = !!user && (lvStage ? hasPerm(user, lvDeptPermKey(lvStage)) : canEditDept(user, dept));
  const head = (
    <>
      <PrintHeader title={title} stamped />
      <PageHead title={title} sub={`${sub} · ${formatDate(dayISO)}`} />
    </>
  );
  // the lines this department records — none on the panels' first stage
  const fab = !lvStage && dept === TRACKER_RECORD_DEPT;
  const records = lvStage ? isLvFloorStage(lvStage) : fab || isFloorRecordDept(dept);
  // the reminders: this department's name in the ledger, the ones before it
  // it can remind, and whether a later one can remind it
  const remindLine: ReminderLine = lvStage ? "LV" : "TR";
  const remindDept = lvStage ?? dept;
  // only whoever records here sends one — or reads what waits on the department
  const targets = canEdit ? reminderTargets(remindLine, remindDept) : [];
  const reminded = !!user && canEdit && reminderReceivers(remindLine).includes(remindDept);
  const [lines, calendar, incoming, sent] = await Promise.all([
    lvStage ? (isLvFloorStage(lvStage) ? getLvFloorList(lvStage, dayISO) : null) : fab ? getFabFloorList(dayISO) : isFloorRecordDept(dept) ? getFloorList(dept, dayISO, { preview: canEdit }) : null,
    // whoever records sees the day and shift a figure typed now lands on
    canEdit && records ? getRecordingCalendar() : null,
    // the bar's own read of this person's open reminders (shared in the request), narrowed to this department
    reminded ? openRemindersFor(user).then((all) => all.filter((r) => r.line === remindLine && r.toDept === remindDept).length) : 0,
    targets.length > 0 ? sentReminders(remindLine, remindDept) : [],
  ]);
  const tools = incoming > 0 || targets.length > 0 ? <FloorReminderTools line={remindLine} dept={remindDept} targets={targets} incoming={incoming} sent={sent} /> : undefined;
  if (lines) return <>{head}<FloorList data={lines} canEdit={canEdit} slotChip={calendar ? <RecordingSlotChip {...calendar} /> : undefined} tools={tools} /></>;
  // a page with no lines (the panels' Punching) carries the reminders in a bar of its own
  return (
    <>
      {head}
      {tools && (
        <LiftedBar className="no-print toolbar toolbar-row">
          <span className="text-sm text-muted">The next department holds pieces {reminderDeptLabel(remindLine, remindDept)} has not recorded</span>
          <span className="ms-auto flex flex-wrap items-center gap-2">{tools}</span>
        </LiftedBar>
      )}
      <EmptyState icon={<Factory size={22} aria-hidden />} title="Recorded on the Plan Tracker" hint={`${title} has no lines on the Floor — its production is recorded on the Plan Tracker.`} />
    </>
  );
}

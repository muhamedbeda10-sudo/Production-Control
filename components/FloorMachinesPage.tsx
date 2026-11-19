import { Factory } from "lucide-react";
import { PageHead } from "@/components/ui";
import { PrintHeader } from "@/components/PrintHeader";
import { MachineBoard } from "@/components/MachineBoard";
import { FloorList } from "@/components/FloorList";
import { EmptyState } from "@/components/primitives";
import { PageLink } from "@/components/PageLink";
import { formatDate } from "@/lib/domain/format";
import { factoryDayISO } from "@/lib/domain/dates";
import { getCurrentPlanNo, getSettings } from "@/lib/server/data";
import { canEditDept, getCurrentUser, hasPerm } from "@/lib/server/auth";
import { getDeptBoardLines, getMachineBoard, type BoardDept } from "@/lib/server/machineBoard";
import { getFabFloorList, getFloorList, getLvFloorList } from "@/lib/server/floorList";
import { getRecordingCalendar } from "@/lib/server/recordingSlot";
import { RecordingSlotChip } from "@/components/RecordingSlotChip";
import { TRACKER_RECORD_DEPT, isFloorRecordDept } from "@/lib/domain/constants";
import { isLvFloorStage, lvDeptPermKey, type LvStage } from "@/lib/domain/lv";
import { reminderDeptLabel, reminderReceivers, reminderTargets, type ReminderLine } from "@/lib/domain/floorReminder";
import { openRemindersFor, sentReminders } from "@/lib/server/floorReminders";
import { FloorReminderTools } from "@/components/FloorReminders";

// A department's page on the Floor. Every department after a line's first
// records HERE: its page is its lines — what the department before handed
// over and it has not done yet — and nothing else (the owner's call: no
// machine board on a page that only records). Fabrication, the transformers'
// first stage, records here AND on the Plan Tracker: its page is its machine
// board — what each machine runs now, what waits behind it and how loaded it
// is — and under it what the weekly plans ask of it by today, the backlog
// with it (the owner's call: the machines first). The panels' Punching is recorded on the Plan Tracker: its page is the
// machine board alone (the punches carry the panels beside the transformers'
// sheet jobs: one physical floor).
//
// Every page carries the Floor's reminders (components/FloorReminders.tsx) in
// its bar, for whoever records here: the button that reminds a department
// before this one of pieces it has not recorded, and the count of the
// reminders waiting on this department.

export async function FloorMachinesPage({ dept, title, sub, lvStage }: {
  /** The department — on a first stage's page, the bay whose machines it shows. */
  dept: BoardDept;
  title: string;
  sub: string;
  /** On an LV page, the panel stage it is for: its key records here (and, on
   *  Punching, works the bay's machines) in place of the bay's own. */
  lvStage?: LvStage;
}) {
  const dayISO = factoryDayISO(new Date());
  const [settings, user] = await Promise.all([getSettings(), getCurrentUser()]);
  const canEdit = !!user && (lvStage ? hasPerm(user, lvDeptPermKey(lvStage)) : canEditDept(user, dept));
  const head = (
    <>
      <PrintHeader title={title} stamped />
      <PageHead title={title} sub={`${sub} · ${formatDate(dayISO)}`} />
    </>
  );
  // the lines this department records (lib/server/floorList.ts) — none on the
  // panels' first stage; they stand whether or not the plant plans by machine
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
  const list = lines && <FloorList data={lines} canEdit={canEdit} slotChip={calendar ? <RecordingSlotChip {...calendar} /> : undefined} tools={tools} />;
  // a later department's page is its lines and nothing else
  if (list && !fab) return <>{head}{list}</>;
  // a page with no lines (the panels' Punching) carries the reminders in a bar of its own
  const toolBar = !list && tools ? (
    <div className="no-print toolbar toolbar-row">
      <span className="text-sm text-muted">The next department holds pieces {reminderDeptLabel(remindLine, remindDept)} has not recorded</span>
      <span className="ms-auto flex flex-wrap items-center gap-2">{tools}</span>
    </div>
  ) : null;

  if (!settings.machinePlanning) {
    // Fabrication's lines stand without its machines
    return list ? <>{head}{list}</> : (
      <>
        {head}
        {toolBar}
        <EmptyState icon={<Factory size={22} aria-hidden />} title="Machine planning is off" hint="The Floor shows the machines only while the plant plans by machine — an admin turns it on under Admin → Settings. Production is recorded on the Plan Tracker." action={<PageLink admin href="/admin/settings">Open Settings</PageLink>} />
      </>
    );
  }
  // the fabrication machines carry sheet jobs filed against the week's plan
  const planNo = dept === "Cut" ? ((await getCurrentPlanNo()) ?? 0) : 0;
  const board = await getMachineBoard(dept, await getDeptBoardLines(dept, dayISO), dayISO, planNo);
  return (
    <>
      {head}
      {toolBar}
      {board.machines.length > 0 || board.cards.length > 0 ? (
        <MachineBoard board={board} canEdit={canEdit} canManage={!!user && hasPerm(user, "machines.manage")} />
      ) : list ? null : (
        <EmptyState icon={<Factory size={22} aria-hidden />} title="No machines here yet" hint="An admin adds them under Admin Tools → Machines & Lines." action={user && hasPerm(user, "machines.manage") ? <PageLink href="/admin/machines">Add machines</PageLink> : undefined} />
      )}
      {/* Fabrication's lines, under its machines */}
      {list}
    </>
  );
}

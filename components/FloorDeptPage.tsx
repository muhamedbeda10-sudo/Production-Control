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
import { DELIVERED_STAGE, TRACKER_RECORD_DEPT, isFloorRecordDept } from "@/lib/domain/constants";
import { photoDeptsOf } from "@/lib/server/photoOutput";
import { aiImportsOn } from "@/lib/server/aiImports";
import { lvDeptPermKey, lvPermKey, type LvStage } from "@/lib/domain/lv";
import { PhotoOutputReader } from "@/components/PhotoOutputReader";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { reminderDeptLabel, reminderReceivers, reminderTargets, type ReminderLine } from "@/lib/domain/floorReminder";
import { openRemindersFor, sentReminders } from "@/lib/server/floorReminders";
import { FloorReminderTools } from "@/components/FloorReminders";
import { bomPrepMarks } from "@/lib/server/bomPrep";

/** A department with a page on the Floor. */
export type FloorDept = "Cut" | "Welding" | "Painting" | "ShotBlast" | "Delivered";

// A department's page on the Floor: its lines — what the department before
// handed over and it has not done yet (lib/server/floorList.ts). Fabrication,
// the transformers' first stage, records here AND on the Plan Tracker: its
// page is what the weekly plans ask of it by today, the backlog with it.
// Every panel stage records on its own page — Punching (with a pressed
// part's press), Bending, Painting — and the LV Plan Tracker only reads; the
// panels' "Read a photo" sits in its stage's bar here.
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
  // the transformers' first stage: its lines are the weekly plan's
  const fab = !lvStage && dept === TRACKER_RECORD_DEPT;
  // the reminders: this department's name in the ledger, the ones before it
  // it can remind, and whether a later one can remind it
  const remindLine: ReminderLine = lvStage ? "LV" : "TR";
  const remindDept = lvStage ?? dept;
  // only whoever records here sends one — or reads what waits on the department
  const targets = canEdit ? reminderTargets(remindLine, remindDept) : [];
  const reminded = !!user && canEdit && reminderReceivers(remindLine).includes(remindDept);
  const [lines, incoming, sent] = await Promise.all([
    lvStage ? getLvFloorList(lvStage, dayISO) : fab ? getFabFloorList(dayISO) : isFloorRecordDept(dept) || dept === DELIVERED_STAGE ? getFloorList(dept, dayISO, { preview: canEdit }) : null,
    // the bar's own read of this person's open reminders (shared in the request), narrowed to this department
    reminded ? openRemindersFor(user).then((all) => all.filter((r) => r.line === remindLine && r.toDept === remindDept).length) : 0,
    targets.length > 0 ? sentReminders(remindLine, remindDept) : [],
  ]);
  // "Read a photo": the page's own department (a panel stage), for whoever
  // records it, when the AI is open to them — the Plan Trackers only read
  const photoDept = lvStage ?? dept;
  const photo = !!user && aiImportsOn() && (lvStage ? hasPerm(user, lvPermKey(lvStage)) : photoDeptsOf(user).includes(dept)) && (await aiVisibleFor(user));
  const reminders = incoming > 0 || targets.length > 0 ? <FloorReminderTools line={remindLine} dept={remindDept} targets={targets} incoming={incoming} sent={sent} /> : null;
  const tools = photo || reminders ? <>{photo && <PhotoOutputReader depts={[photoDept]} line={lvStage ? "LV" : "TR"} />}{reminders}</> : undefined;
  // the first stage's page (Fabrication; the panels' Punching) reads each BOM's
  // drawing & nesting mark — what the cutting waits on; marked on the Plan Tracker
  const prepLine = fab ? "TR" : lvStage === "Punching" ? "LV" : null;
  const prepMarks = lines && prepLine ? await bomPrepMarks(prepLine, lines.lines.map((l) => l.bom)).catch(() => ({})) : undefined;
  if (lines) return <>{head}<FloorList data={lines} canEdit={canEdit} tools={tools} prepMarks={prepMarks} /></>;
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

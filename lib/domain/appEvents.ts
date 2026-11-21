import { deptLabel } from "./constants";

// What happens in the app that someone may want to hear of the moment it
// happens — the list an "on event" automation picks from. Each is recorded
// by the app's own action once it has done what was asked (lib/server/
// events.ts), with who did it, what it was about, and a sentence that says it.

export const APP_EVENT_TYPES = [
  "output.recorded",
  "order.closed",
  "order.reopened",
  "order.held",
  "order.released",
  "order.edited",
  "order.pushed",
  "order.deleted",
  "work.returned",
  "work.redelivered",
  "worklist.noted",
  "floor.reminded",
  "machine.stopped",
  "dailylog.changed",
  "shifts.saved",
  "closeout.noted",
  "closeout.status",
  "consumables.issued",
  "powder.scrap",
  "material.imported",
  "material.actual",
  "plan.imported",
  "calendar.changed",
  "task.given",
  "task.done",
  "task.approved",
  "task.returned",
  // retired: rows are born from the floor's closings (never typed or imported), and the
  // Parent MO read, the material rules, Physical Material and machine planning are gone
  "closeout.logged",
  "closeout.imported",
  "material.parents",
  "material.rule",
  "physical.changed",
  "machine.assigned",
  "manual.added",
  "manual.done",
] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export interface AppEventDef {
  label: string;
  group: "Production" | "Orders" | "Quality" | "Stores" | "Plans" | "Tasks";
  /** What it covers, for the person choosing and for the assistant. */
  desc: string;
  /** No longer raised by the app. Kept so automations saved with it still
   *  read and save; not offered when choosing a new one. */
  retired?: true;
}

export const APP_EVENTS: Record<AppEventType, AppEventDef> = {
  "output.recorded": { label: "Output recorded", group: "Production", desc: "Someone records output — on a worklist, the Plan Tracker, the Daily log or the LV panels. The sentence names the department, the order and the quantity." },
  "order.closed": { label: "Order closed", group: "Orders", desc: "An order (MO) is closed — on the Plan Tracker, or by a monthly import that takes it off the plan." },
  "order.reopened": { label: "Order reopened", group: "Orders", desc: "A closed order is reopened." },
  "order.held": { label: "Order put on hold", group: "Orders", desc: "An order is put on hold, with the reason given." },
  "order.released": { label: "Order released from hold", group: "Orders", desc: "An order on hold is released." },
  "order.edited": { label: "Order changed", group: "Orders", desc: "An order's plan is changed — its plan quantity (typed, or a held-back import figure used), a spec column (Fins, Colour, CRC size, SFM), its components, PRIORITY put on or taken off, a plan month taken off, or the row edited on the Orders Registry. The sentence names the order and what changed." },
  "order.pushed": { label: "Order pushed to a worklist", group: "Production", desc: "Someone pushes an order's quantities to a department's worklist from the Plan Tracker (or clears its push), or Fabrication puts work outside the weekly plan on its own list. The sentence names the order, the department and the pieces." },
  "order.deleted": { label: "Orders deleted", group: "Orders", desc: "Orders are deleted from the Orders Registry." },
  "work.returned": { label: "Work returned to the department before", group: "Production", desc: "A department sends pieces back to the one before it (rework), with the reason." },
  "work.redelivered": { label: "Returned work delivered again", group: "Production", desc: "Pieces sent back for rework are delivered again, fixed, by the department they went back to." },
  "worklist.noted": { label: "Note added on a worklist", group: "Production", desc: "Someone adds a note (or photos) to a line of a department's worklist — missing parts, a defect, a disputed count. The sentence names the department, the order and quotes the note." },
  "floor.reminded": { label: "Floor reminder sent", group: "Production", desc: "A department reminds one before it, from its Floor page, to record pieces it already holds — the sentence names both departments, the BOM (and the MO when one is named), the component and the quantity. Also raised when the department reminded dismisses it, with its reason." },
  "machine.assigned": { label: "Work put on a machine (retired)", group: "Production", desc: "No longer raised: work is no longer planned onto machines.", retired: true },
  "machine.stopped": { label: "Machine stop recorded", group: "Production", desc: "A machine stop is recorded on the shift log — the sentence names the machine, the hours it stood and why (breakdown, no material, setup …)." },
  "manual.added": { label: "Manual job added (retired)", group: "Production", desc: "No longer raised: the manual (sheet) jobs were removed.", retired: true },
  "manual.done": { label: "Manual job done (retired)", group: "Production", desc: "No longer raised: the manual (sheet) jobs were removed.", retired: true },
  "dailylog.changed": { label: "Daily log changed", group: "Production", desc: "A Daily log entry is edited, re-dated, put on another shift or deleted, or a Daily log sheet is imported. (A new entry is “Output recorded”.)" },
  "shifts.saved": { label: "Shift roster saved", group: "Production", desc: "A day's shift roster is saved or cleared on the Shifts tab." },
  "closeout.noted": { label: "Note added on the Close-out log", group: "Orders", desc: "Someone adds a note to a row of the close-out log — the sentence names the ERP MO (or the product, while it has none) and quotes the note." },
  "closeout.status": { label: "Close-out log status changed", group: "Orders", desc: "A row of the close-out log moves to another status — Done, Cancelled, MO to be close … The sentence names the ERP MO and the new status." },
  "consumables.issued": { label: "Consumables handed out", group: "Stores", desc: "Consumables are handed out from the store — the sentence says when it was over the limit." },
  "powder.scrap": { label: "Powder scrap recorded", group: "Stores", desc: "Powder scrap is recorded, corrected or deleted on Consumables." },
  "material.imported": { label: "Material sheet uploaded", group: "Stores", desc: "A Material sheet is uploaded — the sentence says how many rows changed." },
  "material.actual": { label: "Material actual entered", group: "Stores", desc: "The material per unit of an MO or a BOM's MOs is set or changed (or an old entry is removed) from the 🧱 on the Plan Tracker — the sentence names the MO or BOM, the component and the figures." },
  "plan.imported": { label: "A plan imported", group: "Plans", desc: "A monthly or weekly plan is imported." },
  "calendar.changed": { label: "Factory calendar changed", group: "Plans", desc: "A holiday is added to or removed from the factory calendar." },
  "task.given": { label: "Task given", group: "Tasks", desc: "Someone gives a task (its title and who to)." },
  "task.done": { label: "Task marked done", group: "Tasks", desc: "Someone marks a task done, for its giver to review." },
  "task.approved": { label: "Task approved", group: "Tasks", desc: "A task's giver approves it." },
  "task.returned": { label: "Task returned for rework", group: "Tasks", desc: "A task's giver returns it for rework." },
  "closeout.logged": { label: "Close-out logged (retired)", group: "Orders", desc: "No longer raised: a row is born from a painting or shot-blast closing (Output recorded).", retired: true },
  "closeout.imported": { label: "Close-out sheet imported (retired)", group: "Orders", desc: "No longer raised: the Close-out sheet import was removed.", retired: true },
  "material.parents": { label: "Material Parent MOs read (retired)", group: "Stores", desc: "No longer raised: the Parent MO look-up was removed.", retired: true },
  "material.rule": { label: "Material rule changed (retired)", group: "Stores", desc: "No longer raised: the material rules were removed.", retired: true },
  "physical.changed": { label: "Physical material changed (retired)", group: "Stores", desc: "No longer raised: the Physical Material screen was removed.", retired: true },
};

export const isAppEventType = (s: string): s is AppEventType => (APP_EVENT_TYPES as readonly string[]).includes(s);

/** The screen an event's data lives on: a person who does not see that
 *  screen is not told of its events either (lib/domain/tabs.ts ids). */
export const EVENT_TAB: Partial<Record<AppEventType, string>> = {
  "closeout.noted": "closeout",
  "closeout.status": "closeout",
  "consumables.issued": "consumables",
  "powder.scrap": "consumables",
  "material.imported": "material",
  "material.actual": "tracker",
  "plan.imported": "orders",
  "order.deleted": "orders",
  "calendar.changed": "calendar",
  "machine.stopped": "shifts",
  "shifts.saved": "shifts",
  "dailylog.changed": "handover",
};

/** A task's events are its people's own: only someone on the task hears of them. */
export const isTaskEvent = (t: AppEventType): boolean => t.startsWith("task.");

/** One event as an automation sees it. */
export interface AppEventView {
  id: number;
  type: AppEventType;
  at: string;
  actorId: number | null;
  actorName: string;
  /** A task's event: its giver and its people — the only ones it may reach. */
  participants?: number[];
  /** Recorded by an automation's own run (a task it gave, say). */
  byAutomation?: boolean;
  /** What it is about — an MO, a tank, a task — when there is one thing. */
  subject: string | null;
  /** The sentence: "Sara closed SF01/MO/06326". */
  summary: string;
}

/** Whether an "on event" automation's filters let this event through: one of
 *  its kinds, by one of its people (none named = anyone), and — when it has
 *  one — the words it looks for, in what the event is about or its sentence. */
export function eventMatches(
  rule: { eventTypes: readonly string[]; eventActorIds: readonly number[]; eventMatch: string | null },
  e: Pick<AppEventView, "type" | "actorId" | "subject" | "summary">,
): boolean {
  if (!rule.eventTypes.includes(e.type)) return false;
  if (rule.eventActorIds.length > 0 && (e.actorId === null || !rule.eventActorIds.includes(e.actorId))) return false;
  const want = (rule.eventMatch ?? "").trim().toLowerCase();
  if (!want) return true;
  return `${e.subject ?? ""} ${e.summary}`.toLowerCase().includes(want);
}

/** The event as the row a message or a report is written from. */
export function eventRow(e: AppEventView, at: string): Record<string, unknown> {
  return { when: at, who: e.actorName, what: APP_EVENTS[e.type].label, about: e.subject ?? "", detail: e.summary };
}

/** Output as an event says it: "Recorded 5 × TANK on SF01/MO/1 — Welding",
 *  or a correction down, with the total it leaves. */
export function outputSentence(o: { qty: number; item: string; on: string; stage: string; total?: number | null }): string {
  const where = `${o.item} on ${o.on} — ${deptLabel(o.stage)}`;
  const total = o.total !== undefined && o.total !== null ? ` (total now ${o.total})` : "";
  return o.qty >= 0 ? `Recorded ${o.qty} × ${where}${total}` : `Took ${-o.qty} × ${where} off${total}`;
}

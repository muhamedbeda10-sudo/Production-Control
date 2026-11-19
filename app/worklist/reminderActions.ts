"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { userMessage } from "@/lib/server/errors";
import { emitEvent } from "@/lib/server/events";
import { closeReminder, createReminder, openReminder, openRemindersFor, reminderOptions } from "@/lib/server/floorReminders";
import {
  REMINDER_GONE, REMINDER_NOTE_MAX, isReminderLine, isReminderPair, reminderDeptLabel, reminderPath, reminderPermKey, reminderSentence, reminderWhat,
  type ReminderOption, type ReminderView,
} from "@/lib/domain/floorReminder";

// The Floor's reminders (lib/domain/floorReminder.ts): a department that
// holds pieces the one before it has not recorded reminds it from its Floor
// page. Sending and taking back need the sender department's record key;
// reading the popup and dismissing need the key of the department reminded.

const NOT_LOGGED_IN = "You are not logged in — refresh the page.";
const NO_PERMISSION = "You do not have permission for this action — ask the admin.";

interface ReminderActionResult {
  ok: boolean;
  error?: string;
  /** How many people the reminder reached. */
  sentTo?: number;
  id?: number;
}

/** Both departments' Floor pages show the reminder's counts. */
function redraw(fromDept: string, toDept: string) {
  revalidatePath(reminderPath(fromDept));
  revalidatePath(reminderPath(toDept));
}

/** What `fromDept` can remind `toDept` of: the open orders `toDept` has not fully recorded. */
export async function floorReminderOptions(line: string, fromDept: string, toDept: string): Promise<{ ok: boolean; error?: string; options?: ReminderOption[] }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: NOT_LOGGED_IN };
    if (!isReminderLine(line) || !isReminderPair(line, fromDept, toDept)) return { ok: false, error: "Invalid department." };
    if (!hasPerm(user, reminderPermKey(line, fromDept))) return { ok: false, error: NO_PERMISSION };
    return { ok: true, options: await reminderOptions(line, fromDept, toDept) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the orders") };
  }
}

/** Send a reminder from a department's Floor page to a department before it. */
export async function sendFloorReminder(formData: FormData): Promise<ReminderActionResult> {
  try {
    const line = String(formData.get("line") ?? "");
    const fromDept = String(formData.get("fromDept") ?? "");
    const toDept = String(formData.get("toDept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const qty = Number(formData.get("qty"));
    const note = String(formData.get("note") ?? "").trim();

    const user = await getCurrentUser();
    if (!user) return { ok: false, error: NOT_LOGGED_IN };
    if (!isReminderLine(line) || !isReminderPair(line, fromDept, toDept)) return { ok: false, error: "Invalid department." };
    if (!hasPerm(user, reminderPermKey(line, fromDept))) return { ok: false, error: NO_PERMISSION };
    if (!bom && !mo) return { ok: false, error: line === "LV" ? "Pick the panel's order." : "Pick the BOM." };
    if (note.length > REMINDER_NOTE_MAX) return { ok: false, error: `Keep the note under ${REMINDER_NOTE_MAX} characters.` };

    const r = await createReminder(user, { line, fromDept, toDept, bom, mo: mo || null, item, qty, note });
    if (!r.ok) return r;
    redraw(fromDept, toDept);
    await emitEvent({
      type: "floor.reminded", subject: r.reminder.mo || r.reminder.bom,
      summary: `Reminded ${reminderDeptLabel(line, toDept)}: ${reminderSentence(r.reminder)}${note ? ` "${note}"` : ""}`,
      data: { reminderId: r.id, line, fromDept, toDept, bom: r.reminder.bom, mo: r.reminder.mo, item, qty },
    });
    return { ok: true, id: r.id, sentTo: r.sentTo };
  } catch (e) {
    return { ok: false, error: userMessage(e, "send the reminder") };
  }
}

/** Settle an open reminder by hand: dismissed by the department reminded —
 *  with the reason, which the sender is told — or taken back by the sender's
 *  department. The key is that department's, read off the reminder itself. */
async function closeByHand(id: number, status: "dismissed" | "cancelled", reason = ""): Promise<ReminderActionResult> {
  const dismissing = status === "dismissed";
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: NOT_LOGGED_IN };
    const why = String(reason ?? "").trim();
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid reminder." };
    if (dismissing && !why) return { ok: false, error: "Write the reason — the department that sent it needs to know." };
    if (why.length > REMINDER_NOTE_MAX) return { ok: false, error: `Keep the reason under ${REMINDER_NOTE_MAX} characters.` };
    const row = await openReminder(id);
    if (!row || !isReminderLine(row.line)) return { ok: false, error: REMINDER_GONE };
    if (!hasPerm(user, reminderPermKey(row.line, dismissing ? row.toDept : row.fromDept))) return { ok: false, error: NO_PERMISSION };
    const r = await closeReminder(user, row, status, why);
    if (!r.ok) return r;
    redraw(row.fromDept, row.toDept);
    if (dismissing) {
      await emitEvent({
        type: "floor.reminded", subject: row.mo || row.bom,
        summary: `Dismissed ${reminderDeptLabel(row.line, row.fromDept)}'s reminder to record ${reminderWhat(r.reminder)} at ${reminderDeptLabel(row.line, row.toDept)}: "${r.reminder.closeNote}"`,
        data: { reminderId: row.id, status },
      });
    }
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: userMessage(e, dismissing ? "dismiss the reminder" : "take the reminder back") };
  }
}

/** The department reminded says the pieces are not its to record — with the reason, which the sender is told. */
export async function dismissFloorReminder(id: number, reason: string): Promise<ReminderActionResult> {
  return closeByHand(id, "dismissed", reason);
}

/** The sender's department takes a reminder back while it still waits. */
export async function cancelFloorReminder(id: number): Promise<ReminderActionResult> {
  return closeByHand(id, "cancelled");
}

/** The open reminders waiting on the departments this person records at — the popup's list. */
export async function loadFloorReminders(): Promise<{ ok: boolean; items: ReminderView[] }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, items: [] };
    return { ok: true, items: await openRemindersFor(user) };
  } catch (e) {
    console.error("floor reminders: could not read the popup's list", e);
    return { ok: false, items: [] };
  }
}

import "server-only";
import { hasPerm } from "@/lib/server/auth";
import { checkReminder, openReminder, recentReminders, type ReminderInput } from "@/lib/server/floorReminders";
import { cancelFloorReminder, sendFloorReminder } from "@/app/worklist/reminderActions";
import { DEPTS } from "@/lib/domain/constants";
import {
  REMINDER_NOTE_MAX, REMINDER_QTY_MAX, isReminderLine, reminderDeptLabel, reminderItemLabel, reminderOutcome, reminderPermKey, reminderReceivers, reminderTab,
  reminderTargets, reminderWhat,
  type ReminderLine, type ReminderView,
} from "@/lib/domain/floorReminder";
import { LV_STAGES } from "@/lib/domain/lv";
import { formOf, type ReadTool, type ToolCtx, type WriteTool } from "./types";

// The Floor's reminders for the assistant (lib/domain/floorReminder.ts): what
// waits on each department, and sending one for the person — a department
// that holds pieces the one before it has not recorded. Sending runs the
// Floor page's own action as the person; the undo takes the reminder back.

const NOT_OPEN = "That Floor page is not opened for this person, so the assistant cannot work on it for them.";

/** Whether a department's Floor page is hidden from the person. */
const pageHidden = (ctx: ToolCtx, line: ReminderLine, dept: string) => ctx.hidden.has(reminderTab(line, dept) ?? "");

const viewOut = (r: ReminderView) => ({
  id: r.id, line: r.line, from: r.fromDept, to: r.toDept, bom: r.bom, ...(r.mo ? { mo: r.mo } : {}), item: r.item, name: r.itemLabel,
  qty: r.qty, recordedSince: r.recorded, ...(r.note ? { note: r.note } : {}), status: r.status, outcome: reminderOutcome(r),
  sentBy: r.byName, sentAt: r.atISO, ...(r.closedAtISO ? { settledAt: r.closedAtISO } : {}),
});

export const getFloorRemindersTool: ReadTool<{ days?: number }> = {
  kind: "read",
  name: "get_floor_reminders",
  title: "Reading the Floor's reminders",
  description:
    "The Floor's reminders: a department that holds pieces the department before it has NOT recorded (so they are on none of its lines) reminds that department from its Floor page — BOM, component (the panels: the order and its part), pieces, a note. Returns every reminder still waiting and the ones sent in the last `days` (default 7): who holds the pieces (from), who must record them (to), how many, how many were recorded since, and how each ended — recorded (the department recorded that many more: read off the Daily log, nobody ticks it), dismissed (with the reason) or cancelled (taken back). Use it for \"what is Welding waiting on Fabrication to record\", \"which reminders are open\", \"why is this line not on my Floor page\".",
  schema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 60, description: "How far back the settled ones go (default 7). The waiting ones are always listed." } }, additionalProperties: false },
  tabs: [],
  status: () => "Reading the Floor's reminders",
  async run(i, ctx) {
    const rows = (await recentReminders(i.days ?? 7)).filter((r) => !pageHidden(ctx, r.line, r.fromDept) || !pageHidden(ctx, r.line, r.toDept));
    return { ok: true, text: JSON.stringify({ waiting: rows.filter((r) => r.status === "open").map(viewOut), settled: rows.filter((r) => r.status !== "open").map(viewOut) }) };
  },
};

const FROM_DEPTS = [...new Set([...DEPTS.slice(1), ...LV_STAGES.slice(1)])];
const TO_DEPTS = [...new Set([...reminderReceivers("TR"), ...reminderReceivers("LV")])];

/** The person's key for the department that sends, with its Floor page open to them. */
function sendDenied(i: Pick<ReminderInput, "line" | "fromDept">, ctx: ToolCtx): string | null {
  if (pageHidden(ctx, i.line, i.fromDept)) return NOT_OPEN;
  return hasPerm(ctx.user, reminderPermKey(i.line, i.fromDept)) ? null : `That needs the key that records ${reminderDeptLabel(i.line, i.fromDept)} — the owner ticks it on Users & Permissions.`;
}

export const sendFloorReminderTool: WriteTool<ReminderInput> = {
  kind: "write",
  name: "send_floor_reminder",
  title: "Remind the department before",
  description:
    "Send a Floor reminder for the person, as the bell button on a department's Floor page does: the department (fromDept) holds pieces that a department BEFORE it (toDept — default the one right before) has not recorded, so they are on none of its lines. Everyone who records at toDept gets a popup to record them, and the reminder settles by itself once they have. Transformers (line TR): Cut (Fabrication) → Welding → ShotBlast → Painting — give the BOM and the component (CF, TC, TN, CB, AR, MB), and the MO only when the order is known. LV panels (line LV): Punching → Bending → Painting — give the order's MO, and the part's item for an order made part by part (PNL otherwise). Refused when toDept has nothing left to record on it, when it asks for more than is left, or when the same reminder already waits (get_floor_reminders). It records nothing itself. Undo takes the reminder back.",
  area: "tracker",
  risk: "high",
  schema: {
    type: "object",
    properties: {
      line: { type: "string", enum: ["TR", "LV"], description: "TR transformers (default), LV panels." },
      fromDept: { type: "string", enum: FROM_DEPTS, description: "The department that holds the pieces — the person's own." },
      toDept: { type: "string", enum: TO_DEPTS, description: "The department that has not recorded them. Default: the one right before fromDept." },
      bom: { type: "string", maxLength: 80, description: "Transformers: the BOM." },
      mo: { type: "string", maxLength: 80, description: "The order. Required on the panels; on the transformers only when known." },
      item: { type: "string", minLength: 1, maxLength: 20, description: "The component (CF, TC, TN, CB, AR, MB); the panels: PNL or the part's item." },
      qty: { type: "integer", minimum: 1, maximum: REMINDER_QTY_MAX, description: "How many pieces stand at fromDept unrecorded." },
      note: { type: "string", maxLength: REMINDER_NOTE_MAX, description: "Optional — anything that helps find them." },
    },
    required: ["fromDept", "item", "qty"],
    additionalProperties: false,
  },
  parse(r) {
    const line = String(r.line ?? "TR");
    if (!isReminderLine(line)) return "The line is TR or LV.";
    const fromDept = String(r.fromDept);
    const targets = reminderTargets(line, fromDept);
    if (targets.length === 0) return `${reminderDeptLabel(line, fromDept)} has no department before it on that line.`;
    const toDept = r.toDept ? String(r.toDept) : targets[0];
    if (!targets.includes(toDept)) return `${reminderDeptLabel(line, toDept)} is not before ${reminderDeptLabel(line, fromDept)}.`;
    const bom = String(r.bom ?? "").trim();
    const mo = String(r.mo ?? "").trim();
    if (line === "LV" ? !mo : !bom) return line === "LV" ? "Name the panel's order (mo)." : "Name the BOM.";
    return { line, fromDept, toDept, bom, mo: mo || null, item: String(r.item).trim().toUpperCase(), qty: r.qty as number, note: String(r.note ?? "").trim() };
  },
  async describe(i, ctx) {
    const denied = sendDenied(i, ctx);
    if (denied) return { error: denied };
    const check = await checkReminder(i);
    if (!check.ok) return { error: check.error };
    const what = reminderWhat({ qty: i.qty, itemLabel: reminderItemLabel(i.line, i.item), bom: check.bom, mo: i.mo });
    const from = reminderDeptLabel(i.line, i.fromDept);
    const to = reminderDeptLabel(i.line, i.toDept);
    return {
      title: `🔔 Remind ${to}: ${what}`,
      summary: `Remind ${to} that ${from} holds ${what} it has not recorded${check.note ? ` — "${check.note}"` : ""}. Everyone who records at ${to} gets a popup; the reminder settles once ${to} records them.`,
      changes: [{ label: `Reminder to ${to}`, before: "—", after: what }],
      snapshot: { bom: check.bom, left: check.left },
    };
  },
  async execute(i) {
    const r = await sendFloorReminder(formOf({ line: i.line, fromDept: i.fromDept, toDept: i.toDept, bom: i.bom, mo: i.mo ?? "", item: i.item, qty: i.qty, note: i.note }));
    if (!r.ok || !r.id) return { ok: false, error: r.error ?? "The reminder was not sent." };
    const to = reminderDeptLabel(i.line, i.toDept);
    return {
      ok: true,
      message: `Reminder #${r.id} is with ${to}${r.sentTo ? ` — ${r.sentTo === 1 ? "1 person gets" : `${r.sentTo} people get`} it in a popup` : " — it waits on its Floor page (nobody else is ticked to record there)"}.`,
      undo: { tool: "cancel_floor_reminder", input: { id: r.id } },
    };
  },
};

/** The undo of sending a reminder — never offered to the model. */
export const cancelFloorReminderTool: WriteTool<{ id: number }> = {
  kind: "write",
  name: "cancel_floor_reminder",
  internal: true,
  title: "Take a Floor reminder back",
  description: "Take back a Floor reminder while it still waits on the department reminded (the undo of send_floor_reminder).",
  area: "tracker",
  risk: "low",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
  async describe(i, ctx) {
    const row = await openReminder(i.id);
    if (!row || !isReminderLine(row.line)) return { error: `Reminder #${i.id} is settled already — nothing to take back.` };
    const denied = sendDenied({ line: row.line, fromDept: row.fromDept }, ctx);
    if (denied) return { error: denied };
    const what = reminderWhat({ qty: row.qty, itemLabel: reminderItemLabel(row.line, row.item), bom: row.bom, mo: row.mo });
    return {
      title: `Take back reminder #${row.id}`,
      summary: `Take back the reminder to ${reminderDeptLabel(row.line, row.toDept)} for ${what} — it leaves its people's popup.`,
      changes: [{ label: `Reminder #${row.id}`, before: "waiting", after: "taken back" }],
      snapshot: { id: row.id, status: row.status },
    };
  },
  async execute(i) {
    const r = await cancelFloorReminder(i.id);
    return r.ok ? { ok: true, message: `Reminder #${i.id} is taken back.` } : { ok: false, error: r.error };
  },
};

export const FLOOR_REMINDER_TOOLS = [getFloorRemindersTool, sendFloorReminderTool, cancelFloorReminderTool];

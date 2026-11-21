import "server-only";
import { recentReminders } from "@/lib/server/floorReminders";
import { reminderOutcome, reminderTab, type ReminderLine, type ReminderView } from "@/lib/domain/floorReminder";
import { type ReadTool, type ToolCtx } from "./types";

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

export const FLOOR_REMINDER_TOOLS = [getFloorRemindersTool] as const;

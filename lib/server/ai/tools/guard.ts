import "server-only";
import { dataGuardFindings } from "@/lib/server/dataGuard";
import { GUARD_KIND_LABEL, GUARD_LIMITS } from "@/lib/domain/dataGuard";
import type { ReadTool } from "./types";

// The data guard for the assistant: what looks wrong in today's records,
// by the nightly guard's own rules (lib/domain/dataGuard.ts) — read on
// demand in a chat ("what looks wrong?"), and every night by the loop. What
// belongs to a screen hidden from the person is left out (GUARD_KIND_TAB).

export const getDataGuardTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "get_data_guard",
  title: "Checking today's records",
  cacheable: true,
  description:
    `What looks wrong in today's records, by the plant's own rules — ${Object.values(GUARD_KIND_LABEL).map((l) => l.toLowerCase()).join("; ")}. Each finding names what to act on (the entry, the department, the stop, the Close-out row, the order, the return) and who recorded it where known. Read it for "what looks wrong?", "did everyone record?", a start-of-day review, and before correcting an entry (update_log_entry, delete_log_entries), typing an MO the person gives (set_closeout_mo), ticking a row the person says is closed on the ERP (set_closeout_status) or sending someone a message to fix what they recorded.`,
  schema: { type: "object", properties: {}, additionalProperties: false },
  status: () => "Checking today's records",
  async run(_i, ctx) {
    const findings = await dataGuardFindings(ctx.todayISO, ctx.hidden);
    // each finding once, with its kind's name: the report's lines are the same text
    return { ok: true, text: JSON.stringify({ today: ctx.todayISO, count: findings.length, kinds: GUARD_KIND_LABEL, findings: findings.slice(0, GUARD_LIMITS.toolRows) }) };
  },
};

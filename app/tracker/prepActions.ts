"use server";

import { userCan } from "@/lib/server/access";
import { action } from "@/lib/server/action";
import { bomPrepHistory, setBomPrep } from "@/lib/server/bomPrep";
import { bomPrepHistorySchema, bomPrepSchema } from "@/lib/schemas/prep";

// The Plan Tracker's drawing & nesting mark beside a BOM (both lines): its
// history for whom sees that line's Plan Tracker (audit PERM-2), a new mark
// behind the line's own key as well (tracker.prep · lv.prep · mb.prep; the
// access matrix: tracker.read / prep.mark). Nothing here touches the orders or
// the Daily log.

export const bomPrepHistoryAction = action(bomPrepHistorySchema, { can: "tracker.read", line: (i) => i.line }, async ({ line, bom }, { user }) => ({
  history: await bomPrepHistory(line, bom),
  canMark: userCan(user, "prep.mark", line),
}), "read the BOM's drawing & nesting");

/** A new mark; answers it as the history shows it. */
export const setBomPrepAction = action(bomPrepSchema, { can: "prep.mark", line: (i) => i.line }, async (form, { user }) => (await setBomPrep(form, user)).mark, "mark the BOM's drawing & nesting");

"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { saveDelayNote } from "@/lib/server/managementReport";
import { saveFastAction } from "@/lib/server/fastAction";
import { fastCellsSchema } from "@/lib/schemas/fastAction";
import { delayNoteSchema } from "@/lib/schemas/managementReport";

// What a report's table takes in (spec #511, #782, ADR 0107): a delayed MO's delay reason, recovery plan and expected date,
// kept as the engine's MO Follow-up row. Right: report.delays (the access matrix).

export const saveDelayNoteAction = action(delayNoteSchema, { can: "report.delays" }, async (n, { user }) => {
  const res = await saveDelayNote(n, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  revalidatePath("/reports", "layout"); // the action's answer carries the page as it is now (the note on its row)
  return true;
}, "save the delay note");

/** A row of the Fast Action Meeting sheet as typed (#1443). */
export const saveFastActionAction = action(fastCellsSchema, { can: "report.fastAction" }, async (sheet, { user }) => {
  const n = await saveFastAction(sheet, user.name ?? user.email ?? null);
  revalidatePath("/reports", "layout");
  return n;
}, "save the row of the sheet");

"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { saveDelayNote } from "@/lib/server/managementReport";
import { delayNoteSchema } from "@/lib/schemas/managementReport";
import { MANAGEMENT_PAGE } from "@/lib/domain/appNav";

// The Management report's one write (spec #511): a delayed MO's delay reason, recovery plan and expected date, kept as
// the engine's MO Follow-up row. Right: report.delays (the access matrix).

export const saveDelayNoteAction = action(delayNoteSchema, { can: "report.delays" }, async (n, { user }) => {
  const res = await saveDelayNote(n, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  revalidatePath(MANAGEMENT_PAGE); // the action's answer carries the page as it is now (the note on its row)
  return true;
}, "save the delay note");

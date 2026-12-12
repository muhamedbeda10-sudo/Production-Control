import { z } from "zod";
import { DELAY_REASONS, RECOVERY_MAX } from "@/lib/domain/delayNotes";
import { typed } from "./common";

// The Management report's write (app/dashboard/management/actions.ts): a delayed MO's note. The day and the MO are
// checked against the report day's run after (lib/server/managementReport.ts).

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

export const delayNoteSchema = z.object({
  day: z.string({ error: "Pick the report day." }).regex(isoDay, { error: "Pick the report day." }),
  // kept exactly as the engine writes it (its SOI cell untrimmed): the note is matched on it
  moKey: z.string({ error: "Pick the MO." }).max(200, { error: "Pick the MO." }).refine((k) => k.trim() !== "", { error: "Pick the MO." }),
  reason: z.enum(DELAY_REASONS, { error: "Pick the delay reason." }),
  action: typed(RECOVERY_MAX, "recovery plan"),
  expected: z.preprocess((v) => (v == null || v === "" ? null : v), z.string().regex(isoDay, { error: "The expected date is not a date." }).nullable()),
});

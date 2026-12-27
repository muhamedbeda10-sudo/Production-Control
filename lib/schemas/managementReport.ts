import { z } from "zod";
import { DELAY_REASONS, RECOVERY_MAX } from "@/lib/domain/delayNotes";
import { isoDay, typed } from "./common";

// The Management report's write (the Production report's Delayed MOs page): a delayed MO's note. The day and the MO are
// checked against the report day's run after (lib/server/managementReport.ts).

// kept exactly as the engine writes it (its SOI cell untrimmed): the note is matched on it
const moKey = z.string({ error: "Pick the MO." }).max(200, { error: "Pick the MO." }).refine((k) => k.trim() !== "", { error: "Pick the MO." });
const reason = z.enum(DELAY_REASONS, { error: "Pick the delay reason." });

/** One reason for several delayed MOs at once (the new Orders page). */
export const delayReasonsSchema = z.object({
  day: isoDay("Pick the report day."),
  moKeys: z.array(moKey, { error: "Pick the orders." }).min(1, { error: "Pick the orders." }).max(200, { error: "At most 200 orders at once." }),
  reason,
  // left out or empty, each order's older recovery plan stands
  action: typed(RECOVERY_MAX, "recovery plan").optional(),
});

export const delayNoteSchema = z.object({
  day: isoDay("Pick the report day."),
  moKey,
  reason,
  action: typed(RECOVERY_MAX, "recovery plan"),
  expected: z.preprocess((v) => (v == null || v === "" ? null : v), isoDay("The expected date is not a date.").nullable()),
}).refine((n) => n.expected === null || n.expected >= n.day, { error: "The expected date is before the report day.", path: ["expected"] });
